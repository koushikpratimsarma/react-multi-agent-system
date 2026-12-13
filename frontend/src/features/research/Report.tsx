import { memo, useMemo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'
import type { Root, RootContent, PhrasingContent } from 'mdast'
import { MessageSquareText } from 'lucide-react'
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
  return state.report
}
export function splitResponse(text: string) {
  const matches = [
    ...text.matchAll(
      /^(?:#{1,6}\s+|\*\*)(?:sources|references(?:\s+(?:and|&)\s+sources)?|citations)(?:\*\*)?\s*:?\s*$/gim,
    ),
  ]
  const heading = matches.at(-1)
  if (!heading || /^#{1,6}\s+\S/m.test(text.slice(heading.index + heading[0].length)))
    return { body: text, sources: '' }
  return {
    body: text.slice(0, heading.index).trimEnd(),
    sources: text.slice(heading.index + heading[0].length).trim(),
  }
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
          <span className="assistant-label">Assistant</span>
        </div>
        <div className="report-actions">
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
