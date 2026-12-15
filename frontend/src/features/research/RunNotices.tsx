import { Clock3, RotateCcw, Square, TriangleAlert, WifiOff } from 'lucide-react'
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
  if (state.status === 'completed') return null
  const subject = chat ? 'Response' : 'Research'
  let title: string
  let message: string
  let Icon = WifiOff
  let action: (() => void) | undefined
  let actionLabel = ''

  // A final outcome takes precedence over stale connection events in saved runs.
  if (state.status === 'cancelled') {
    Icon = state.cancelAcknowledged ? Square : WifiOff
    title = state.cancelAcknowledged ? subject + ' cancelled' : subject + ' interrupted'
    message = state.cancelAcknowledged
      ? 'Your available results are kept here.'
      : 'Your available results are kept here. The request may still be running.'
    action = onRetry
    actionLabel = chat ? 'Retry response' : 'Restart research'
  } else if (state.status === 'failed') {
    Icon = TriangleAlert
    title = state.rateLimited ? 'Please try again shortly' : subject + ' could not finish'
    message = state.error || 'Your available results are kept here.'
    action = onRetry
    actionLabel = chat ? 'Retry response' : 'Retry research'
  } else if (['offline', 'interrupted', 'reconnecting'].includes(state.connection)) {
    title =
      state.status === 'idle'
        ? 'Could not load this conversation'
        : state.connection === 'reconnecting'
          ? 'Reconnecting...'
          : state.connection === 'offline'
            ? 'You are offline'
            : subject + ' interrupted'
    message =
      state.status === 'idle'
        ? 'Try loading it again.'
        : state.connection === 'offline'
          ? 'Check your connection. Your available results are kept here.'
          : state.connection === 'reconnecting'
            ? 'Your available results are kept here.'
            : 'Your available results are kept here. The request may still be running.'
    if (state.connection !== 'reconnecting') {
      action = state.status === 'idle' ? onReload : state.replayUrl ? onResume : onRetry
      actionLabel =
        state.status === 'idle'
          ? 'Try again'
          : state.replayUrl
            ? 'Reconnect'
            : chat
              ? 'Retry response'
              : 'Restart research'
    }
  } else if (elapsed >= 30 * 60 * 1000 && state.status === 'running') {
    Icon = Clock3
    title = chat ? 'Still working...' : 'Still researching...'
    message = 'This is taking longer than usual. You can review the sources while you wait.'
  } else return null

  return (
    <div className="notice run-notice" role={state.status === 'failed' ? 'alert' : 'status'}>
      <Icon size={16} aria-hidden="true" />
      <div className="run-notice-copy">
        <strong>{title}</strong>
        <p>{message}</p>
      </div>
      {action && (
        <button className="text-button run-notice-action" onClick={action}>
          <RotateCcw size={13} aria-hidden="true" />
          {actionLabel}
        </button>
      )}
    </div>
  )
}
