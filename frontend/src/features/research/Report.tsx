import { memo, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'
import type { Root, RootContent, PhrasingContent } from 'mdast'
import { Download, FileText, Printer } from 'lucide-react'
import { CitationChip } from './Citation'
import { CopyButton } from './primitives'
import { canonicalUrl, resolveSource, sourceNumber, type RunState, type Source } from './model'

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
export function reportReferences(state: ReportData) {
  const entries = new Map<number, { number: number; source?: Source }>()
  for (const id of state.sourceOrder) {
    const source = state.sources[id]
    const number = sourceNumber(state, source)
    entries.set(number, { number, source })
  }
  for (const citation of Object.values(state.citations))
    entries.set(citation.number, {
      number: citation.number,
      source: resolveSource(state, citation.sourceId),
    })
  for (const match of state.report.matchAll(/\[(\d+)\](?!\()/g)) {
    const number = Number(match[1])
    if (!entries.has(number)) entries.set(number, { number })
  }
  return [...entries.values()].sort((a, b) => a.number - b.number)
}
export function reportMarkdown(state: ReportData) {
  const escape = (value: string) => value.replace(/[\[\]\\]/g, '\\$&').replace(/\s+/g, ' ')
  return (
    state.report +
    '\n\n## Sources\n\n' +
    reportReferences(state)
      .map(({ number, source }) => {
        if (!source) return '- [' + number + '] Source metadata unavailable.'
        return (
          '- [' +
          number +
          '] [' +
          escape(source.title) +
          '](<' +
          source.url.replace(/>/g, '%3E') +
          '>)\n\n[' +
          number +
          ']: ' +
          source.url
        )
      })
      .join('\n\n')
  )
}
function saveMarkdown(text: string) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' }),
    url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'research-report.md'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
type ReportData = Pick<RunState, 'report' | 'sources' | 'sourceOrder' | 'aliases' | 'citations'>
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
  onSource,
}: {
  state: RunState
  onSource: (id: string, citationNumber?: number) => void
}) {
  const [exportError, setExportError] = useState('')
  const data = useMemo(
    () => ({
      report: state.report,
      sources: state.sources,
      sourceOrder: state.sourceOrder,
      aliases: state.aliases,
      citations: state.citations,
    }),
    [state.report, state.sources, state.sourceOrder, state.aliases, state.citations],
  )
  const markdown = useMemo(() => reportMarkdown(data), [data])
  const references = useMemo(() => reportReferences(data), [data])
  if (!state.report)
    return (
      <section className="report-placeholder">
        <FileText size={20} />
        <h2>
          {['completed', 'failed', 'cancelled'].includes(state.status)
            ? 'No report text was received'
            : 'Your report takes shape here'}
        </h2>
        <p>
          {['completed', 'failed', 'cancelled'].includes(state.status)
            ? 'Completed activity and any collected sources remain available for inspection.'
            : 'The agent will write a report after collecting and comparing the evidence.'}
        </p>
      </section>
    )
  const partial = state.status !== 'completed'
  return (
    <article className="report-section" aria-label="Research report">
      <div className="report-toolbar">
        <div className="section-title">
          <FileText size={16} />
          <h2>{partial ? 'Report in progress' : 'Research report'}</h2>
        </div>
        <div className="report-actions">
          <CopyButton text={markdown} label="Copy Markdown" compact />
          <button
            className="icon-button"
            aria-label="Export Markdown"
            title="Export Markdown"
            onClick={() => {
              try {
                saveMarkdown(markdown)
              } catch {
                setExportError('Export failed. Use Copy Markdown to save your report.')
              }
            }}
          >
            <Download size={16} />
          </button>
          <button
            className="icon-button"
            aria-label="Export PDF"
            title="Print or save as PDF"
            onClick={() => window.print()}
          >
            <Printer size={16} />
          </button>
        </div>
      </div>
      {partial && (
        <div className="report-partial">
          {state.status === 'running'
            ? 'Writing from the evidence collected so far.'
            : 'Partial report · received content has been preserved.'}
        </div>
      )}
      {exportError && (
        <p role="alert" className="error-text">
          {exportError}
        </p>
      )}
      <MarkdownBody data={data} onSource={onSource} />
      <section className="report-sources" aria-label="Report sources">
        <h2>Sources</h2>
        {!references.length ? (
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
                  <span className="muted">Source metadata unavailable for citation {number}.</span>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </article>
  )
})
