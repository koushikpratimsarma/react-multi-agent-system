import { useState, useEffect, useRef } from 'react'
import Auth from './components/Auth'
import { getCurrentUser } from './api/auth'
import { streamChat } from './api/chat'
import {
  getConversations,
  getConversationMessages,
  deleteConversation,
} from './api/conversations'
import WelcomeScreen from './components/chat/WelcomeScreen'
import MessageInput from './components/chat/MessageInput'
import ChatMessage from './components/chat/ChatMessage'
import Sidebar from './components/layout/Sidebar'
import ChatHeader from './components/layout/ChatHeader'
import useAuth from './hooks/useAuth'
import useConversations from './hooks/useConversations'
import useChat from './hooks/useChat'

function App() {
  const [message, setMessage] = useState(() => new URLSearchParams(window.location.search).get('query') ?? '')
  const [chatMode, setChatMode] = useState('chat')
  const messagesEndRef = useRef(null)
  const stickToBottomRef = useRef(true)
  const [openMenuChatId, setOpenMenuChatId] = useState(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  const {
    user,
    setUser,
    authLoading,
    handleLogout,
  } = useAuth()

  const {
  chats,
    setChats,
    conversationsLoading,
    currentChatId,
    setCurrentChatId,
    currentChat,
    messages,
    handleNewChat,
    handleSelectChat,
    handleDeleteChat,
  } = useConversations(user, setMessage)

  const {
    isTyping,
    activeStreams,
    canSteer,
    isSteering,
    steeringError,
    handleSendSteering,
    handleSendMessage,
    handleStopGeneration,
    handleResearchApproval,
    handleResearchSteering,
  } = useChat({
    message,
    setMessage,
    chats,
    setChats,
    conversationsLoading,
    currentChatId,
    handleLogout,
    chatMode,
  })

  useEffect(() => {
    if (stickToBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' })
    }
  }, [messages])


if (authLoading || (user && conversationsLoading)) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0b0f19] text-white">
      Checking authentication...
    </div>
  )
}

if (!user) {
  return <Auth onAuthSuccess={(data) => setUser(data.user)} />
}
  return (
    <div data-theme="dark" className="app-shell flex h-screen overflow-hidden bg-gray-950 text-gray-100">
      {/* Sidebar */}
      <Sidebar
        handleNewChat={handleNewChat}
        chats={chats}
        currentChatId={currentChatId}
        activeStreams={activeStreams}
        handleSelectChat={handleSelectChat}
        openMenuChatId={openMenuChatId}
        setOpenMenuChatId={setOpenMenuChatId}
        handleDeleteChat={handleDeleteChat}
        user={user}
        handleLogout={handleLogout}
        mobileOpen={mobileNavOpen}
        onMobileClose={() => setMobileNavOpen(false)}
      />

      {/* Main Chat Area */}
      <main className="app-main flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <ChatHeader draft={message} title={currentChat?.title} onToggleSidebar={() => setMobileNavOpen((open) => !open)} />

        {/* Welcome & Chat Section */}
        <section className="flex flex-1 flex-col overflow-hidden">
          {/* Messages Area */}
          <div className="chat-scroll flex-1 overflow-y-auto px-6 py-8" onScroll={(event) => { const element = event.currentTarget; stickToBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 120 }}>
            {currentChat?.messagesLoaded === false ? (
              <div className="mx-auto max-w-3xl py-8 text-sm text-gray-400" role="status">
                {currentChat.loadError ? (
                  <span>Could not load this conversation. <button type="button" className="text-blue-400 underline" onClick={() => handleSelectChat(currentChatId)}>Try again</button></span>
                ) : 'Loading conversation…'}
              </div>
            ) : messages.length === 0 ? (
              <WelcomeScreen onSuggest={setMessage} />
            ) : (
              <div className="mx-auto max-w-3xl space-y-6">
                {currentChat?.messages.map((msg) => (
                  <ChatMessage
                    key={msg.id}
                    msg={msg}
                    isStreaming={activeStreams[currentChatId] === msg.id}
                    onResearchApproval={handleResearchApproval}
                    onResearchSteering={handleResearchSteering}
                  />
                ))}

                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* Message Input */}
          <MessageInput
            message={message}
            setMessage={setMessage}
            handleSendMessage={handleSendMessage}
            handleStopGeneration={handleStopGeneration}
            handleSendSteering={handleSendSteering}
            canSteer={canSteer}
            isSteering={isSteering}
            steeringError={steeringError}
            isTyping={isTyping}
            isLoading={currentChat?.messagesLoaded === false}
            chatMode={chatMode}
            setChatMode={setChatMode}
          />
        </section>
      </main>
    </div>
  )
}
export default App
