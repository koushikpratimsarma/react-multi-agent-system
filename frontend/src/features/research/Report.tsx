import { AGENT_NAME } from './branding'
import { memo, useMemo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'
import type { Root, RootContent, PhrasingContent } from 'mdast'
import { Download, MessageSquareText } from 'lucide-react'
import { CitationChip } from './Citation'
import { CopyButton } from './primitives'
import { canonicalUrl, resolveSource, sourceNumber, type RunState } from './model'
import { reportReferences, splitResponse, type ReportData } from './reportContent'

function remarkCitations() {
  return (tree: Root) => {
    const walk = (parent: Root | RootContent | PhrasingContent) => {
      if (
        !('children' in parent) ||
        ['link', 'linkReference', 'code', 'inlineCode'].includes(parent.type)
      )
        return
      const children: (RootContent | PhrasingContent)[] = []
      for (const child of parent.children) {
        if (child.type !== 'text') {
          walk(child)
          children.push(child)
          continue
        }
        let offset = 0
        for (const match of child.value.matchAll(/\[(\d+)\]/g)) {
          const index = match.index ?? 0
          if (index > offset)
            children.push({ type: 'text', value: child.value.slice(offset, index) })
          children.push({
            type: 'link',
            url: '#research-citation-' + match[1],
            children: [{ type: 'text', value: match[1] }],
          })
          offset = index + match[0].length
        }
        if (offset < child.value.length)
          children.push({ type: 'text', value: child.value.slice(offset) })
      }
      // The transformation only replaces text with phrasing links within their existing parent.
      parent.children = children as typeof parent.children
    }
    walk(tree)
  }
}
const MarkdownBody = memo(function MarkdownBody({
  data,
  onSource,
}: {
  data: ReportData
  onSource: (id: string, citationNumber?: number) => void
}) {
  const state = data
  return (
    <div className="report-content">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkCitations]}
        rehypePlugins={[rehypeSanitize]}
        skipHtml
        components={{
          a: ({ href, children }) => {
            const reference = href?.match(/^#research-citation-(\d+)$/)
            if (reference) {
              const number = Number(reference[1]),
                citation = data.citations[number]
              return (
                <CitationChip
                  number={number}
                  citation={citation}
                  source={citation ? resolveSource(state, citation.sourceId) : undefined}
                  onSelect={onSource}
                />
              )
            }
            const source = href
              ? Object.values(data.sources).find(
                  (item) => canonicalUrl(item.url) === canonicalUrl(href),
                )
              : undefined
            if (source) {
              const number = sourceNumber(state, source)
              return (
                <CitationChip
                  number={number}
                  citation={data.citations[number]}
                  source={source}
                  onSelect={onSource}
                />
              )
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            )
          },
          img: ({ alt }) => <span className="muted">[Image: {alt || 'omitted from report'}]</span>,
          table: ({ children }) => (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Report table">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {data.report}
      </ReactMarkdown>
    </div>
  )
})
export default memo(function Report({
  state,
  chat = false,
  onSource,
}: {
  state: RunState
  chat?: boolean
  onSource: (id: string, citationNumber?: number) => void
}) {
  const sections = useMemo(() => splitResponse(state.report), [state.report])
  const data = useMemo(
    () => ({
      report: sections.body,
      sources: state.sources,
      sourceOrder: state.sourceOrder,
      aliases: state.aliases,
      citations: state.citations,
    }),
    [sections.body, state.sources, state.sourceOrder, state.aliases, state.citations],
  )
  const markdown = state.report
  const download = () => {
    const sources = splitResponse(state.report).sources
      ? ''
      : reportReferences(state)
          .map(
            ({ number, source }) =>
              '[' +
              number +
              '] ' +
              (source ? source.title + ' — ' + source.url : 'Source metadata unavailable.'),
          )
          .join('\n\n')
    const content = state.report + (sources ? '\n\n## Sources\n\n' + sources : '')
    const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    const title = state.query
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 80)
      .replace(/^-|-$/g, '')
    link.href = url
    link.download = (title || 'research-report') + '.md'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const references = useMemo(() => reportReferences(data), [data])
  if (!state.report) return null
  const partial = state.status !== 'completed'
  return (
    <article
      className="report-section"
      aria-label={chat ? 'Assistant response' : 'Research report'}
    >
      <div className="report-toolbar">
        <div className="section-title">
          <MessageSquareText size={16} />
          <span className="assistant-label">{AGENT_NAME}</span>
        </div>
        <div className="report-actions">
          {!chat && state.status === 'completed' && state.reportKind === 'research' && (
            <button
              className="secondary"
              onClick={download}
              aria-label="Download report (Markdown)"
              title="Download report as Markdown"
            >
              <Download size={15} /> Download report
            </button>
          )}
          <CopyButton text={markdown} label="Copy response" compact />
        </div>
      </div>
      {partial && ['failed', 'cancelled'].includes(state.status) && (
        <p className="muted">Partial response</p>
      )}
      <MarkdownBody data={data} onSource={onSource} />
      {(references.length > 0 || sections.sources) && (
        <details className="report-sources" aria-label="Report sources">
          <summary>Sources {references.length > 0 && <span>{references.length}</span>}</summary>
          {sections.sources && !references.some((reference) => reference.source) ? (
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeSanitize]}
              skipHtml
              components={{
                a: ({ href, children }) => (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {children}
                  </a>
                ),
                img: () => null,
              }}
            >
              {sections.sources}
            </ReactMarkdown>
          ) : !references.length ? (
            <p className="muted">
              No source metadata was returned. Treat unsupported claims with care.
            </p>
          ) : (
            <ol>
              {references.map(({ number, source }) => (
                <li key={number} value={number}>
                  {source ? (
                    <>
                      <button className="text-button" onClick={() => onSource(source.id, number)}>
                        {source.title}
                      </button>
                      <a href={source.url} target="_blank" rel="noopener noreferrer">
                        Open original
                      </a>
                    </>
                  ) : (
                    <span className="muted">
                      Source metadata unavailable for citation {number}.
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </details>
      )}
    </article>
  )
})
