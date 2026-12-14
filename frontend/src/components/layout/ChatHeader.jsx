import { Menu } from 'lucide-react'
import { ModeSwitcher } from '../../features/research/ModeSwitcher'
function ChatHeader({ title, onToggleSidebar, draft = '' }) {
  return (
    <header className="chat-header flex h-16 items-center border-b border-gray-800 px-6">
      <div className="chat-header-title">
        <button
          type="button"
          className="mobile-nav-toggle"
          onClick={onToggleSidebar}
          aria-label="Toggle conversation menu"
        >
          <Menu size={18} />
        </button>
        <h2 className="text-sm font-medium text-gray-300">{title || 'New Conversation'}</h2>
      </div>
      <ModeSwitcher active="chat" draft={draft} />
    </header>
  )
}
export default ChatHeader
