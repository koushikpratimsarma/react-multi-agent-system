import { memo, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'
import type { Root, RootContent, PhrasingContent } from 'mdast'
import { Download, FileText, Printer } from 'lucide-react'
import { CitationChip } from './Citation'
import { CopyButton } from './primitives'
import { canonicalUrl, resolveSource, sourceNumber, type RunState } from './model'

function remarkCitations() {
  return (tree: Root) => {
    const walk = (parent: Root | RootContent | PhrasingContent) => {
      if (!('children' in parent) || ['link', 'linkReference', 'code', 'inlineCode'].includes(parent.type)) return
      const children: (RootContent | PhrasingContent)[] = []
      for (const child of parent.children) {
        if (child.type !== 'text') { walk(child); children.push(child); continue }
        let offset = 0
        for (const match of child.value.matchAll(/\[(\d+)\]/g)) {
          const index = match.index ?? 0
          if (index > offset) children.push({ type: 'text', value: child.value.slice(offset, index) })
          children.push({ type: 'link', url: '#research-citation-' + match[1], children: [{ type: 'text', value: match[1] }] })
          offset = index + match[0].length
        }
        if (offset < child.value.length) children.push({ type: 'text', value: child.value.slice(offset) })
      }
      // The transformation only replaces text with phrasing links within their existing parent.
      parent.children = children as typeof parent.children
    }
    walk(tree)
  }
}
export function reportMarkdown(state: RunState) {
  const entries = state.sourceOrder.map(id => state.sources[id]).sort((a, b) => sourceNumber(state, a) - sourceNumber(state, b))
  const escape = (value: string) => value.replace(/[\[\]\\]/g, '\\$&').replace(/\s+/g, ' ')
  return state.report + '\n\n## Sources\n\n' + entries.map(source => {
    const number = sourceNumber(state, source)
    return number + '. [' + escape(source.title) + '](<' + source.url.replace(/>/g, '%3E') + '>)\n\n[' + number + ']: ' + source.url
  }).join('\n\n')
}
function saveMarkdown(text: string) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' }), url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = 'research-report.md'; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
type ReportData = Pick<RunState, 'report' | 'sources' | 'sourceOrder' | 'aliases' | 'citations'>
const MarkdownBody = memo(function MarkdownBody({ data, onSource }: { data: ReportData; onSource: (id: string) => void }) {
  const state = data as RunState
  return <div className="report-content"><ReactMarkdown remarkPlugins={[remarkGfm, remarkCitations]} rehypePlugins={[rehypeSanitize]} skipHtml components={{
    a: ({ href, children }) => {
      const reference = href?.match(/^#research-citation-(\d+)$/)
      if (reference) {
        const number = Number(reference[1]), citation = data.citations[number]
        return <CitationChip number={number} citation={citation} source={citation ? resolveSource(state, citation.sourceId) : undefined} onSelect={onSource}/>
      }
      const source = href ? Object.values(data.sources).find(item => canonicalUrl(item.url) === canonicalUrl(href)) : undefined
      if (source) return <CitationChip number={sourceNumber(state, source)} source={source} onSelect={onSource}/>
      return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    },
    img: ({ alt }) => <span className="muted">[Image: {alt || 'omitted from report'}]</span>,
    table: ({ children }) => <div className="table-scroll" tabIndex={0} role="region" aria-label="Report table"><table>{children}</table></div>,
  }}>{data.report}</ReactMarkdown></div>
})
export default memo(function Report({ state, onSource }: { state: RunState; onSource: (id: string) => void }) {
  const [exportError, setExportError] = useState('')
  const data = useMemo(() => ({ report: state.report, sources: state.sources, sourceOrder: state.sourceOrder, aliases: state.aliases, citations: state.citations }), [state.report, state.sources, state.sourceOrder, state.aliases, state.citations])
  const markdown = useMemo(() => reportMarkdown(state), [state])
  if (!state.report) return <section className="report-placeholder"><FileText size={20}/><h2>Your report takes shape here</h2><p>{state.status === 'completed' ? 'The backend returned no report for this run.' : 'The agent will write a report after collecting and comparing the evidence.'}</p></section>
  const partial = state.status !== 'completed'
  return <article className="report-section" aria-label="Research report"><div className="report-toolbar"><div className="section-title"><FileText size={16}/><h2>{partial ? 'Report in progress' : 'Research report'}</h2></div><div className="report-actions"><CopyButton text={markdown} label="Copy Markdown" compact/><button className="icon-button" aria-label="Export Markdown" title="Export Markdown" onClick={() => { try { saveMarkdown(markdown) } catch { setExportError('Export failed. Use Copy Markdown to save your report.') } }}><Download size={16}/></button><button className="icon-button" aria-label="Export PDF" title="Print or save as PDF" onClick={() => window.print()}><Printer size={16}/></button></div></div>
    {partial && <div className="report-partial">{state.status === 'running' ? 'Writing from the evidence collected so far.' : 'Partial report ? received content has been preserved.'}</div>}{exportError && <p role="alert" className="error-text">{exportError}</p>}
    <MarkdownBody data={data} onSource={onSource}/>
    <section className="report-sources" aria-label="Report sources"><h2>Sources</h2>{!state.sourceOrder.length ? <p className="muted">No source metadata was returned. Treat unsupported claims with care.</p> : <ol>{state.sourceOrder.map(id => state.sources[id]).sort((a, b) => sourceNumber(state, a) - sourceNumber(state, b)).map(source => <li key={source.id} value={sourceNumber(state, source)}><button className="text-button" onClick={() => onSource(source.id)}>{source.title}</button><a href={source.url} target="_blank" rel="noopener noreferrer">Open original</a></li>)}</ol>}</section>
  </article>
})
