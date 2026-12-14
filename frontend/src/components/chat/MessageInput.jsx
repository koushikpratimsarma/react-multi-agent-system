function MessageInput({
  message, setMessage, handleSendMessage, handleStopGeneration,
  handleSendSteering, isSteering, steeringError, canSteer,
  isTyping, isLoading = false, chatMode, setChatMode,
}) {
  function submit() {
    if (isLoading || !message.trim()) return
    if (isTyping) {
      if (canSteer && !isSteering) handleSendSteering()
    } else {
      handleSendMessage()
    }
  }

  return (
    <div className="composer-wrap px-6 pb-6">
      <div className="mx-auto w-full max-w-3xl">
        <div className="mode-switch mb-3 flex items-center gap-2">
          <button type="button" onClick={() => setChatMode('chat')} disabled={isTyping || isLoading}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${chatMode === 'chat' ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'} disabled:opacity-50`}>Chat</button>
          <button type="button" onClick={() => { window.location.href = '?' + new URLSearchParams({ view: 'research', ...(message.trim() ? { query: message } : {}) }).toString() }} disabled={isTyping || isLoading}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${chatMode === 'deep_research' ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'} disabled:opacity-50`}>Deep Research</button>
        </div>

        {canSteer && <div className="composer-steering-label" role="status"><span className="composer-steering-dot" />Research in progress <span>·</span> Add a task to run alongside it</div>}
        <div className="composer-box flex items-center gap-3 rounded-2xl border border-gray-700 bg-gray-900 p-3 shadow-lg">
          <input type="text" disabled={isLoading} value={message}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); submit() } }}
            placeholder={canSteer ? 'Add a research task or question…' : chatMode === 'deep_research' ? 'Describe what you want to research...' : 'Ask anything...'}
            aria-label={canSteer ? 'Additional research task' : chatMode === 'deep_research' ? 'Research question' : 'Message'}
            maxLength={canSteer ? 2000 : undefined}
            className="composer-field flex-1 bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-gray-500 disabled:opacity-50" />
          {isTyping && <button type="button" onClick={handleStopGeneration} className="stop-button rounded-xl px-5 py-2 text-sm font-medium">Stop</button>}
          {(!isTyping || canSteer) && <button type="button" onClick={submit} disabled={isLoading || !message.trim() || isSteering}
            className="send-button rounded-xl px-5 py-2 text-sm font-medium disabled:cursor-not-allowed">
            {canSteer ? (isSteering ? 'Adding…' : 'Add task') : 'Send'}
          </button>}
        </div>
        {steeringError && <p className="composer-steering-error" role="alert">{steeringError}</p>}
        <p className="mt-3 text-center text-xs text-gray-500">
          {canSteer ? 'Tasks start when a research slot is available. Add them before report writing begins.' : 'AI-generated responses may contain mistakes.'}
        </p>
      </div>
    </div>
  )
}
export default MessageInput
