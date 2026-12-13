import { MessageSquareText, Sparkles } from 'lucide-react'
export function ModeSwitcher({
  active,
  draft = '',
}: {
  active: 'chat' | 'research'
  draft?: string
}) {
  const href = (view: 'chat' | 'research') => {
    const params = new URLSearchParams({ view })
    if (draft.trim()) params.set('query', draft)
    return '?' + params.toString()
  }
  return (
    <nav className="product-mode-switch" aria-label="Conversation mode">
      <a
        href={href('chat')}
        aria-current={active === 'chat' ? 'page' : undefined}
        onClick={(event) => {
          if (active === 'chat') event.preventDefault()
        }}
      >
        <MessageSquareText size={14} />
        <span>Chat</span>
      </a>
      <a
        href={href('research')}
        aria-current={active === 'research' ? 'page' : undefined}
        onClick={(event) => {
          if (active === 'research') event.preventDefault()
        }}
      >
        <Sparkles size={14} />
        <span>Deep research</span>
      </a>
    </nav>
  )
}
