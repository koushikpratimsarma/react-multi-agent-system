import { lazy, memo, Suspense, useState } from 'react'
import {
  Check,
  ChevronRight,
  Clock3,
  Code2,
  ExternalLink,
  FileText,
  Globe,
  Search,
  TriangleAlert,
} from 'lucide-react'
import { domain, duration, safeUrl, type Source, type Tool } from './model'
const JsonView = lazy(() => import('./JsonView'))
export function ToolIcon({ name, size = 16 }: { name: string; size?: number }) {
  const Icon = /search/i.test(name)
    ? Search
    : /code|python/i.test(name)
      ? Code2
      : /pdf|read/i.test(name)
        ? FileText
        : Globe
  return <Icon size={size} />
}
export const ToolCard = memo(function ToolCard({
  tool,
  sources,
  now,
  onInspect,
  onSource,
}: {
  tool: Tool
  sources: Source[]
  now: number
  onInspect: (id: string) => void
  onSource: (id: string) => void
}) {
  const [rawOpen, setRawOpen] = useState(false)
  const reading = /crawl|fetch|pdf|read/i.test(tool.name)
  const url = typeof tool.input?.url === 'string' ? safeUrl(tool.input.url) : undefined
  const elapsed =
    tool.startedAt === undefined ? undefined : duration((tool.endedAt ?? now) - tool.startedAt)
  const StatusIcon =
    tool.status === 'success'
      ? Check
      : ['error', 'retrying'].includes(tool.status)
        ? TriangleAlert
        : Clock3
  return (
    <article className={'tool-card status-' + tool.status} data-tool-id={tool.callId}>
      <details className="tool-disclosure">
        <summary>
          <span className="tool-icon">
            <ToolIcon name={tool.name} />
          </span>
          <span className="tool-heading">
            <span className="tool-name">{tool.name.replaceAll('_', ' ')}</span>
            <span className="tool-summary">{tool.summary}</span>
          </span>
          <span className={'tool-status ' + tool.status}>
            <StatusIcon size={13} />
            <span>{tool.status}</span>
          </span>
          {elapsed && <time className="tool-duration">{elapsed}</time>}
          <ChevronRight className="disclosure" size={15} />
        </summary>
        <div className="tool-expanded">
          <div className="tool-expanded-actions">
            {url && (
              <a href={url} target="_blank" rel="noopener noreferrer">
                {domain(url)} <ExternalLink size={12} />
              </a>
            )}
            <button className="text-button" onClick={() => onInspect(tool.callId)}>
              Open activity inspector
            </button>
          </div>
          {reading && (
            <p className="muted">
              {tool.httpStatus === undefined
                ? 'HTTP status unavailable'
                : 'HTTP ' + tool.httpStatus}
            </p>
          )}
          {tool.retries.length > 0 && (
            <div className="retry-history">
              <strong>Errors & retries</strong>
              {tool.retries.map((error, i) => (
                <p key={i}>
                  <TriangleAlert size={13} />
                  {error}
                </p>
              ))}
            </div>
          )}
          {tool.output && (
            <div className="output-preview">
              <span className="eyebrow">OUTPUT PREVIEW</span>
              <p>
                {tool.output.slice(0, 1600)}
                {tool.output.length > 1600 ? '…' : ''}
              </p>
            </div>
          )}
          <details
            className="raw-details"
            onToggle={(event) => setRawOpen(event.currentTarget.open)}
          >
            <summary>Input arguments & raw event data</summary>
            {rawOpen && (
              <Suspense fallback={<div className="skeleton" />}>
                <JsonView
                  value={{
                    input: tool.input ?? {},
                    output: tool.output,
                    status: tool.status,
                    callId: tool.callId,
                    httpStatus: tool.httpStatus,
                  }}
                />
              </Suspense>
            )}
          </details>
        </div>
      </details>
      {tool.status === 'running' && reading && (
        <div className="reading-state">
          <span>Reading the original page…</span>
          <div className="skeleton" />
          <div className="skeleton short" />
        </div>
      )}
      {(tool.error || tool.progress) && (
        <div className={'tool-message ' + (tool.error ? 'has-error' : '')}>
          {tool.status === 'success' && tool.error
            ? 'Recovered after retry · ' + tool.error
            : tool.progress || tool.error}
        </div>
      )}
      {tool.resultCount !== undefined && (
        <p className="tool-result-count">
          {tool.resultCount} {tool.resultCount === 1 ? 'search result' : 'search results'}
        </p>
      )}
      {sources.length > 0 && (
        <div className="source-chips">
          {sources.slice(0, 3).map((source) => (
            <button key={source.id} onClick={() => onSource(source.id)} title={source.title}>
              <Globe size={12} />
              {domain(source.url)}
            </button>
          ))}
        </div>
      )}
    </article>
  )
})
