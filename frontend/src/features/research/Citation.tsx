import { useRef, useState } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { ExternalLink, FileSearch, Globe } from 'lucide-react'
import { domain, type Citation, type Source } from './model'
export function SourceMark({ source }: { source: Source }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className="source-mark">
      {source.favicon && !failed ? (
        <img
          src={source.favicon}
          alt=""
          width="16"
          height="16"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <Globe size={15} />
      )}
    </span>
  )
}
export function CitationChip({
  number,
  source,
  citation,
  onSelect,
}: {
  number: number
  source?: Source
  citation?: Citation
  onSelect: (id: string, citationNumber?: number) => void
}) {
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const show = () => {
    clearTimeout(timer.current)
    setOpen(true)
  }
  const hide = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(false), 150)
  }
  const passage = citation?.passage
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          className={'citation-chip' + (!source ? ' unresolved' : '')}
          aria-label={
            'Citation ' + number + (source ? ': ' + source.title : ': source metadata unavailable')
          }
          onPointerEnter={show}
          onPointerLeave={hide}
          onClick={(event) => {
            event.preventDefault()
            if (source) {
              setOpen(false)
              onSelect(source.id, number)
            } else show()
          }}
        >
          {number}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="citation-popover"
          sideOffset={8}
          collisionPadding={16}
          onPointerEnter={show}
          onPointerLeave={hide}
          onFocusCapture={show}
          onBlur={hide}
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
              <span className="eyebrow">
                {passage ? 'SUPPORTING PASSAGE' : 'RETRIEVED EXCERPT'}
              </span>
              {passage || source.snippet ? (
                <blockquote>{passage || source.snippet}</blockquote>
              ) : (
                <p className="muted">The backend has not supplied a passage for this citation.</p>
              )}
              {!passage && (
                <p className="evidence-note">Claim-level support has not been supplied.</p>
              )}
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                Open original <ExternalLink size={12} />
              </a>
              <button
                className="text-button"
                onClick={() => {
                  onSelect(source.id, number)
                  setOpen(false)
                }}
              >
                Inspect source
              </button>
            </>
          ) : (
            <div className="missing-citation">
              <FileSearch size={20} />
              <strong>Source {number} is pending</strong>
              <p>
                This citation has no unambiguous source mapping yet. It will reconcile if the
                backend supplies one.
              </p>
            </div>
          )}
          <Popover.Arrow className="popover-arrow" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
