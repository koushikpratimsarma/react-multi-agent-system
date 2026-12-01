
function MessageInput({
  message,
  setMessage,
  handleSendMessage,
  handleStopGeneration,
  isTyping,
  chatMode,
  setChatMode,
}) {
  return (
    <div className="px-6 pb-6">
      <div className="mx-auto w-full max-w-3xl">

        {/* Mode Selector */}
        <div className="mb-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setChatMode('chat')}
            disabled={isTyping}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              chatMode === 'chat'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
            } disabled:opacity-50`}
          >
            Chat
          </button>

          <button
            type="button"
            onClick={() => setChatMode('deep_research')}
            disabled={isTyping}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              chatMode === 'deep_research'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
            } disabled:opacity-50`}
          >
            Deep Research
          </button>
        </div>

        {/* Message Input */}
        <div className="flex items-center gap-3 rounded-2xl border border-gray-700 bg-gray-900 p-3 shadow-lg">
          <input
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isTyping) {
                handleSendMessage()
              }
            }}
            placeholder={
              chatMode === 'deep_research'
                ? 'Describe what you want to research...'
                : 'Ask anything...'
            }
            disabled={isTyping}
            className="flex-1 bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-gray-500 disabled:opacity-50"
          />

          {isTyping ? (
            <button
              onClick={handleStopGeneration}
              className="rounded-xl bg-red-600 px-5 py-2 text-sm font-medium text-white transition hover:bg-red-500"
            >
              Stop
            </button>
          ) : (
            <button
              onClick={handleSendMessage}
              disabled={!message.trim()}
              className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Send
            </button>
          )}
        </div>

        <p className="mt-3 text-center text-xs text-gray-500">
          AI-generated responses may contain mistakes.
        </p>
      </div>
    </div>
  )
}

export default MessageInput
