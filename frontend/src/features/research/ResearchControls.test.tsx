import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ResearchPlan } from './ResearchControls'
import { Composer } from './Composer'
import { emptyRun, eventSchema, reduceBatch } from './model'

function planState() {
  return reduceBatch(emptyRun('plan'), [
    eventSchema.parse({
      id: 's',
      runId: 'plan',
      seq: 1,
      at: 1,
      type: 'run_started',
      query: 'Research',
    }),
    eventSchema.parse({
      id: 'p',
      runId: 'plan',
      seq: 2,
      at: 2,
      type: 'plan_created',
      approvalRequired: true,
      raw: {
        research_topic: 'Research',
        objective: 'Compare evidence',
        research_questions: ['One', 'Two', 'Three'],
      },
      items: ['One', 'Two', 'Three'].map((text, i) => ({ id: 'q' + (i + 1), text })),
    }),
  ])
}
describe('research controls', () => {
  it('approves exactly the edited questions including a custom addition', () => {
    const approve = vi.fn()
    render(
      <ResearchPlan state={planState()} onApprove={approve} onReject={vi.fn()} onSteer={vi.fn()} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Edit plan' }))
    fireEvent.change(screen.getByLabelText('Plan question 1'), {
      target: { value: 'Edited question' },
    })
    fireEvent.change(screen.getByLabelText('Add a question to the plan'), {
      target: { value: 'My question' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add question' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start research' }))
    expect(approve).toHaveBeenCalledWith({
      research_topic: 'Research',
      objective: 'Compare evidence',
      research_questions: ['Edited question', 'Two', 'Three', 'My question'],
    })
  })
  it('prevents approval with too few or empty questions', () => {
    render(
      <ResearchPlan state={planState()} onApprove={vi.fn()} onReject={vi.fn()} onSteer={vi.fn()} />,
    )
    fireEvent.click(screen.getByLabelText('Remove question 1'))
    expect(screen.getByRole('button', { name: 'Start research' })).toBeDisabled()
  })
  it('preserves a steering draft and shows backend rejection without restarting the run', async () => {
    const state = {
      ...planState(),
      status: 'running' as const,
      threadId: 'thread',
      backendRunId: 'active',
    }
    const steer = vi.fn().mockRejectedValue(new Error('Research is no longer accepting questions.'))
    render(<ResearchPlan state={state} onApprove={vi.fn()} onReject={vi.fn()} onSteer={steer} />)
    fireEvent.change(screen.getByLabelText('Steer research · add a question'), {
      target: { value: 'Safety limits' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add question' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('no longer accepting'))
    expect(screen.getByLabelText('Steer research · add a question')).toHaveValue('Safety limits')
    expect(steer).toHaveBeenCalledOnce()
    expect(steer).toHaveBeenCalledWith('Safety limits')
  })
})

it('preserves an oversized added-task draft and blocks submission with a clear limit', () => {
  const text = 'A'.repeat(5000)
  render(
    <Composer
      mode="research"
      value={text}
      onChange={vi.fn()}
      onSubmit={vi.fn()}
      disabled={false}
      steering
    />,
  )
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue(text)
  expect(screen.getByRole('textbox', { name: 'Message' })).not.toHaveAttribute('maxlength')
  expect(screen.getByRole('button', { name: 'Add task' })).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('2,000 characters')
})
