
function MessageInput({ message, setMessage, handleSendMessage }) {
  return (
    <div className="px-6 pb-6">
      <div className="mx-auto w-full max-w-3xl">
        <div className="flex items-center gap-3 rounded-2xl border border-gray-700 bg-gray-900 p-3 shadow-lg">
          <input
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleSendMessage()
              }
            }}
            placeholder="Ask anything..."
            className="flex-1 bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-gray-500"
          />

          <button
            onClick={handleSendMessage}
            className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-medium transition hover:bg-blue-500"
          >
            Send
          </button>
        </div>

        <p className="mt-3 text-center text-xs text-gray-500">
          AI-generated responses may contain mistakes.
        </p>
      </div>
    </div>
  )
}

export default MessageInput
