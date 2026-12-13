import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Report, { splitResponse } from './Report'
import { emptyRun, eventSchema, reduceBatch } from './model'
import { ChatActivity } from './ChatActivity'

describe('compact response presentation', () => {
  it('keeps a model-written Sources appendix separate without changing copied text', async () => {
    const text = 'An answer.\n\n## Sources\n\n[Original source](https://example.org)'
    expect(splitResponse(text)).toEqual({
      body: 'An answer.',
      sources: '[Original source](https://example.org)',
    })
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(
      <Report state={{ ...emptyRun('r'), status: 'completed', report: text }} onSource={vi.fn()} />,
    )
    expect(screen.getByText('An answer.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Original source' })).not.toBeVisible()
    fireEvent.click(screen.getByText('Sources', { exact: true }))
    expect(screen.getByRole('link', { name: 'Original source' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Copy response' }))
    expect(writeText).toHaveBeenCalledWith(text)
  })
  it('does not hide a middle section followed by another report section', () => {
    const text = '# Sources\n\nHow evidence is collected.\n\n# Findings\n\nThe findings.'
    expect(splitResponse(text)).toEqual({ body: text, sources: '' })
  })
  it('does not mark a run cancelled before the backend acknowledgement', () => {
    const event = (seq: number, data: Record<string, unknown>) =>
      eventSchema.parse({ id: String(seq), runId: 'r', seq, at: seq, ...data })
    let state = reduceBatch(emptyRun('r'), [
      event(1, { type: 'run_started', query: 'Research' }),
      event(2, { type: 'stop_requested' }),
    ])
    expect(state.status).toBe('running')
    expect(state.stopping).toBe(true)
    state = reduceBatch(state, [event(3, { type: 'run_cancelled', acknowledged: true })])
    expect(state.status).toBe('cancelled')
    expect(state.stopping).toBe(false)
    expect(state.cancelAcknowledged).toBe(true)
    const failedStop = reduceBatch(emptyRun('r'), [
      event(4, { type: 'run_started', query: 'Research' }),
      event(5, { type: 'stop_failed', error: 'Unable to confirm Stop' }),
    ])
    expect(failedStop.stopError).toBe('Unable to confirm Stop')
    expect(reduceBatch(failedStop, [event(6, { type: 'run_completed' })]).stopError).toBeUndefined()
  })
  it('keeps plan generation visible and progress collapsed', () => {
    render(
      <ChatActivity
        state={{ ...emptyRun('r'), status: 'running' }}
        research
        now={10}
        elapsed={9}
        onSource={vi.fn()}
        onInspect={vi.fn()}
      />,
    )
    expect(screen.getByText('Thinking')).toBeVisible()
    expect(screen.getAllByText('Generating research plan…')[0]).toBeVisible()
    expect(screen.getAllByText('Generating research plan…')[1]).not.toBeVisible()
  })
})
