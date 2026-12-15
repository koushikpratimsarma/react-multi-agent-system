import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Report from './Report'
import { splitResponse } from './reportContent'
import { emptyRun, eventSchema, reduceBatch } from './model'
import { ChatActivity } from './ChatActivity'

describe('compact response presentation', () => {
  it('keeps a model-written Sources appendix separate while copying only the answer body', async () => {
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
    expect(screen.queryByRole('link', { name: 'Open original' })).toBeNull()
    fireEvent.click(document.querySelector('.report-sources > summary')!)
    fireEvent.click(screen.getByRole('button', { name: 'Source 1: Original source' }))
    expect(screen.getByRole('link', { name: 'Open original' })).toHaveAttribute(
      'href',
      'https://example.org/',
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Copy response' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('An answer.'))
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
  it('keeps request assessment visible and progress collapsed', () => {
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
    expect(screen.getByText('Understanding your request…')).toBeVisible()
  })
})

it('animates thinking only during active work', () => {
  const state = {
    ...emptyRun('r'),
    status: 'running' as const,
    plan: [{ id: 'q', text: 'Compare evidence', status: 'queued' as const }],
  }
  const props = { research: true, now: 10, elapsed: 9, onSource: vi.fn(), onInspect: vi.fn() }
  const view = render(<ChatActivity state={state} {...props} />)
  expect(view.container.querySelectorAll('.thinking-dots > span')).toHaveLength(3)
  for (const status of ['awaiting_approval', 'completed', 'failed', 'cancelled'] as const) {
    view.rerender(<ChatActivity state={{ ...state, status }} {...props} />)
    expect(view.container.querySelector('.thinking-dots')).toBeNull()
  }
  view.rerender(<ChatActivity state={{ ...state, stopping: true }} {...props} />)
  expect(view.container.querySelector('.thinking-dots')).toBeNull()
})

it('switches from understanding to generating the plan without duplicate status text', () => {
  const props = { research: true, now: 10, elapsed: 9, onSource: vi.fn(), onInspect: vi.fn() }
  const state = { ...emptyRun('r'), status: 'running' as const }
  const view = render(<ChatActivity state={state} {...props} />)
  expect(screen.getAllByText('Understanding your request…')).toHaveLength(1)
  view.rerender(<ChatActivity state={{ ...state, planningStage: 'generating' }} {...props} />)
  expect(screen.queryByText('Understanding your request…')).not.toBeInTheDocument()
  expect(screen.getAllByText('Generating research plan…')).toHaveLength(1)
  expect(view.container.querySelector('.thinking-dots')).not.toBeNull()
})
