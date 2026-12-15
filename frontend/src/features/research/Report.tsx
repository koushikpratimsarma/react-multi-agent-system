import { EvidenceLink } from '../attachments/EvidenceLink'
import { AGENT_NAME } from './branding'
import { memo, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'
import { Download, MessageSquareText } from 'lucide-react'
import { ReportSources } from './ReportSources'
import { CitationChip } from './Citation'
import { CopyButton } from './primitives'
import { copyReport } from './reportClipboard'
import { remarkSourceReferences } from './remarkSourceReferences'
import { canonicalUrl, resolveSource, sourceNumber, type RunState } from './model'
import {
  citationSource,
  reportReferences,
  sourceAppendix,
  withSourceAppendix,
  splitResponse,
  type ReportData,
} from './reportContent'

const MarkdownBody = memo(function MarkdownBody({
  data,
  onSource,
  knownSources,
}: {
  knownSources: RunState['sources']
  data: ReportData
  onSource: (id: string, citationNumber?: number) => void
}) {
  const state = data
  return (
    <div className="report-content">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkSourceReferences, { numeric: true }]]}
        rehypePlugins={[rehypeSanitize]}
        skipHtml
        components={{
          a: ({ node: _node, href, children, ...props }) => {
            const reference = href?.match(/^#research-citation-(\d+)$/)
            if (reference) {
              const number = Number(reference[1]),
                citation = data.citations[number]
              return (
                <CitationChip
                  number={number}
                  citation={citation}
                  source={citation ? citationSource(state, citation.sourceId) : undefined}
                  onSelect={
                    citation &&
                    resolveSource(
                      { sources: knownSources, aliases: state.aliases },
                      citation.sourceId,
                    )
                      ? onSource
                      : undefined
                  }
                />
              )
            }
            if (href?.startsWith('#')) {
              return (
                <a {...props} href={href}>
                  {children}
                </a>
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
                  onSelect={knownSources[source.id] ? onSource : undefined}
                />
              )
            }
            return (
              <EvidenceLink href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </EvidenceLink>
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
  const appendix = useMemo(() => sourceAppendix(sections.sources), [sections.sources])
  const data = useMemo(
    () =>
      withSourceAppendix(
        {
          report: sections.body,
          sources: state.sources,
          sourceOrder: state.sourceOrder,
          aliases: state.aliases,
          citations: state.citations,
        },
        appendix,
      ),
    [sections.body, state.sources, state.sourceOrder, state.aliases, state.citations, appendix],
  )
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const download = async () => {
    if (exporting) return
    setExporting(true)
    setExportError('')
    try {
      const { downloadReportPdf } = await import('./reportPdf')
      await downloadReportPdf(state)
    } catch {
      setExportError('Could not download the PDF. Please try again.')
    } finally {
      setExporting(false)
    }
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
      </div>
      {partial && ['failed', 'cancelled'].includes(state.status) && (
        <p className="muted">Partial response</p>
      )}
      <MarkdownBody data={data} knownSources={state.sources} onSource={onSource} />
      <ReportSources
        references={references}
        appendix={sections.sources}
        data={state}
        onSource={onSource}
      />
      <div className="report-actions" aria-label="Response actions">
        <CopyButton
          text={state.report}
          label="Copy response"
          compact
          disabled={!['completed', 'failed', 'cancelled'].includes(state.status)}
          onCopy={() => copyReport(state.report)}
        />
        {!chat && state.status === 'completed' && state.reportKind === 'research' && (
          <button
            className="secondary"
            onClick={() => {
              void download()
            }}
            disabled={exporting}
            aria-busy={exporting}
            aria-label={exporting ? 'Preparing PDF' : 'Download report (PDF)'}
            title="Download report as PDF"
          >
            <Download size={15} /> {exporting ? 'Preparing PDF...' : 'Download PDF'}
          </button>
        )}
      </div>
      {exportError && (
        <p className="error-text" role="alert">
          {exportError}
        </p>
      )}
    </article>
  )
})
