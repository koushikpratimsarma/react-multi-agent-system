import { memo, useMemo } from 'react'
import {
  Check,
  CheckCircle2,
  Circle,
  GitBranch,
  ListChecks,
  MessageSquareText,
  TriangleAlert,
} from 'lucide-react'
import { phases, type RunState, type Source, type Tool } from './model'
import { ToolCard } from './ToolCard'
import { VirtualList } from './VirtualList'
const noSources: Source[] = []
export function PhaseStepper({ state }: { state: RunState }) {
  const index = phases.indexOf(state.phase)
  const observed = new Set(
    state.events.filter((e) => e.type === 'phase_changed').map((e) => e.phase),
  )
  return (
    <div className="phase-section">
      <ol className="phase-stepper" aria-label="Research phases">
        {phases.map((phase, i) => (
          <li
            key={phase}
            className={
              observed.has(phase) && (state.status === 'completed' || i < index)
                ? 'done'
                : i === index
                  ? 'current'
                  : ''
            }
            aria-current={i === index ? 'step' : undefined}
          >
            {observed.has(phase) && (state.status === 'completed' || i < index) ? (
              <Check size={12} />
            ) : (
              <span className="phase-dot" />
            )}
            <span>{phase}</span>
          </li>
        ))}
      </ol>
      {state.inferredPhase && (
        <span className="phase-note">Phase inferred from received activity</span>
      )}
    </div>
  )
}
export const PlanCard = memo(function PlanCard({
  state,
  onApprove,
  onReject,
}: {
  state: RunState
  onApprove: () => void
  onReject: () => void
}) {
  if (!state.plan.length && !['running', 'awaiting_approval'].includes(state.status))
    return <div className="plan-unavailable">No research plan was returned for this run.</div>
  if (!state.plan.length)
    return (
      <div className="plan-card">
        <div className="section-title">
          <ListChecks size={17} />
          <strong>Building a research plan</strong>
        </div>
        <div className="skeleton" />
        <div className="skeleton short" />
      </div>
    )
  const completed = state.plan.filter((item) => item.status === 'success').length
  return (
    <details
      className="plan-card"
      open={state.status === 'awaiting_approval' || state.status === 'running'}
    >
      <summary>
        <ListChecks size={17} />
        <strong>Research plan</strong>
        <span className="muted">
          {completed}/{state.plan.length} explored
        </span>
        <Chevron />
      </summary>
      <ol className="plan-list">
        {state.plan.map((item) => (
          <li key={item.id} className={'plan-' + item.status}>
            {item.status === 'success' ? (
              <CheckCircle2 size={16} />
            ) : ['error', 'retrying'].includes(item.status) ? (
              <TriangleAlert size={16} />
            ) : (
              <Circle size={16} />
            )}
            <span>
              {item.text}
              {item.message && <small>{item.message}</small>}
            </span>
            <span className="sr-only">{item.status}</span>
          </li>
        ))}
      </ol>
      {state.status === 'awaiting_approval' && (
        <div className="approval-actions">
          <p>Review the plan before the agent starts its research.</p>
          <button className="primary" onClick={onApprove}>
            Approve & start research
          </button>
          <button className="secondary" onClick={onReject}>
            Decline plan
          </button>
        </div>
      )}
    </details>
  )
})
function Chevron() {
  return (
    <span className="plan-chevron" aria-hidden="true">
      ⌄
    </span>
  )
}
export function groupTools(tools: Tool[]): { id: string; tools: Tool[] }[] {
  const sorted = [...tools].sort((a, b) => (a.startedAt ?? Infinity) - (b.startedAt ?? Infinity))
  const groups: { id: string; tools: Tool[] }[] = []
  for (const tool of sorted) {
    const previous = groups[groups.length - 1]
    const explicit = tool.group
      ? groups.find((group) => group.tools[0].group === tool.group)
      : undefined
    if (explicit) {
      explicit.tools.push(tool)
      continue
    }
    const overlaps =
      previous &&
      tool.startedAt !== undefined &&
      previous.tools.some(
        (t) =>
          t.startedAt !== undefined &&
          tool.startedAt! >= t.startedAt &&
          tool.startedAt! < (t.endedAt ?? Infinity),
      )
    if (overlaps) previous.tools.push(tool)
    else groups.push({ id: tool.callId, tools: [tool] })
  }
  return groups
}
export const Timeline = memo(function Timeline({
  state,
  now,
  onInspect,
  onSource,
}: {
  state: RunState
  now: number
  onInspect: (id: string) => void
  onSource: (id: string) => void
}) {
  const tools = useMemo(() => Object.values(state.tools), [state.tools])
  const groups = useMemo(() => {
    const grouped = groupTools(tools)
    return tools.length <= 100
      ? grouped
      : grouped.flatMap((group) =>
          Array.from({ length: Math.ceil(group.tools.length / 2) }, (_, i) => ({
            id: group.id + ':' + i,
            tools: group.tools.slice(i * 2, i * 2 + 2),
          })),
        )
  }, [tools])
  const sourceMap = useMemo(() => {
    const map = new Map<string, Source[]>()
    for (const source of Object.values(state.sources))
      if (source.toolId) map.set(source.toolId, [...(map.get(source.toolId) ?? []), source])
    return map
  }, [state.sources])
  return (
    <section className="activity-section" aria-label="Live research activity">
      <div className="section-title">
        <span className={'activity-dot ' + (state.status === 'running' ? 'is-live' : '')} />
        <h2>Activity</h2>
        <span className="muted">{tools.length} tool calls</span>
        <span className="section-hint">A visible trail from question to answer</span>
      </div>
      {!tools.length && (
        <div className="activity-empty">
          <p>
            {state.status === 'awaiting_approval'
              ? 'Research begins after you approve the plan.'
              : state.status === 'running'
                ? 'Waiting for the first tool call. Every received step will appear here.'
                : 'No tool calls were recorded for this run.'}
          </p>
        </div>
      )}
      <VirtualList
        virtualize={tools.length > 100}
        items={groups}
        itemKey={(group) => group.id}
        label="Tool call timeline"
        render={(group) => (
          <div className="timeline-step">
            {group.tools.length > 1 && (
              <div className="parallel-label">
                <GitBranch size={13} />
                {group.tools.length} overlapping calls
              </div>
            )}
            <div className={group.tools.length > 1 ? 'parallel-tools' : ''}>
              {group.tools.map((tool) => (
                <ToolCard
                  key={tool.callId}
                  tool={tool}
                  sources={sourceMap.get(tool.callId) ?? noSources}
                  now={tool.endedAt ?? now}
                  onInspect={onInspect}
                  onSource={onSource}
                />
              ))}
            </div>
          </div>
        )}
      />
      {state.summaries.length > 0 && (
        <details className="reasoning-summary">
          <summary>
            <MessageSquareText size={15} />
            <strong>Agent summaries</strong>
            <span className="muted">{state.summaries.length} updates</span>
          </summary>
          <ul>
            {state.summaries.map((summary) => (
              <li key={summary.id}>{summary.text}</li>
            ))}
          </ul>
          <p className="muted">Only summaries explicitly supplied by the agent are shown.</p>
        </details>
      )}
    </section>
  )
})
