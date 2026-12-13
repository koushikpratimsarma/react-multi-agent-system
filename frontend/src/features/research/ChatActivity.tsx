import { memo, useState } from 'react'
import { ChevronRight, Clock3, Square } from 'lucide-react'
import { duration, type RunState } from './model'
import { Timeline } from './Timeline'

export const ChatActivity = memo(function ChatActivity({
  state,
  now,
  elapsed,
  onInspect,
  onSource,
}: {
  state: RunState
  now: number
  elapsed: number
  onInspect: (id: string) => void
  onSource: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const count = Object.keys(state.tools).length
  const running = state.status === 'running'
  const failed = Object.values(state.tools).filter((tool) => tool.status === 'error').length
  if (!count && !running && !state.summaries.length) return null
  return (
    <section className="chat-activity" aria-label="Assistant activity">
      {running && state.summaries.length > 0 && (
        <p className="work-update" role="status">
          {state.summaries.at(-1)?.text}
        </p>
      )}
      <details
        open={expanded || running || failed > 0}
        onToggle={(event) => {
          if (!running) setExpanded(event.currentTarget.open)
        }}
      >
        <summary>
          <Clock3 size={14} />
          <strong>
            {state.id.startsWith('history:')
              ? 'Recorded work'
              : (running ? 'Working' : 'Worked') + ' for ' + duration(elapsed)}
          </strong>
          <span>
            {count} {count === 1 ? 'step' : 'steps'}
          </span>
          {failed > 0 && <span className="error-text">{failed} failed</span>}
          <ChevronRight size={14} />
        </summary>
        <Timeline state={state} now={now} onInspect={onInspect} onSource={onSource} />
      </details>
    </section>
  )
})
export function ChatMetrics({ state, elapsed }: { state: RunState; elapsed: number }) {
  return (
    <p className="chat-metrics" aria-label="Response metrics">
      <span>{state.id.startsWith('history:') ? 'Time unavailable' : duration(elapsed)}</span>
      <span>
        {Object.keys(state.tools).length}{' '}
        {Object.keys(state.tools).length === 1 ? 'tool call' : 'tool calls'}
      </span>
      {state.usage && (
        <>
          <span>
            {state.usage.inputTokens.toLocaleString()} in
            {state.usage.cachedInputTokens !== undefined &&
              ' (' + state.usage.cachedInputTokens.toLocaleString() + ' cached)'}
          </span>
          <span>{state.usage.outputTokens.toLocaleString()} out</span>
          <span>Assistant model usage</span>
        </>
      )}
      {state.status === 'cancelled' && (
        <span>
          <Square size={10} />
          Cancelled
        </span>
      )}
    </p>
  )
}
