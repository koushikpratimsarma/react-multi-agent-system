import { useState, useEffect, useRef } from 'react'
import Auth from './components/Auth'
import { getCurrentUser } from './api/auth'
import { streamChat } from './api/chat'
import {
  getConversations,
  getConversationMessages,
  deleteConversation,
} from './api/conversations'
import CodeBlock from './components/markdown/CodeBlock'
import CopyResponse from './components/chat/CopyResponse'
import ActivityTimeline from './components/agents/ActivityTimeline'
import SourcesPanel from './components/agents/SourcesPanel'
import MarkdownRenderer from './components/markdown/MarkdownRenderer'
import WelcomeScreen from './components/chat/WelcomeScreen'
import MessageInput from './components/chat/MessageInput'
import ChatMessage from './components/chat/ChatMessage'
import Sidebar from './components/layout/Sidebar'
import ChatHeader from './components/layout/ChatHeader'
import useAuth from './hooks/useAuth'
import useConversations from './hooks/useConversations'
import useChat from './hooks/useChat'

function App() {
  const [message, setMessage] = useState('')
  const messagesEndRef = useRef(null)
  const [openMenuChatId, setOpenMenuChatId] = useState(null)

  const {
    user,
    setUser,
    authLoading,
    handleLogout,
  } = useAuth()

  const {
  chats,
    setChats,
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
    handleSendMessage,
    handleStopGeneration,
  } = useChat({
    message,
    setMessage,
    chats,
    setChats,
    currentChatId,
    handleLogout,
  })

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: 'smooth',
    })
  }, [messages])



  useEffect(() => {
    if (!user?.username) return

    const storageKey = `research_chats_${user.username}`

    try {
      const savedChats = localStorage.getItem(storageKey)

      setChats(
        savedChats
          ? JSON.parse(savedChats)
          : [
              {
                id: Date.now(),
                title: 'New Conversation',
                messages: [],
              },
            ]
      )
    } catch (error) {
      console.error('Failed to load user chats:', error)
    }
  }, [user])

if (authLoading) {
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
    <div className="flex h-screen overflow-hidden bg-gray-950 text-gray-100">
      {/* Sidebar */}
      <Sidebar
        handleNewChat={handleNewChat}
        chats={chats}
        currentChatId={currentChatId}
        handleSelectChat={handleSelectChat}
        openMenuChatId={openMenuChatId}
        setOpenMenuChatId={setOpenMenuChatId}
        handleDeleteChat={handleDeleteChat}
        user={user}
        handleLogout={handleLogout}
      />

      {/* Main Chat Area */}
      <main className="flex flex-1 flex-col">
        {/* Top Header */}
        <ChatHeader title={currentChat?.title} />

        {/* Welcome & Chat Section */}
        <section className="flex flex-1 flex-col overflow-hidden">
          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto px-6 py-8">
            {messages.length === 0 ? (
              <WelcomeScreen />
            ) : (
              <div className="mx-auto max-w-3xl space-y-6">
                {currentChat?.messages.map((msg) => (
                  <ChatMessage key={msg.id} msg={msg} />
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
            isTyping={isTyping}
          />
        </section>
      </main>
    </div>
  )
}
export default App
