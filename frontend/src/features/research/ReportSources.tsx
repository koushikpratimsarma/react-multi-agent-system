import * as Popover from '@radix-ui/react-popover'
import { ChevronRight, ExternalLink, FileSearch } from 'lucide-react'
import { EvidenceLink } from '../attachments/EvidenceLink'
import { SourceMark } from './Citation'
import { domain, resolveSource, type Source } from './model'
import { type ReportData } from './reportContent'

type Reference = { number: number; source?: Source }

export function ReportSources({
  references,
  appendix,
  data,
  onSource,
}: {
  references: Reference[]
  appendix: string
  data: ReportData
  onSource: (id: string, number?: number) => void
}) {
  const items = references
  if (!items.length && !appendix) return null
  return (
    <details className="report-sources" aria-label="Report sources">
      <summary>
        <ChevronRight size={13} className="disclosure" aria-hidden="true" />
        Sources {items.length > 0 && <span>{items.length}</span>}
      </summary>
      {items.length > 0 ? (
        <div className="report-source-strip" role="list" aria-label="Source links">
          {items.map(({ number, source }) => (
            <div role="listitem" key={number}>
              <Popover.Root>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    className="report-source-pill"
                    aria-label={'Source ' + number + ': ' + (source?.title || 'Link unavailable')}
                  >
                    {source ? <SourceMark source={source} /> : <FileSearch size={15} />}
                    <span>
                      {source
                        ? /\/api\/documents\//.test(source.url)
                          ? source.title
                          : domain(source.url)
                        : 'Link unavailable'}
                    </span>
                    <small>{number}</small>
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    className="source-pill-preview"
                    side="top"
                    align="start"
                    sideOffset={8}
                    collisionPadding={16}
                    aria-label={'Source ' + number + ' preview'}
                  >
                    {source ? (
                      <>
                        <div className="citation-source">
                          <SourceMark source={source} />
                          <div>
                            <strong>{source.title}</strong>
                            <small>{domain(source.url)}</small>
                          </div>
                        </div>
                        {source.snippet && (
                          <p className="source-pill-excerpt">{source.snippet.slice(0, 400)}</p>
                        )}
                        <div className="source-pill-actions">
                          <EvidenceLink href={source.url}>
                            Open original <ExternalLink size={12} />
                          </EvidenceLink>
                          {resolveSource(data, source.id) && (
                            <Popover.Close asChild>
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => onSource(source.id, number)}
                              >
                                Inspect source
                              </button>
                            </Popover.Close>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <strong>Original link unavailable</strong>
                        <p>An original source link was not included with this reference.</p>
                      </>
                    )}
                    <Popover.Arrow className="popover-arrow" />
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            </div>
          ))}
        </div>
      ) : (
        <p className="source-links-empty">No original links were included.</p>
      )}
    </details>
  )
}
