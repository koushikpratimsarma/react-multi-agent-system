import { ArrowUp, Layers3, MessageSquareText } from 'lucide-react'
import type { FormEvent, RefObject } from 'react'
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
}: {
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
  return (
    <form className="query-composer followup-composer" onSubmit={onSubmit}>
      <label className="sr-only" htmlFor={inputId}>
        {initial && mode === 'research' ? 'Research question' : 'Message'}
      </label>
      <textarea
        id={inputId}
        ref={inputRef}
        required={initial}
        rows={2}
        value={value}
        maxLength={steering ? 2000 : 4000}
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
        aria-describedby={feedback || hint ? 'composer-feedback' : undefined}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            if (!disabled && !sending) event.currentTarget.form?.requestSubmit()
          }
        }}
      />
      <div className="composer-footer">
        <span>
          {mode === 'research' ? <Layers3 size={14} /> : <MessageSquareText size={14} />}
          {mode === 'research' ? 'Deep research' : 'Chat'}
        </span>
        <button
          className="primary"
          disabled={disabled || sending || !value.trim()}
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
      {(feedback || hint) && (
        <p
          id="composer-feedback"
          className={feedback?.error ? 'error-text composer-feedback' : 'muted composer-feedback'}
          role={feedback ? (feedback.error ? 'alert' : 'status') : undefined}
        >
          {feedback?.text ?? hint}
        </p>
      )}
    </form>
  )
}
