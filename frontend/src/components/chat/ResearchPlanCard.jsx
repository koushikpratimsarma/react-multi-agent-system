import { useState } from 'react'
import { Check, ClipboardList, Plus, Trash2 } from 'lucide-react'

const cleanQuestion = (value) => String(value).replace(/^\s*(?:\d+\s*(?:\\?\.\s*|[):]\s*))+/g, '').trim()

function ResearchPlanCard({ plan, onApprove, onReject, onRetry, status, researchProgress = [] }) {
  const [draft, setDraft] = useState('')
  const [questions, setQuestions] = useState(() => (plan?.research_questions || []).map(cleanQuestion))
  const [error, setError] = useState('')
  const [retrying, setRetrying] = useState(null)
  if (!plan) return null
  const pending = status === 'awaiting_approval'
  const canRetry = status === 'researching' && !researchProgress.some((event) => event.event === 'synthesis_started')
  const displayedQuestions = pending ? questions : (plan.research_questions || []).map(cleanQuestion)
  const labels = { awaiting_approval: 'Review needed', processing: 'Preparing', researching: 'Researching', completed: 'Completed', rejected: 'Declined', stopped: 'Stopped', error: 'Failed' }

  function add() {
    const question = cleanQuestion(draft)
    if (!question) return
    if (questions.length >= 20) { setError('You can include up to 20 questions.'); return }
    setError('')
    setQuestions((previous) => [...previous, question])
    setDraft('')
  }

  async function retry(question, index) {
    if (retrying !== null) return
    setRetrying(index)
    setError('')
    try {
      await onRetry(question)
    } catch (err) {
      setError(err.message || 'Could not retry this question.')
    } finally {
      setRetrying(null)
    }
  }

  return <section className="research-plan">
    <div className="research-plan-header">
      <div className="research-plan-heading"><span className="research-plan-icon"><ClipboardList size={16} /></span><div><h3>Research plan</h3><p>{pending ? 'Review the questions before starting' : 'Questions and progress'}</p></div></div>
      <span className="research-plan-status">{labels[status] || status}</span>
    </div>
    <div className="research-plan-body">
      {plan.objective && <p className="research-plan-objective">{plan.objective}</p>}
      <div className="research-plan-list-heading"><span>QUESTIONS AND TASKS</span><span>{displayedQuestions.length}</span></div>
      <ol className="research-plan-list">{displayedQuestions.map((question, index) => {
        const latest = [...researchProgress].reverse().find((item) => item.current_question === index + 1 && item.event?.startsWith('research_question_'))
        const state = latest?.event === 'research_question_completed' ? 'Done' : latest?.event === 'research_question_failed' ? 'Failed' : latest?.event === 'research_question_retrying' ? 'Retrying' : latest?.event === 'research_question_started' ? (latest.attempt > 1 ? 'Retrying' : 'Running') : latest?.event === 'research_question_queued' ? 'Queued' : ''
        return <li key={index}>
          <span className="research-plan-number">{String(index + 1).padStart(2, '0')}</span>
          <div className="research-plan-item-body">
            <p className="research-plan-question">{question}</p>
            {state === 'Retrying' && latest.message && <p className="research-live-wait">{latest.message} Retrying automatically.</p>}
            {state === 'Failed' && <>
              <p className="research-plan-failure">{latest.message || 'This research attempt did not return findings.'}</p>
              {canRetry ? <button type="button" className="research-plan-retry" disabled={retrying !== null} onClick={() => retry(question, index)}>{retrying === index ? 'Adding retry…' : 'Retry as a new task'}</button>
                : <p className="research-live-wait">Start a new research request to retry this topic.</p>}
            </>}
            {state === 'Done' && latest.answer && <details className="research-plan-finding"><summary>View findings</summary><pre>{latest.answer}</pre></details>}
          </div>
          {state && <span className={`research-question-state ${state.toLowerCase()}`} aria-live="polite">{state === 'Done' && <Check size={12} />}{state}</span>}
          {pending && <button type="button" className="research-plan-remove" aria-label={`Remove question ${index + 1}`} onClick={() => setQuestions((items) => items.filter((_, i) => i !== index))}><Trash2 size={14} /></button>}
        </li>
      })}</ol>
      {pending && <div className="research-plan-add">
        <label htmlFor="research-extra-question">Add a question to the plan</label>
        <div><input id="research-extra-question" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add() } }} placeholder="What else should be investigated?" maxLength={2000} /><button type="button" onClick={add} disabled={!draft.trim()}><Plus size={15} />Add</button></div>
      </div>}
      {error && <p role="alert" className="research-plan-error">{error}</p>}
    </div>
    {pending && <div className="research-plan-actions">
      <button type="button" className="research-plan-start" onClick={() => onApprove({ ...plan, research_questions: questions })} disabled={questions.length < 3 || questions.length > 20}>Start research</button>
      <button type="button" className="research-plan-decline" onClick={onReject}>Decline</button>
      {questions.length < 3 && <span>Add at least 3 questions.</span>}
    </div>}
    {status === 'error' && <p className="research-plan-error px-5 py-3" role="alert">Research failed. Please try again.</p>}
  </section>
}
export default ResearchPlanCard
