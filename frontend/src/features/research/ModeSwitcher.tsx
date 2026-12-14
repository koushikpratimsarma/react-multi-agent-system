import { MessageSquareText, Sparkles } from 'lucide-react'
export type ConversationMode = 'chat' | 'research'
export function ModeSwitcher({
  active,
  onChange,
}: {
  active: ConversationMode
  onChange: (mode: ConversationMode) => void
}) {
  return (
    <nav className="product-mode-switch" aria-label="Conversation mode">
      <button type="button" aria-pressed={active === 'chat'} onClick={() => onChange('chat')}>
        <MessageSquareText size={14} />
        <span>Chat</span>
      </button>
      <button
        type="button"
        aria-pressed={active === 'research'}
        onClick={() => onChange('research')}
      >
        <Sparkles size={14} />
        <span>Deep research</span>
      </button>
    </nav>
  )
}
