import { describe, expect, it } from 'vitest'
import {
  canonicalUrl,
  emptyRun,
  eventSchema,
  reduceBatch,
  resolveSource,
  runReducer,
  sourceNumber,
} from './model'
import { mockEvents } from './fixtures'
describe('research event reducer', () => {
  it('replays a finished run identically after out-of-order delivery', () => {
    const events = mockEvents('r')
    const sequential = reduceBatch(emptyRun('r'), events)
    const reordered = reduceBatch(emptyRun('r'), [...events].reverse())
    expect(reordered).toEqual(sequential)
    expect(sequential.status).toBe('completed')
    expect(sequential.report).toContain('A cooler city')
  })
  it('ignores duplicate events including report deltas', () => {
    const events = mockEvents('r')
    const state = reduceBatch(emptyRun('r'), events)
    expect(reduceBatch(state, events)).toBe(state)
    expect(state.events).toHaveLength(events.length)
  })
  it('resumes from a checkpoint with duplicates and missing earlier events', () => {
    const events = mockEvents('r')
    const half = Math.floor(events.length / 2)
    const checkpoint = reduceBatch(
      emptyRun('r'),
      events.slice(0, half).filter((_, i) => i !== 3),
    )
    const resumed = reduceBatch(checkpoint, [...events.slice(half - 4), events[3]])
    expect(resumed).toEqual(reduceBatch(emptyRun('r'), events))
  })
  it('keeps failures visible after a successful retry', () => {
    const state = reduceBatch(emptyRun('r'), mockEvents('r'))
    expect(state.tools['fetch-1'].status).toBe('success')
    expect(state.tools['fetch-1'].retries).toHaveLength(1)
    expect(state.tools['fetch-1'].retries[0]).toContain('429')
  })
  it('preserves partial results on cancellation', () => {
    const state = reduceBatch(emptyRun('r'), mockEvents('r', true))
    expect(state.status).toBe('cancelled')
    expect(state.report.length).toBeGreaterThan(0)
    expect(state.sourceOrder).toHaveLength(2)
  })
  it('retains completed work and interrupts active tools on run failure', () => {
    const events = mockEvents('r').slice(0, 8)
    const failure = eventSchema.parse({
      id: 'failed',
      runId: 'r',
      seq: 1000,
      at: Date.now(),
      type: 'run_failed',
      error: 'Provider unavailable',
    })
    const state = reduceBatch(emptyRun('r'), [...events, failure])
    expect(state.status).toBe('failed')
    expect(Object.values(state.tools).every((tool) => tool.status === 'interrupted')).toBe(true)
    expect(state.error).toBe('Provider unavailable')
  })
  it('reconciles citations before metadata and deduplicates tracking URLs', () => {
    const create = (seq: number, payload: Record<string, unknown>) =>
      eventSchema.parse({ id: 'e' + seq, runId: 'r', seq, at: seq, ...payload })
    const events = [
      create(1, {
        type: 'citation_added',
        number: 7,
        sourceId: 'alias',
        passage: 'Actual support',
      }),
      create(2, {
        type: 'source_found',
        source: {
          id: 'original',
          url: 'https://example.org/page?utm_source=test',
          title: 'Source',
          snippet: 'Retrieved text',
        },
      }),
      create(3, {
        type: 'source_found',
        source: { id: 'alias', url: 'https://example.org/page#section', title: 'Updated source' },
      }),
    ]
    const state = reduceBatch(emptyRun('r'), events)
    expect(state.sourceOrder).toHaveLength(1)
    const source = resolveSource(state, state.citations[7].sourceId)!
    expect(source.snippet).toBe('Retrieved text')
    expect(sourceNumber(state, source)).toBe(7)
  })
  it('never infers numbered citation support from source discovery order', () => {
    const state = reduceBatch(
      emptyRun('r'),
      mockEvents('r').filter((event) => event.type !== 'citation_added'),
    )
    expect(state.citations[1]).toBeUndefined()
    expect(resolveSource(state, 'unknown')).toBeUndefined()
  })
  it('rejects unsafe URLs, invalid statuses, and malformed events', () => {
    expect(eventSchema.safeParse({ type: 'run_started' }).success).toBe(false)
    expect(
      eventSchema.safeParse({
        id: 'e',
        runId: 'r',
        seq: 1,
        at: 1,
        type: 'source_found',
        source: { id: 's', title: 'Bad', url: 'javascript:alert(1)' },
      }).success,
    ).toBe(false)
  })
  it('ignores events belonging to another run', () => {
    const state = emptyRun('r')
    expect(runReducer(state, mockEvents('other')[0])).toBe(state)
  })
  it('normalizes only nonsemantic tracking and fragments', () => {
    expect(canonicalUrl('https://example.org/page?b=2&utm_medium=email&a=1#anchor')).toBe(
      'https://example.org/page?a=1&b=2',
    )
    expect(canonicalUrl('https://example.org/page?edition=2')).not.toBe(
      canonicalUrl('https://example.org/page?edition=1'),
    )
  })
})
