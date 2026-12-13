
import { Menu } from 'lucide-react'

function ChatHeader({ title, onToggleSidebar }) {
  return (
    <header className="flex h-16 items-center border-b border-gray-800 px-6">
      <button type="button" className="mobile-nav-toggle" onClick={onToggleSidebar} aria-label="Toggle conversation menu">
        <Menu size={18} />
      </button>
      <h2 className="text-sm font-medium text-gray-300">
        {title || 'New Conversation'}
      </h2>
    </header>
  )
}

export default ChatHeader
