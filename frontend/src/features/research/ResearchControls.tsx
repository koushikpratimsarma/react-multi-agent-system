import { useState } from 'react'
import {
  Check,
  CheckCircle2,
  Circle,
  ListChecks,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import type { RunState } from './model'
export function ResearchPlan({
  state,
  onApprove,
  onReject,
  onSteer,
}: {
  state: RunState
  onApprove: (plan: Record<string, unknown>) => void
  onReject: () => void
  onSteer: (question: string) => Promise<void>
}) {
  const pending = state.status === 'awaiting_approval'
  const [questions, setQuestions] = useState(() => state.plan.map((item) => item.text))
  const [editing, setEditing] = useState(false),
    [draft, setDraft] = useState('')
  const [error, setError] = useState(''),
    [sending, setSending] = useState(false)
  const accepting =
    state.status === 'running' &&
    !state.stopping &&
    !!state.backendRunId &&
    !state.events.some(
      (event) =>
        event.type === 'phase_changed' && ['Synthesizing', 'Writing'].includes(event.phase),
    )
  if (!state.plan.length) return null
  async function add(question = draft.trim()) {
    if (!question || sending) return
    if ((pending ? questions.length : state.plan.length) >= 20) {
      setError('A plan can include up to 20 questions.')
      return
    }
    setError('')
    if (pending) {
      setQuestions((items) => [...items, question])
      setDraft('')
      return
    }
    setSending(true)
    try {
      await onSteer(question)
      setDraft('')
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : 'Could not add this question.')
    } finally {
      setSending(false)
    }
  }
  return (
    <section className="plan-card" aria-label="Research plan">
      <div className="plan-review-heading">
        <ListChecks size={16} />
        <strong>Research plan</strong>
        <span className="muted">
          {pending
            ? questions.length + ' questions'
            : state.plan.filter((item) => item.status === 'success').length +
              '/' +
              state.plan.length +
              ' explored'}
        </span>
        {pending && (
          <button className="text-button" onClick={() => setEditing((value) => !value)}>
            {editing ? <Check size={13} /> : <Pencil size={13} />}
            {editing ? 'Done editing' : 'Edit plan'}
          </button>
        )}
      </div>
      <ol className="plan-list">
        {(pending
          ? questions.map((text, i) => ({
              id: String(i),
              text,
              status: 'queued' as const,
              message: undefined,
            }))
          : state.plan
        ).map((item, i) => (
          <li key={item.id} className={'plan-' + item.status}>
            {item.status === 'success' ? (
              <CheckCircle2 size={15} />
            ) : ['error', 'retrying'].includes(item.status) ? (
              <TriangleAlert size={15} />
            ) : (
              <Circle size={15} />
            )}
            {pending && editing ? (
              <textarea
                rows={2}
                maxLength={2000}
                aria-label={'Plan question ' + (i + 1)}
                value={item.text}
                onChange={(event) =>
                  setQuestions((items) =>
                    items.map((question, index) => (index === i ? event.target.value : question)),
                  )
                }
              />
            ) : (
              <span>
                {item.text}
                {!pending && item.message && <small>{item.message}</small>}
                {item.status === 'error' && accepting && (
                  <button
                    className="text-button"
                    disabled={sending}
                    onClick={() => {
                      void add(item.text)
                    }}
                  >
                    Retry as a new task
                  </button>
                )}
              </span>
            )}
            {pending && (
              <button
                className="icon-button"
                aria-label={'Remove question ' + (i + 1)}
                onClick={() => setQuestions((items) => items.filter((_, index) => index !== i))}
              >
                <Trash2 size={13} />
              </button>
            )}
          </li>
        ))}
      </ol>
      {(pending || accepting) && (
        <form
          className="plan-add"
          onSubmit={(event) => {
            event.preventDefault()
            void add()
          }}
        >
          <label htmlFor="plan-add-question">
            {pending ? 'Add a question to the plan' : 'Steer research · add a question'}
          </label>
          <div>
            <input
              id="plan-add-question"
              maxLength={2000}
              value={draft}
              disabled={sending}
              placeholder="What else should be investigated?"
              onChange={(event) => setDraft(event.target.value)}
            />
            <button className="secondary" disabled={sending || !draft.trim()}>
              <Plus size={14} />
              {sending ? 'Adding…' : 'Add question'}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {pending && (
        <div className="approval-actions">
          <button
            className="primary"
            disabled={
              state.stopping ||
              questions.length < 3 ||
              questions.length > 20 ||
              questions.some((question) => !question.trim())
            }
            onClick={() =>
              onApprove({
                ...state.rawPlan,
                research_questions: questions.map((question) => question.trim()),
              })
            }
          >
            Start research
          </button>
          <button className="secondary" onClick={onReject}>
            Dismiss
          </button>
          {questions.length < 3 && <small className="muted">Include at least 3 questions.</small>}
        </div>
      )}
    </section>
  )
}
