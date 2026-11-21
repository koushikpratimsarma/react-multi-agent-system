
function ChatHeader({ title }) {
  return (
    <header className="flex h-16 items-center border-b border-gray-800 px-6">
      <h2 className="text-sm font-medium text-gray-300">
        {title || 'New Conversation'}
      </h2>
    </header>
  )
}

export default ChatHeader
