import { BookOpen, Check, Clock3, FileText, Search, Square } from 'lucide-react'
import { duration, type RunState } from './model'
export function RunHeader({
  state,
  title,
  elapsed,
  active,
  onCancel,
  timeUnavailable,
}: {
  state: RunState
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
  return (
    <div className="run-heading">
      <div className="run-kicker">
        <span className="eyebrow">RESEARCH SESSION</span>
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
