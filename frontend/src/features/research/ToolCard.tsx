import { memo } from 'react'
import {
  Check,
  ChevronRight,
  Clock3,
  Code2,
  ExternalLink,
  FileText,
  Globe,
  LoaderCircle,
  Search,
  TriangleAlert,
} from 'lucide-react'
import { EvidenceLink } from '../attachments/EvidenceLink'
import { domain, duration, safeUrl, type Source, type Tool } from './model'
import { activityLabel, activityQuery, activityText } from './activityPresentation'

export function ToolIcon({ name, size = 16 }: { name: string; size?: number }) {
  const Icon = /document|retriev|pdf|read/i.test(name)
    ? FileText
    : /search/i.test(name)
      ? Search
      : /code|python/i.test(name)
        ? Code2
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
  const query = activityQuery(tool)
  const reading = /crawl|fetch|pdf|read/i.test(tool.name)
  const url = typeof tool.input?.url === 'string' ? safeUrl(tool.input.url) : undefined
  const label = activityLabel(tool.name)
  const summary = activityText(query || (url ? domain(url) : tool.summary))
  const elapsed =
    tool.startedAt === undefined ? undefined : duration((tool.endedAt ?? now) - tool.startedAt)
  const StatusIcon =
    tool.status === 'running'
      ? LoaderCircle
      : tool.status === 'success'
        ? Check
        : ['error', 'retrying'].includes(tool.status)
          ? TriangleAlert
          : Clock3
  const status = {
    queued: 'Queued',
    running: 'Running',
    success: 'Complete',
    error: 'Failed',
    retrying: 'Retrying',
    interrupted: 'Interrupted',
  }[tool.status]
  return (
    <article className={'tool-card status-' + tool.status} data-tool-id={tool.callId}>
      <details className="tool-disclosure">
        <summary>
          <ChevronRight className="disclosure" size={14} aria-hidden="true" />
          <span className="tool-icon" aria-hidden="true">
            <ToolIcon name={tool.name} size={14} />
          </span>
          <span className="tool-heading">
            <span className="tool-name">{label}</span>
            <span className="tool-summary" title={summary}>
              {summary}
            </span>
          </span>
          <span className={'tool-status ' + tool.status} title={status}>
            <StatusIcon size={13} aria-hidden="true" />
            <span
              className={tool.status === 'error' || tool.status === 'retrying' ? '' : 'sr-only'}
            >
              {status}
            </span>
          </span>
          {elapsed && <time className="tool-duration">{elapsed}</time>}
        </summary>
        <div className="tool-expanded">
          {query && (
            <p className="activity-query">
              <strong>Search query</strong>: {query}
            </p>
          )}
          {url && (
            <EvidenceLink href={url}>
              {domain(url)} <ExternalLink size={12} />
            </EvidenceLink>
          )}
          {reading && tool.httpStatus !== undefined && (
            <p className="muted">HTTP {tool.httpStatus}</p>
          )}
          {tool.status === 'running' && reading && (
            <p className="muted">Reading the original page...</p>
          )}
          {(tool.error || tool.progress) && (
            <p className={'tool-message ' + (tool.error ? 'has-error' : '')}>
              {tool.status === 'success' && tool.error
                ? 'Recovered after retry: ' + activityText(tool.error)
                : activityText(tool.error || tool.progress || '')}
            </p>
          )}
          {tool.retries.length > 0 && (
            <div className="retry-history">
              <strong>Errors &amp; retries</strong>
              {tool.retries.map((error, i) => (
                <p key={i}>
                  <TriangleAlert size={13} />
                  {activityText(error)}
                </p>
              ))}
            </div>
          )}
          {tool.resultCount !== undefined && (
            <p className="tool-result-count">
              {tool.resultCount} {tool.resultCount === 1 ? 'result' : 'results'}
            </p>
          )}
          {sources.length > 0 && (
            <div className="source-chips">
              {sources.slice(0, 3).map((source) => (
                <button
                  type="button"
                  key={source.id}
                  onClick={() => onSource(source.id)}
                  title={source.title}
                >
                  <Globe size={12} />
                  {domain(source.url)}
                </button>
              ))}
            </div>
          )}
          {tool.output && (
            <div className="output-preview">
              <span className="muted">Result</span>
              <p>
                {activityText(tool.output.slice(0, 1600))}
                {tool.output.length > 1600 ? '\u2026' : ''}
              </p>
            </div>
          )}
          <div className="tool-expanded-actions">
            <button type="button" className="text-button" onClick={() => onInspect(tool.callId)}>
              View step details
            </button>
          </div>
        </div>
      </details>
    </article>
  )
})
