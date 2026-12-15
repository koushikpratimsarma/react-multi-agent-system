import { useRef } from 'react'
import { FileText, LoaderCircle, Plus, X } from 'lucide-react'
import type { Attachment } from './useAttachments'

export function AttachmentButton({
  disabled,
  onAdd,
  onOpen,
}: {
  disabled: boolean
  onAdd: (files: FileList) => void
  onOpen: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept=".pdf,.docx,.png,.jpg,.jpeg"
        aria-label="Upload documents"
        onChange={(event) => {
          if (event.target.files?.length) onAdd(event.target.files)
          event.target.value = ''
        }}
      />
      <button
        type="button"
        className="icon-button attachment-add"
        aria-label="Attach files"
        title="Attach PDF, DOCX or images (5 MB each)"
        disabled={disabled}
        onClick={() => {
          onOpen()
          input.current?.click()
        }}
      >
        <Plus size={18} />
      </button>
    </>
  )
}

export function AttachmentList({
  items,
  error,
  disabled,
  onRemove,
}: {
  items: Attachment[]
  error: string
  disabled: boolean
  onRemove: (item: Attachment) => void
}) {
  return (
    <>
      {items.length > 0 && (
        <ul className="attachment-list" aria-label="Attached files">
          {items.map((item) => {
            const pending = item.status === 'uploading' || item.status === 'processing'
            return (
              <li key={item.key} className={item.status === 'failed' ? 'failed' : ''}>
                {pending ? (
                  <LoaderCircle size={16} className="attachment-spinner" />
                ) : (
                  <FileText size={16} />
                )}
                <div>
                  <span className="attachment-name">{item.filename}</span>
                  <small role={item.status === 'failed' ? 'alert' : 'status'}>
                    {item.status === 'failed'
                      ? item.error
                      : item.status === 'ready'
                        ? 'Ready'
                        : item.status === 'uploading'
                          ? 'Uploading...'
                          : 'Processing...'}
                  </small>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={'Remove ' + item.filename}
                  disabled={disabled || pending}
                  onClick={() => onRemove(item)}
                >
                  <X size={14} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {error && (
        <p role="alert" className="error-text attachment-error">
          {error}
        </p>
      )}
    </>
  )
}
