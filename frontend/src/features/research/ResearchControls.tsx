import { useState } from 'react'
import { CheckCircle2, Circle, ListChecks, Plus, Trash2, TriangleAlert } from 'lucide-react'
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
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const accepting =
    state.status === 'running' &&
    !!state.backendRunId &&
    !state.events.some(
      (event) =>
        event.type === 'phase_changed' && ['Synthesizing', 'Writing'].includes(event.phase),
    )
  if (!state.plan.length)
    return state.status === 'running' ? (
      <section className="plan-card">
        <div className="section-title">
          <ListChecks size={17} />
          <strong>Building a research plan</strong>
        </div>
        <div className="skeleton" />
        <div className="skeleton short" />
      </section>
    ) : null
  async function add() {
    const question = draft.trim()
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
      setError(
        reason instanceof Error ? reason.message : 'Could not add this question. Please try again.',
      )
    } finally {
      setSending(false)
    }
  }
  return (
    <details className="plan-card" open={pending || state.status === 'running'}>
      <summary>
        <ListChecks size={17} />
        <strong>Research plan</strong>
        <span className="muted">
          {pending
            ? questions.length + ' questions · review and edit'
            : state.plan.filter((item) => item.status === 'success').length +
              '/' +
              state.plan.length +
              ' explored'}
        </span>
      </summary>
      {typeof state.rawPlan?.objective === 'string' && (
        <p className="plan-objective">{state.rawPlan.objective}</p>
      )}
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
              <CheckCircle2 size={16} />
            ) : ['error', 'retrying'].includes(item.status) ? (
              <TriangleAlert size={16} />
            ) : (
              <Circle size={16} />
            )}
            {pending ? (
              <textarea
                rows={2}
                maxLength={2000}
                aria-label={'Plan question ' + (i + 1)}
                value={item.text}
                onChange={(event) =>
                  setQuestions((items) =>
                    items.map((q, index) => (index === i ? event.target.value : q)),
                  )
                }
              />
            ) : (
              <span>
                {item.text}
                {item.message && <small>{item.message}</small>}
                {item.status === 'error' && accepting && (
                  <button
                    className="text-button"
                    disabled={sending}
                    onClick={async () => {
                      setSending(true)
                      setError('')
                      try {
                        await onSteer(item.text)
                      } catch (reason: unknown) {
                        setError(reason instanceof Error ? reason.message : 'Retry failed.')
                      } finally {
                        setSending(false)
                      }
                    }}
                  >
                    Retry as a new task
                  </button>
                )}
              </span>
            )}
            <span className="sr-only">{item.status}</span>
            {pending && (
              <button
                className="icon-button"
                aria-label={'Remove question ' + (i + 1)}
                onClick={() => setQuestions((items) => items.filter((_, index) => index !== i))}
              >
                <Trash2 size={14} />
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
              placeholder="What else should be investigated?"
              maxLength={2000}
              value={draft}
              disabled={sending}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button className="secondary" disabled={sending || !draft.trim()}>
              <Plus size={14} />
              {sending ? 'Adding…' : 'Add question'}
            </button>
          </div>
          {!pending && (
            <small className="muted">New questions join this run. Existing work continues.</small>
          )}
        </form>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {pending && (
        <div className="approval-actions">
          <p>Review the plan before the agent starts its research. Include 3–20 questions.</p>
          <button
            className="primary"
            disabled={
              questions.length < 3 || questions.length > 20 || questions.some((q) => !q.trim())
            }
            onClick={() =>
              onApprove({ ...state.rawPlan, research_questions: questions.map((q) => q.trim()) })
            }
          >
            Approve &amp; start research
          </button>
          <button className="secondary" onClick={onReject}>
            Decline plan
          </button>
        </div>
      )}
    </details>
  )
}
