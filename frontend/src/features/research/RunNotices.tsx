import { Clock3, Square, TriangleAlert, WifiOff } from 'lucide-react'
import type { RunState } from './model'
export function RunNotices({
  state,
  chat = false,
  elapsed,
  onResume,
  onRetry,
  onReload,
}: {
  state: RunState
  chat?: boolean
  elapsed: number
  onResume: () => void
  onRetry: () => void
  onReload: () => void
}) {
  const tools = Object.values(state.tools)
  return (
    <>
      {state.connection === 'connecting' && (
        <div className="connection-state" role="status">
          <div className="skeleton" />
          <span>{chat ? 'Connecting…' : 'Connecting to the research service…'}</span>
        </div>
      )}
      {['offline', 'interrupted', 'reconnecting'].includes(state.connection) && (
        <div className="notice warning" role="status">
          <WifiOff size={17} />
          <div>
            <strong>
              {state.connection === 'reconnecting'
                ? 'Reconnecting to your run'
                : state.connection === 'offline'
                  ? 'Network connection lost'
                  : 'Connection interrupted'}
            </strong>
            <p>
              {state.connectionMessage || 'Received activity and partial results are preserved.'}
            </p>
            {state.replayUrl ? (
              <button className="secondary" onClick={onResume}>
                Resume from checkpoint
              </button>
            ) : (
              <p>Live resume is unavailable on this backend. Retry starts a new run.</p>
            )}
            <button className="secondary" onClick={state.status === 'idle' ? onReload : onRetry}>
              {state.status === 'idle' ? 'Retry loading' : 'Start a new attempt'}
            </button>
          </div>
        </div>
      )}
      {elapsed >= 30 * 60 * 1000 && state.status === 'running' && (
        <div className="notice">
          <Clock3 size={18} />
          <div>
            <strong>This research is taking a while.</strong>
            <p>
              No completion estimate has been supplied. You can keep inspecting the evidence
              collected so far.
            </p>
          </div>
        </div>
      )}
      {state.status === 'failed' && (
        <div className="notice error" role="alert">
          <TriangleAlert size={18} />
          <div>
            <strong>
              {state.rateLimited
                ? chat
                  ? 'Chat service rate limited'
                  : 'Research service rate limited'
                : chat
                  ? 'Response unavailable'
                  : 'Research could not finish'}
            </strong>
            <p>{state.error}</p>
            <p>
              {tools.filter((t) => t.status === 'success').length} tool calls completed.{' '}
              {state.sourceOrder.length} sources preserved.
            </p>
            <button className="secondary" onClick={onRetry}>
              {chat ? 'Retry response' : 'Retry research'}
            </button>
          </div>
        </div>
      )}
      {state.status === 'cancelled' && (
        <div className="notice">
          <Square size={17} />
          <div>
            <strong>
              {state.cancelAcknowledged ? 'Research cancelled' : 'Stopped receiving this research'}
            </strong>
            <p>
              {state.cancelAcknowledged
                ? 'Completed steps, sources, and partial results are preserved.'
                : 'The stream was closed. The backend has not confirmed that its work stopped. Completed steps and partial results are preserved.'}
            </p>
            <button className="secondary" onClick={onRetry}>
              Start a new attempt
            </button>
          </div>
        </div>
      )}
    </>
  )
}
