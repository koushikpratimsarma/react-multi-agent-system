import { ArrowUp, Layers3, MessageSquareText } from 'lucide-react'
import type { FormEvent } from 'react'
import type { ConversationMode } from './ModeSwitcher'
export function Composer({
  mode,
  value,
  onChange,
  onSubmit,
  disabled,
}: {
  mode: ConversationMode
  value: string
  onChange: (value: string) => void
  onSubmit: (event: FormEvent) => void
  disabled: boolean
}) {
  return (
    <form className="query-composer followup-composer" onSubmit={onSubmit}>
      <label className="sr-only" htmlFor="followup-message">
        Message
      </label>
      <textarea
        id="followup-message"
        rows={2}
        value={value}
        maxLength={4000}
        onChange={(event) => onChange(event.target.value)}
        placeholder={
          disabled
            ? 'This response is still running. You can add questions in the research plan.'
            : mode === 'chat'
              ? 'Ask a follow-up or start a new topic…'
              : 'What would you like to research next?'
        }
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            if (!disabled) event.currentTarget.form?.requestSubmit()
          }
        }}
      />
      <div className="composer-footer">
        <span>
          {mode === 'research' ? <Layers3 size={14} /> : <MessageSquareText size={14} />}
          {mode === 'research' ? 'Deep research' : 'Chat'}
          {disabled && ' · current work continues'}
        </span>
        <button className="primary" disabled={disabled || !value.trim()} aria-label="Send">
          <ArrowUp size={16} />
        </button>
      </div>
    </form>
  )
}
