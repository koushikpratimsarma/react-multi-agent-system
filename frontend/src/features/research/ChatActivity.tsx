import { activityText } from './activityPresentation'
import { memo, type ReactNode } from 'react'
import { ChevronRight, Sparkles, Square } from 'lucide-react'
import { duration, type RunState } from './model'
import { Timeline } from './Timeline'

export const ChatActivity = memo(function ChatActivity({
  state,
  now,
  elapsed,
  onInspect,
  onSource,
  research = false,
  onCancel,
  children,
}: {
  state: RunState
  now: number
  elapsed: number
  onInspect: (id: string) => void
  onSource: (id: string) => void
  research?: boolean
  onCancel?: () => void
  children?: ReactNode
}) {
  const count = Object.keys(state.tools).length
  const active = ['running', 'awaiting_approval'].includes(state.status)
  const thinking =
    state.status === 'running' &&
    !state.stopping &&
    !['offline', 'interrupted', 'reconnecting'].includes(state.connection)
  if (!active && !count && !state.summaries.length && !state.plan.length) return null
  const phase = state.stopping
    ? 'Stopping…'
    : state.status === 'awaiting_approval'
      ? 'Plan ready for review'
      : research && !state.plan.length && !state.report
        ? state.planningStage === 'generating'
          ? 'Generating research plan…'
          : 'Understanding your request…'
        : state.phase === 'Writing' || state.phase === 'Synthesizing'
          ? 'Writing the answer…'
          : state.phase === 'Reading'
            ? 'Reading sources…'
            : state.phase === 'Searching'
              ? 'Searching sources…'
              : 'Working…'
  return (
    <section className="chat-activity thinking-block" aria-label="Thinking">
      <div className="thinking-row">
        <details className="thinking-disclosure">
          <summary>
            <Sparkles size={14} className={thinking ? 'thinking-active' : ''} />
            <strong className="thinking-label">
              Thinking
              {thinking && (
                <span className="thinking-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              )}
            </strong>
            <span role={active ? 'status' : undefined}>
              {active
                ? phase
                : state.id.startsWith('history:')
                  ? 'Recorded activity'
                  : duration(elapsed)}
            </span>
            {count > 0 && (
              <span>
                {count} {count === 1 ? 'step' : 'steps'}
              </span>
            )}
            <ChevronRight size={14} />
          </summary>
          <div className="thinking-content">
            {children}
            {count > 0 && (
              <Timeline state={state} now={now} onInspect={onInspect} onSource={onSource} />
            )}
            {state.summaries.length > 0 && (
              <details className="work-notes">
                <summary>Updates</summary>
                <ul>
                  {state.summaries.map((summary) => (
                    <li key={summary.id}>{activityText(summary.text)}</li>
                  ))}
                </ul>
              </details>
            )}
            {state.usage && (
              <p className="usage-note">
                {state.usage.inputTokens.toLocaleString()} input ·{' '}
                {state.usage.outputTokens.toLocaleString()} output tokens · assistant model
              </p>
            )}
          </div>
        </details>
        {state.status === 'running' && onCancel && (
          <button
            className="stop-control"
            onClick={onCancel}
            disabled={state.stopping}
            aria-label={state.stopping ? 'Stopping research' : 'Stop'}
          >
            <Square size={11} />
            {state.stopping ? 'Stopping…' : 'Stop'}
          </button>
        )}
      </div>
      {state.stopError && (
        <p className="error-text" role="alert">
          {state.stopError}
        </p>
      )}
    </section>
  )
})
