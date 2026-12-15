import { ArrowUp, Layers3, MessageSquareText } from 'lucide-react'
import type { FormEvent, RefObject, ReactNode } from 'react'
import type { ConversationMode } from './ModeSwitcher'
export function Composer({
  mode,
  value,
  onChange,
  onSubmit,
  disabled,
  steering = false,
  sending = false,
  hint,
  feedback,
  initial = false,
  inputRef,
  attachmentControl,
  attachmentList,
  modeControl,
}: {
  attachmentControl?: ReactNode
  attachmentList?: ReactNode
  modeControl?: ReactNode
  mode: ConversationMode
  value: string
  onChange: (value: string) => void
  onSubmit: (event: FormEvent) => void
  disabled: boolean
  steering?: boolean
  sending?: boolean
  hint?: string
  feedback?: { error: boolean; text: string }
  initial?: boolean
  inputRef?: RefObject<HTMLTextAreaElement | null>
}) {
  const inputId = initial ? 'research-query' : 'followup-message'
  const taskTooLong = steering && value.trim().length > 2000
  const notice = taskTooLong
    ? {
        error: true,
        text: 'Added tasks can contain up to 2,000 characters. Your full draft is kept.',
      }
    : feedback
  return (
    <form className="query-composer followup-composer" onSubmit={onSubmit}>
      {attachmentList}
      <label className="sr-only" htmlFor={inputId}>
        {initial && mode === 'research' ? 'Research question' : 'Message'}
      </label>
      <textarea
        id={inputId}
        ref={inputRef}
        required={initial}
        rows={2}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={
          steering
            ? 'Add another task to this research…'
            : initial
              ? mode === 'chat'
                ? 'Ask anything…'
                : 'What would you like to understand?'
              : mode === 'chat'
                ? 'Ask a follow-up or start a new topic…'
                : 'What would you like to research next?'
        }
        aria-describedby={notice || hint ? 'composer-feedback' : undefined}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            if (!disabled && !sending && !taskTooLong) event.currentTarget.form?.requestSubmit()
          }
        }}
      />
      <div className="composer-footer">
        <div className="composer-tools">
          {attachmentControl}
          {modeControl ?? (
            <span>
              {mode === 'research' ? <Layers3 size={14} /> : <MessageSquareText size={14} />}
              {mode === 'research' ? 'Deep research' : 'Chat'}
            </span>
          )}
        </div>
        <button
          className="primary"
          disabled={disabled || sending || !value.trim() || taskTooLong}
          aria-label={
            sending
              ? 'Adding task'
              : steering
                ? 'Add task'
                : initial && mode === 'research'
                  ? 'Start research'
                  : 'Send'
          }
          title={steering ? 'Add this task to the current research run' : hint}
        >
          <ArrowUp size={16} />
          {initial && mode === 'research' && 'Start research'}
        </button>
      </div>
      {(notice || hint) && (
        <p
          id="composer-feedback"
          className={notice?.error ? 'error-text composer-feedback' : 'muted composer-feedback'}
          role={notice ? (notice.error ? 'alert' : 'status') : undefined}
        >
          {notice?.text ?? hint}
        </p>
      )}
    </form>
  )
}
