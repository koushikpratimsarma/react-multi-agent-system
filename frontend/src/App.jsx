import { useState } from 'react'
function App() {
  const [message, setMessage] = useState('')
  const [currentChatId, setCurrentChatId] = useState(1)

  function handleNewChat() {
    setMessage('')
    setCurrentChatId((previousId) => previousId + 1)
  }
  return (
    <div className="flex h-screen overflow-hidden bg-gray-950 text-gray-100">

      {/* Sidebar */}
      <aside className="flex w-64 flex-col border-r border-gray-800 bg-gray-900">

        {/* App Header */}
        <div className="flex items-center gap-3 border-b border-gray-800 p-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 font-bold">
            AI
          </div>
          <h1 className="text-lg font-semibold">
            Research Assistant
          </h1>
        </div>

        {/* New Chat Button */}
        <div className="p-4">
          <button 
            onClick={handleNewChat}
          className="w-full rounded-lg border border-gray-700 px-4 py-3 text-left text-sm transition hover:bg-gray-800"
          >
            + New Chat
          </button>
        </div>

        {/* Conversation History */}
        <div className="flex-1 overflow-y-auto px-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
            Recent Conversations
          </p>

          <p className="rounded-lg px-3 py-2 text-sm text-gray-400">
            No conversations yet
          </p>
        </div>

        {/* Sidebar Footer */}
        <div className="border-t border-gray-800 p-4">
          <p className="text-sm text-gray-400">
            AI Research System
          </p>
        </div>

      </aside>

      {/* Main Chat Area */}
      <main className="flex flex-1 flex-col">

        {/* Top Header */}
        <header className="flex h-16 items-center border-b border-gray-800 px-6">
          <h2 className="text-sm font-medium text-gray-300">
            New Conversation #{currentChatId}
          </h2>
        </header>

        {/* Welcome Section */}
        <section className="flex flex-1 flex-col items-center justify-center px-6">

          <div className="mb-8 text-center">
            <h2 className="mb-3 text-3xl font-semibold">
              What would you like to research?
            </h2>

            <p className="text-gray-400">
              Ask questions and let AI agents research the web,
              news, and academic papers.
            </p>
          </div>

          {/* Chat Input - Visual Only */}
          <div className="w-full max-w-2xl">
            <div className="flex items-center gap-3 rounded-2xl border border-gray-700 bg-gray-900 p-3 shadow-lg">

              <input
                type="text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Ask anything..."
                className="flex-1 bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-gray-500"
              />

              <button className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-medium transition hover:bg-blue-500">
                Send
              </button>

            </div>

            <p className="mt-3 text-center text-xs text-gray-500">
              AI-generated responses may contain mistakes.
            </p>
          </div>

        </section>

      </main>
    </div>
  )
}

export default App
