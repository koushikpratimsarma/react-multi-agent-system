import { LoaderCircle, Search } from 'lucide-react'


function Sidebar({
  handleNewChat,
  chats,
  currentChatId,
  activeStreams = {},
  handleSelectChat,
  openMenuChatId,
  setOpenMenuChatId,
  handleDeleteChat,
  user,
  handleLogout,
  mobileOpen = false,
  onMobileClose = () => {},
}) {
  return (
    <aside className={`app-sidebar flex w-64 flex-col border-r border-gray-800 bg-gray-900 ${mobileOpen ? 'mobile-open' : ''}`}>
      {/* App Header */}
      <div className="flex items-center gap-3 border-b border-gray-800 p-4">
        <div className="brand-mark flex h-9 w-9 items-center justify-center rounded-lg font-bold">
          <Search size={17} strokeWidth={1.8} />
        </div>

        <h1 className="text-sm font-semibold tracking-tight">
          Research <span className="font-normal text-gray-500">Assistant</span>
        </h1>
      </div>

      {/* New Chat Button */}
      <div className="p-4">
        <button
          onClick={() => { handleNewChat(); onMobileClose() }}
          className="new-chat-button w-full rounded-lg border border-gray-700 px-4 py-3 text-left text-sm transition hover:bg-gray-800"
        >
          + New Chat
        </button>
      </div>

      {/* Conversation History */}
      <div className="flex-1 overflow-y-auto px-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
          Recent Conversations
        </p>

        <div className="space-y-2">
          {chats.map((chat) => (
            <div
              key={chat.id}
              className={`group relative flex items-center gap-1 rounded-lg ${
                chat.id === currentChatId
                  ? 'bg-gray-800'
                  : 'hover:bg-gray-800'
              }`}
            >
              <button
                onClick={() => { handleSelectChat(chat.id); onMobileClose() }}
                className={`min-w-0 flex-1 truncate px-3 py-2 text-left text-sm ${
                  chat.id === currentChatId
                    ? 'text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                {chat.title}
              </button>

              {activeStreams[chat.id] && <span className="shrink-0 text-blue-300" title="Generating response" aria-label="Generating response"><LoaderCircle size={14} className="animate-spin" /></span>}

              {/* Three-dot Menu */}
              <button
                onClick={() =>
                  setOpenMenuChatId(
                    openMenuChatId === chat.id ? null : chat.id
                  )
                }
                className="mr-2 rounded px-2 py-1 text-gray-400 opacity-0 transition hover:bg-gray-700 hover:text-white group-hover:opacity-100 focus:opacity-100"
                title="Conversation options"
              >
                ⋯
              </button>

              {/* Dropdown Menu */}
              {openMenuChatId === chat.id && (
                <div className="absolute right-2 top-full z-20 mt-1 w-36 rounded-lg border border-gray-700 bg-gray-800 p-1 shadow-xl">
                  <button
                    onClick={() => {
                      setOpenMenuChatId(null)
                      handleDeleteChat(chat.id)
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-red-400 transition hover:bg-red-600 hover:text-white"
                  >
                    <span>🗑</span>
                    Delete
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Sidebar Footer - User Account */}
      <div className="relative border-t border-gray-800 p-3">
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg p-2 transition hover:bg-gray-800">
            {/* User Avatar */}
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">
              {user?.username?.charAt(0).toUpperCase() || 'U'}
            </div>

            {/* Username */}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">
                {user?.username || 'User'}
              </p>

              <p className="text-xs text-gray-500">
                Account
              </p>
            </div>

            <span className="text-gray-400 transition group-open:rotate-180">
              ▼
            </span>
          </summary>

          {/* Account Dropdown */}
          <div className="absolute bottom-full left-3 right-3 mb-2 rounded-xl border border-gray-700 bg-gray-800 p-2 shadow-xl">
            <button
              onClick={handleLogout}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-gray-300 transition hover:bg-red-600 hover:text-white"
            >
              <span>↪</span>
              Logout
            </button>
          </div>
        </details>
      </div>
    </aside>
  )
}

export default Sidebar
