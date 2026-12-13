import { BookOpen, Check, Clock3, FileText, Search, Square } from 'lucide-react'
import { duration, type RunState } from './model'
export function RunHeader({
  state,
  chat = false,
  title,
  elapsed,
  active,
  onCancel,
  timeUnavailable,
}: {
  state: RunState
  chat?: boolean
  title: string
  elapsed: number
  active: boolean
  onCancel: () => void
  timeUnavailable: boolean
}) {
  const tools = Object.values(state.tools),
    searches = tools.filter((t) => /search/i.test(t.name)).length
  const pages = tools.filter(
    (t) => /fetch|crawl|pdf|read/i.test(t.name) && t.status === 'success',
  ).length
  if (chat)
    return (
      <div className="run-heading chat-turn-heading">
        <span className="eyebrow">YOU</span>
        <h1>{state.query || title || 'Loading conversation…'}</h1>
        <div className="chat-turn-status">
          <span className={'run-status ' + state.status}>{state.status.replaceAll('_', ' ')}</span>
          {active && (
            <button className="cancel-button" onClick={onCancel}>
              <Square size={10} />
              Stop
            </button>
          )}
        </div>
      </div>
    )
  return (
    <div className="run-heading">
      <div className="run-kicker">
        <span className="eyebrow">{chat ? 'CHAT' : 'RESEARCH SESSION'}</span>
        <span className={'run-status ' + state.status}>
          {state.status === 'completed' ? (
            <Check size={12} />
          ) : active ? (
            <span className="activity-dot is-live" />
          ) : (
            <Square size={10} />
          )}{' '}
          {state.status.replaceAll('_', ' ')}
        </span>
      </div>
      <h1>{state.query || title || 'Loading research…'}</h1>
      <div className="run-metrics">
        <span>
          <BookOpen size={13} />
          {state.sourceOrder.length} sources
        </span>
        <span>
          <FileText size={13} />
          {pages} {pages === 1 ? 'page' : 'pages'} read
        </span>
        <span>
          <Search size={13} />
          {searches} searches
        </span>
        <span>
          <Clock3 size={13} />
          {timeUnavailable ? 'Time unavailable' : duration(elapsed)}
        </span>
        <span className="token-metric">
          {state.tokens === undefined
            ? 'Tokens unavailable'
            : state.tokens.toLocaleString() + ' tokens'}
        </span>
        {active && (
          <button className="cancel-button" onClick={onCancel}>
            <Square size={10} />
            Cancel
          </button>
        )}
      </div>
    </div>
  )
}
