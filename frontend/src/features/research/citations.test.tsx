import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { emptyRun, eventSchema, reduceBatch, resolveSource, sourceNumber } from './model'
import { reportMarkdown, reportReferences } from './Report'
import { Sources } from './Sources'
import { mockEvents } from './fixtures'
const event = (seq: number, data: Record<string, unknown>) =>
  eventSchema.parse({ id: 'extra:' + seq, runId: 'r', seq, at: seq, ...data })
describe('claim and reference integrity', () => {
  it('reserves unresolved numbers instead of implying discovery-order support', () => {
    const state = reduceBatch(emptyRun('r'), [
      event(1, { type: 'report_delta', text: 'Unknown support [1].' }),
      event(2, {
        type: 'source_found',
        source: { id: 's', title: 'Discovered source', url: 'https://example.org' },
      }),
    ])
    expect(sourceNumber(state, state.sources.s)).toBe(2)
    expect(
      reportReferences(state).find((reference) => reference.number === 1)?.source,
    ).toBeUndefined()
  })
  it('preserves both reference numbers when one canonical source supports multiple claims', () => {
    const state = reduceBatch(emptyRun('r'), [
      event(1, {
        type: 'source_found',
        source: { id: 's', title: 'Primary source', url: 'https://example.org' },
      }),
      event(2, { type: 'citation_added', number: 1, sourceId: 's', passage: 'First passage' }),
      event(3, { type: 'citation_added', number: 7, sourceId: 's', passage: 'Second passage' }),
      event(4, { type: 'report_delta', text: 'First claim [1]. Second claim [7].' }),
    ])
    expect(state.sourceOrder).toHaveLength(1)
    expect(reportMarkdown(state)).toContain('[1]: https://example.org')
    expect(reportMarkdown(state)).toContain('[7]: https://example.org')
    expect(reportReferences(state).map((reference) => reference.number)).toEqual([1, 7])
  })
  it('reconciles explicit Markdown reference URLs before source metadata arrives', () => {
    const state = reduceBatch(emptyRun('r'), [
      event(1, {
        type: 'report_delta',
        text: 'Evidence [3].\n\n[3]: https://example.org/evidence',
      }),
      event(2, {
        type: 'source_found',
        source: { id: 's', title: 'Evidence', url: 'https://example.org/evidence' },
      }),
    ])
    expect(resolveSource(state, state.citations[3].sourceId)?.id).toBe('s')
    expect(state.citations[3].passage).toBeUndefined()
  })
  it('shows the passage for the selected claim rather than the first citation on that source', () => {
    const state = reduceBatch(emptyRun('r'), mockEvents('r'))
    state.citations[3] = {
      number: 3,
      sourceId: 'epa',
      passage: 'A different supporting passage for a different claim.',
    }
    render(
      <Sources
        state={state}
        selectedSource="epa"
        selectedCitation={3}
        tab="sources"
        onTab={vi.fn()}
        onSource={vi.fn()}
      />,
    )
    expect(screen.getByText('A different supporting passage for a different claim.')).toBeVisible()
  })
})
