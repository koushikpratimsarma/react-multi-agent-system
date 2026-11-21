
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

function App() {
  const [message, setMessage] = useState('')
  const messagesEndRef = useRef(null)
  const [isTyping, setIsTyping] = useState(false)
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


async function handleSendMessage() {
  const trimmedMessage = message.trim()

  if (!trimmedMessage || isTyping) return

  const token = localStorage.getItem('access_token')

  if (!token) {
    handleLogout()
    return
  }

  const chatId = currentChatId

  const newMessage = {
    id: Date.now(),
    role: 'user',
    content: trimmedMessage,
  }

  const assistantMessageId = Date.now() + 1
  const assistantMessage = {
    id: assistantMessageId,
    role: 'assistant',
    content: '',
    activity: [],
    sources: [],
    userQuery: trimmedMessage,
  }

  setChats((previousChats) =>
    previousChats.map((chat) =>
      chat.id === chatId
        ? {
            ...chat,
            title:
              chat.messages.length === 0
                ? trimmedMessage.slice(0, 30)
                : chat.title,
            messages: [
              ...chat.messages,
              newMessage,
              assistantMessage,
            ],
          }
        : chat
    )
  )

  setMessage('')
  setIsTyping(true)

  try {
    const chat = chats.find((item) => item.id === chatId)

    await streamChat({
      message: trimmedMessage,
      threadId: chat?.thread_id ?? null,
      token,

      onEvent: (event) => {
        // 1. Receive conversation thread ID
        if (event.type === 'thread_id') {
          setChats((previousChats) =>
            previousChats.map((item) =>
              item.id === chatId
                ? { ...item, thread_id: event.data }
                : item
            )
          )
        }

        // 2. Receive assistant response tokens
        if (event.type === 'token') {
          const tokenText =
            typeof event.data === 'string'
              ? event.data
              : event.data?.content ?? ''

          setChats((previousChats) =>
            previousChats.map((item) =>
              item.id === chatId
                ? {
                    ...item,
                    messages: item.messages.map((msg) =>
                      msg.id === assistantMessageId
                        ? {
                            ...msg,
                            content: msg.content + tokenText,
                          }
                        : msg
                    ),
                  }
                : item
            )
          )
        }

        // 3. Receive agent and tool activity events
        if (event.type === 'progress') {
          const activity = event.data
          console.log('ACTIVITY EVENT:', activity)

          if (
            activity &&
            typeof activity === 'object' &&
            activity.event_type
          ) {
            setChats((previousChats) =>
              previousChats.map((item) =>
                item.id === chatId
                  ? {
                      ...item,
                      messages: item.messages.map((msg) =>
                        msg.id === assistantMessageId
                          ? {
                              ...msg,
                              activity: [
                                ...(msg.activity || []),
                                activity,
                              ],
                            }
                          : msg
                      ),
                    }
                  : item
              )
            )
          }
        }
        // 4. Receive retrieved sources
        if (event.type === 'sources') {
          const sourceEvent = event.data
          const newSource = sourceEvent?.source

          if (newSource?.url) {
            setChats((previousChats) =>
              previousChats.map((item) =>
                item.id === chatId
                  ? {
                      ...item,
                      messages: item.messages.map((msg) => {
                        if (msg.id !== assistantMessageId) {
                          return msg
                        }

                        const existingSources = msg.sources || []

                        const alreadyExists = existingSources.some(
                          (source) =>
                            source.source?.url === newSource.url
                        )

                        if (alreadyExists) {
                          return msg
                        }

                        return {
                          ...msg,
                          sources: [
                            ...existingSources,
                            sourceEvent,
                          ],
                        }
                      }),
                    }
                  : item
              )
            )
          }
        }
      },

    })
  } catch (error) {
    console.error('Chat request failed:', error)

    setChats((previousChats) =>
      previousChats.map((item) =>
        item.id === chatId
          ? {
              ...item,
              messages: item.messages.map((msg) =>
                msg.id === assistantMessageId
                  ? {
                      ...msg,
                      content:
                        'Sorry, something went wrong. Please try again.',
                    }
                  : msg
              ),
            }
          : item
      )
    )
  } finally {
    setIsTyping(false)
  }
}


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
          />
        </section>
      </main>
    </div>
  )
}
export default App
