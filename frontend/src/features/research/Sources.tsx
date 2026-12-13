import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, ExternalLink, FileSearch, Search, SlidersHorizontal, X } from 'lucide-react'
import { SourceMark } from './Citation'
import {
  citedCount,
  domain,
  resolveSource,
  sourceNumber,
  type RunState,
  type Source,
} from './model'
import { VirtualList } from './VirtualList'
import { ToolIcon } from './ToolCard'
const JsonView = lazy(() => import('./JsonView'))
function SourceCard({
  source,
  state,
  selected,
  selectedCitation,
  onSelect,
}: {
  source: Source
  state: RunState
  selected: boolean
  selectedCitation?: number
  onSelect: (id: string) => void
}) {
  const ref = useRef<HTMLElement>(null),
    number = sourceNumber(state, source)
  const chosen = selectedCitation === undefined ? undefined : state.citations[selectedCitation]
  const citation =
    chosen && resolveSource(state, chosen.sourceId)?.id === source.id
      ? chosen
      : Object.values(state.citations).find(
          (item) => resolveSource(state, item.sourceId)?.id === source.id && item.passage,
        )
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView?.({ behavior: 'auto', block: 'nearest' })
  }, [selected])
  const count = citedCount(state, source)
  return (
    <article
      ref={ref}
      className={'source-card' + (selected ? ' selected' : '')}
      data-source-id={source.id}
      aria-label={'Source ' + number + ': ' + source.title}
      aria-current={selected ? 'true' : undefined}
      tabIndex={selected ? -1 : undefined}
    >
      <button className="source-select" onClick={() => onSelect(source.id)} aria-pressed={selected}>
        <span className="source-topline">
          <SourceMark source={source} />
          <span>{domain(source.url)}</span>
          <span className="source-number">{number}</span>
        </span>
        <strong>{source.title}</strong>
      </button>
      {source.snippet && <p className="source-snippet">{source.snippet}</p>}
      <div className="source-meta">
        <span className="badge">{source.assessment || 'Assessment unavailable'}</span>
        <span>
          Cited {count} {count === 1 ? 'time' : 'times'}
        </span>
      </div>
      <div className="source-date">
        {source.publishedAt ? 'Published ' + source.publishedAt : 'Publication date unavailable'}
      </div>
      {selected && (
        <div className="source-preview">
          <span className="eyebrow">
            {citation?.passage ? 'EXACT SUPPORTING PASSAGE' : 'EVIDENCE PREVIEW'}
          </span>
          {citation?.passage ? (
            <blockquote>{citation.passage}</blockquote>
          ) : (
            <p>
              The backend has not provided an exact supporting passage for this source. Retrieved
              excerpts above are not claim verification.
            </p>
          )}
        </div>
      )}
      <a className="source-original" href={source.url} target="_blank" rel="noopener noreferrer">
        Open original <ExternalLink size={12} />
      </a>
    </article>
  )
}
export function Sources({
  state,
  selectedSource,
  selectedTool,
  selectedCitation,
  tab,
  onTab,
  onSource,
  onClose,
}: {
  state: RunState
  selectedSource?: string
  selectedTool?: string
  selectedCitation?: number
  tab: 'sources' | 'activity'
  onTab: (tab: 'sources' | 'activity') => void
  onSource: (id: string) => void
  onClose?: () => void
}) {
  const [search, setSearch] = useState('')
  const sources = useMemo(
    () =>
      state.sourceOrder
        .map((id) => state.sources[id])
        .filter((source) =>
          (source.title + ' ' + source.url).toLowerCase().includes(search.toLowerCase()),
        ),
    [state.sources, state.sourceOrder, search],
  )
  const tool = selectedTool ? state.tools[selectedTool] : undefined
  return (
    <aside className="inspector-pane" aria-label="Sources and activity inspector">
      <div className="panel-header">
        <BookOpen size={17} />
        <strong>Evidence</strong>
        <span className="badge">{state.sourceOrder.length}</span>
        {onClose && (
          <button
            className="icon-button panel-close"
            aria-label="Collapse evidence panel"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        )}
      </div>
      <div className="inspector-tabs" role="tablist" aria-label="Inspector">
        <button
          role="tab"
          id="sources-tab"
          aria-controls="sources-content"
          aria-selected={tab === 'sources'}
          tabIndex={tab === 'sources' ? 0 : -1}
          onClick={() => onTab('sources')}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight') {
              onTab('activity')
              document.getElementById('activity-tab')?.focus()
            }
          }}
        >
          Sources
        </button>
        <button
          role="tab"
          id="activity-tab"
          aria-controls="activity-content"
          aria-selected={tab === 'activity'}
          tabIndex={tab === 'activity' ? 0 : -1}
          onClick={() => onTab('activity')}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              onTab('sources')
              document.getElementById('sources-tab')?.focus()
            }
          }}
        >
          Activity details
        </button>
      </div>
      {tab === 'sources' ? (
        <div
          className="sources-content"
          role="tabpanel"
          id="sources-content"
          aria-labelledby="sources-tab"
        >
          <label className="source-search search-field">
            <Search size={14} />
            <input
              aria-label="Filter sources"
              placeholder="Find a source…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {!sources.length ? (
            <div className="panel-empty">
              <FileSearch size={26} />
              <h3>{search ? 'No matching sources' : 'Evidence starts here'}</h3>
              <p>
                {search
                  ? 'Try another title or domain.'
                  : state.status === 'completed'
                    ? 'No sources were returned for this run.'
                    : 'Sources appear as the agent discovers them. Select a citation to inspect its evidence.'}
              </p>
            </div>
          ) : (
            <VirtualList
              items={sources}
              itemKey={(source) => source.id}
              estimate={240}
              focusIndex={sources.findIndex((source) => source.id === selectedSource)}
              label="Research sources"
              render={(source) => (
                <SourceCard
                  source={source}
                  state={state}
                  selected={source.id === selectedSource}
                  selectedCitation={selectedCitation}
                  onSelect={onSource}
                />
              )}
            />
          )}
        </div>
      ) : (
        <div
          className="inspector-content"
          role="tabpanel"
          id="activity-content"
          aria-labelledby="activity-tab"
        >
          {tool ? (
            <>
              <div className="inspected-tool">
                <ToolIcon name={tool.name} />
                <h3>{tool.name.replaceAll('_', ' ')}</h3>
                <span className="badge">{tool.status}</span>
              </div>
              <p>{tool.summary}</p>
              {tool.error && <div className="notice error">{tool.error}</div>}
              <span className="eyebrow">RECEIVED TOOL DATA</span>
              <Suspense fallback={<div className="skeleton" />}>
                <JsonView value={tool} />
              </Suspense>
              <details className="raw-details">
                <summary>Raw lifecycle events</summary>
                <Suspense fallback={<div className="skeleton" />}>
                  <JsonView
                    value={state.events.filter(
                      (event) => 'callId' in event && event.callId === tool.callId,
                    )}
                  />
                </Suspense>
              </details>
            </>
          ) : (
            <div className="panel-empty">
              <SlidersHorizontal size={24} />
              <h3>Look inside a step</h3>
              <p>
                Expand a tool call and choose “Open activity inspector” to see its inputs, output,
                timing, and raw lifecycle events.
              </p>
            </div>
          )}
        </div>
      )}
      <div className="inspector-footer">
        <span className="evidence-dot" /> Evidence, with the context intact.
      </div>
    </aside>
  )
}
