
import { useState, useEffect, useRef } from 'react'
import Auth from './components/Auth'
import { getCurrentUser } from './api/auth'
import { streamChat } from './api/chat'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import {
  getConversations,
  getConversationMessages,
  deleteConversation,
} from './api/conversations'
import {
  CheckCircle2,
  XCircle,
  LoaderCircle,
  Bot,
  Newspaper,
  Globe,
  BookOpen,
  GraduationCap,
} from 'lucide-react'
import CodeBlock from './components/markdown/CodeBlock'
import CopyResponse from './components/chat/CopyResponse'


function ActivityTimeline({ activity = [], task = '' }) {
  if (!activity.length) return null

  const formatName = (name = '') =>
    name
      .replace(/_agent$/, '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (char) => char.toUpperCase())

  const formatTask = (task) => {
    if (!task) return ''

    if (typeof task !== 'string') {
      return String(task)
    }

    try {
      const parsed = JSON.parse(task)

      if (Array.isArray(parsed) && parsed.length > 0) {
        const lastMessage = parsed[parsed.length - 1]

        if (typeof lastMessage === 'string') {
          return lastMessage
        }

        return lastMessage.content || task
      }

      if (parsed && typeof parsed === 'object') {
        return parsed.content || task
      }
    } catch {
      // Task is already a normal text string.
    }

    return task
  }

  const executions = []
  const activeAgents = new Map()
  let executionId = 0

  const getActiveAgent = (agentName) => {
    const stack = activeAgents.get(agentName)
    return stack?.[stack.length - 1]
  }

  activity.forEach((event) => {
    const agentName = event.agent

    if (event.event_type === 'agent_start') {
      const parent = getActiveAgent(event.parent_agent)

      const execution = {
        id: executionId++,
        agent: agentName,
        task: formatTask(event.task),
        status: 'Running',
        tools: [],
        children: [],
      }

      if (parent) {
        parent.children.push(execution)
      } else {
        executions.push(execution)
      }

      const stack = activeAgents.get(agentName) || []
      stack.push(execution)
      activeAgents.set(agentName, stack)

      return
    }

    const currentExecution = getActiveAgent(agentName)

    if (!currentExecution) return

    if (
      event.event_type === 'tool_start' ||
      event.event_type === 'tool_progress' ||
      event.event_type === 'tool_complete' ||
      event.event_type === 'tool_error'
    ) {
      let toolRun = currentExecution.tools
        .slice()
        .reverse()
        .find(
          (tool) =>
            tool.name === event.tool &&
            tool.status === 'Running'
        )

      if (event.event_type === 'tool_start' || !toolRun) {
        toolRun = {
          id: executionId++,
          name: event.tool || 'Unknown Tool',
          status: 'Running',
          events: [],
        }

        currentExecution.tools.push(toolRun)
      }

      let label = event.message

      if (event.event_type === 'tool_start') {
        label = 'Started'
      } else if (event.event_type === 'tool_complete') {
        label = event.result_count !== undefined
          ? `Completed · ${event.result_count} results`
          : event.message || 'Completed'

        toolRun.status = 'Completed'
      } else if (event.event_type === 'tool_error') {
        label = event.message || 'Failed'
        toolRun.status = 'Failed'
      } else {
        label = event.message || 'Working...'
      }

      toolRun.events.push(label)
      return
    }

    if (event.event_type === 'agent_complete') {
      currentExecution.status = 'Completed'
    }

    if (event.event_type === 'agent_error') {
      currentExecution.status = 'Failed'
    }

    if (
      event.event_type === 'agent_complete' ||
      event.event_type === 'agent_error'
    ) {
      const stack = activeAgents.get(agentName) || []
      stack.pop()

      if (stack.length === 0) {
        activeAgents.delete(agentName)
      }
    }
  })

  const renderExecution = (execution) => (
    <div
      key={execution.id}
      className="rounded-lg border border-gray-700 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-medium text-gray-200">
          {execution.agent === 'supervisor_agent' && (
            <Bot size={16} className="text-gray-400" />
          )}

          {execution.agent === 'news_agent' && (
            <Newspaper size={16} className="text-blue-400" />
          )}

          {execution.agent === 'web_agent' && (
            <Globe size={16} className="text-blue-400" />
          )}

          {execution.agent === 'research_agent' && (
            <BookOpen size={16} className="text-purple-400" />
          )}

          {execution.agent === 'arxiv_agent' && (
            <GraduationCap size={16} className="text-purple-400" />
          )}

          {execution.agent === 'deep_research_agent' && (
            <BookOpen size={16} className="text-purple-400" />
          )}

          {formatName(execution.agent)}
        </span>

        <span
          className={`flex items-center gap-1.5 text-xs ${
            execution.status === 'Completed'
              ? 'text-green-400'
              : execution.status === 'Failed'
                ? 'text-red-400'
                : 'text-yellow-400'
          }`}
        >
          {execution.status === 'Completed' && (
            <CheckCircle2 size={16} />
          )}

          {execution.status === 'Failed' && (
            <XCircle size={16} />
          )}

          {execution.status === 'Running' && (
            <LoaderCircle size={16} className="animate-spin" />
          )}

          {execution.status}
        </span>
      </div>

      {execution.task && (
        <p className="mt-2 text-sm text-gray-400">
          {execution.task}
        </p>
      )}

      {execution.tools.length > 0 && (
        <div className="mt-3 space-y-2 pl-3">
          {execution.tools.map((tool) => (
            <div
              key={tool.id}
              className="rounded-lg border border-gray-700 bg-gray-800/60 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-gray-300">
                  {formatName(tool.name)}
                </span>

                <span
                  className={`flex items-center gap-1.5 text-xs ${
                    tool.status === 'Completed'
                      ? 'text-green-400'
                      : tool.status === 'Failed'
                        ? 'text-red-400'
                        : 'text-yellow-400'
                  }`}
                >
                  {tool.status === 'Completed' && (
                    <CheckCircle2 size={14} />
                  )}

                  {tool.status === 'Failed' && (
                    <XCircle size={14} />
                  )}

                  {tool.status === 'Running' && (
                    <LoaderCircle size={14} className="animate-spin" />
                  )}

                  {tool.status}
                </span>
              </div>

              {tool.events.map((label, index) => (
                <div
                  key={index}
                  className="ml-2 mt-2 flex items-center gap-2"
                >
                  {tool.status === 'Completed' ? (
                    <CheckCircle2 size={13} className="text-green-400 shrink-0" />
                  ) : tool.status === 'Failed' && index === tool.events.length - 1 ? (
                    <XCircle size={13} className="text-red-400 shrink-0" />
                  ) : tool.status === 'Running' && index === tool.events.length - 1 ? (
                    <LoaderCircle size={13} className="text-yellow-400 shrink-0 animate-spin" />
                  ) : (
                    <CheckCircle2 size={13} className="text-green-400 shrink-0" />
                  )}

                  <span className="text-xs text-gray-400">
                    {label}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {execution.children.length > 0 && (
        <div className="ml-2 mt-3 space-y-3 border-l-2 border-gray-700 pl-4">
          {execution.children.map(renderExecution)}
        </div>
      )}
    </div>
  )

  return (
    <div className="mb-3 rounded-lg border border-gray-700 p-3">
      <p className="mb-3 text-sm font-semibold text-gray-300">
        Agent Execution Trace
      </p>

      <div className="mb-3 flex items-center gap-2 font-medium text-gray-200">
        <Bot size={18} className="text-gray-400" />
        Supervisor Agent
      </div>

      {task && (
        <p className="mb-3 ml-6 text-sm text-gray-400">
          Task: {task}
        </p>
      )}

      <div className="space-y-2 pl-3">
        {executions.map(renderExecution)}
      </div>
    </div>
  )
}

function App() {
  const [message, setMessage] = useState('')
  const messagesEndRef = useRef(null)
  const [isTyping, setIsTyping] = useState(false)
  const [chats, setChats] = useState([
  {
    id: 1,
    title: 'New Conversation',
    messages: [],
  },
])

  const [currentChatId, setCurrentChatId] = useState(
    () => chats[0]?.id ?? 1
  )

  const currentChat = chats.find(
    (chat) => chat.id === currentChatId
  )

  const messages = currentChat?.messages ?? []

  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [openMenuChatId, setOpenMenuChatId] = useState(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: 'smooth',
    })
  }, [messages])


useEffect(() => {
  if (!user) return

  async function loadChats() {
    try {
      const conversations = await getConversations()

      const loadedChats = conversations.map((chat) => ({
        id: chat.thread_id,
        thread_id: chat.thread_id,
        title: chat.title,
        messages: [],
      }))

      if (loadedChats.length > 0) {
        setChats(loadedChats)
        setCurrentChatId(loadedChats[0].id)
      } else {
        const newChat = {
          id: `new-${Date.now()}`,
          title: 'New Conversation',
          messages: [],
        }

        setChats([newChat])
        setCurrentChatId(newChat.id)
      }
    } catch (error) {
      console.error('Failed to load conversations:', error)
    }
  }

  loadChats()
}, [user])


  useEffect(() => {
    async function checkAuth() {
      const token = localStorage.getItem('access_token')

      if (!token) {
        setAuthLoading(false)
        return
      }

      try {
        const currentUser = await getCurrentUser(token)
        setUser(currentUser)
      } catch (error) {
        localStorage.removeItem('access_token')
        setUser(null)
      } finally {
        setAuthLoading(false)
      }
    }

    checkAuth()
  }, [])
  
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

function handleNewChat() {
  const newChat = {
    id: Date.now(),
    title: 'New Conversation',
    messages: [],
  }

  setChats((previousChats) => [
    newChat,
    ...previousChats,
  ])

  setCurrentChatId(newChat.id)
  setMessage('')
}


async function handleSelectChat(chatId) {
  setCurrentChatId(chatId)
  setMessage('')

  const selectedChat = chats.find(
    (chat) => chat.id === chatId
  )

  if (!selectedChat?.thread_id) return

  try {
    const data = await getConversationMessages(
      selectedChat.thread_id
    )

    const loadedMessages = data.messages.map((msg, index) => ({
      id: `${selectedChat.thread_id}-${index}`,
      role: msg.role,
      content: msg.content,
      agent_name: msg.agent_name,
      activity: msg.activity || [],
      sources: msg.sources || [],
    }))

    setChats((previousChats) =>
      previousChats.map((chat) =>
        chat.id === chatId
          ? { ...chat, messages: loadedMessages }
          : chat
      )
    )
  } catch (error) {
    console.error('Failed to load conversation messages:', error)
  }
}


async function handleDeleteChat(chatId) {
  const chatToDelete = chats.find(
    (chat) => chat.id === chatId
  )

  if (!chatToDelete) return
  const confirmed = window.confirm(
    `Are you sure you want to delete "${chatToDelete.title}"?`
  )

  if (!confirmed) return

  try {
    // Delete from PostgreSQL if this chat has a backend thread ID
    if (chatToDelete.thread_id) {
      await deleteConversation(chatToDelete.thread_id)
    }

    // Update React state only after successful deletion
    const remainingChats = chats.filter(
      (chat) => chat.id !== chatId
    )

    if (remainingChats.length === 0) {
      const newChat = {
        id: Date.now(),
        title: 'New Conversation',
        messages: [],
      }

      setChats([newChat])
      setCurrentChatId(newChat.id)
    } else {
      setChats(remainingChats)

      if (currentChatId === chatId) {
        setCurrentChatId(remainingChats[0].id)
      }
    }

    setMessage('')
  } catch (error) {
    console.error('Failed to delete conversation:', error)
    alert('Failed to delete conversation. Please try again.')
  }
}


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


function handleLogout() {
  localStorage.removeItem('access_token')
  setUser(null)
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
                  onClick={() => handleSelectChat(chat.id)}
                  className={`min-w-0 flex-1 truncate px-3 py-2 text-left text-sm ${
                    chat.id === currentChatId
                      ? 'text-white'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {chat.title}
                </button>

                {/* Three-dot menu button */}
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

                {/* Dropdown menu */}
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

      {/* Main Chat Area */}
      <main className="flex flex-1 flex-col">

        {/* Top Header */}
        <header className="flex h-16 items-center border-b border-gray-800 px-6">
          <h2 className="text-sm font-medium text-gray-300">
            {currentChat?.title || 'New Conversation'}
          </h2>
        </header>

        {/* Welcome Section */}
        
        <section className="flex flex-1 flex-col overflow-hidden">

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto px-6 py-8">

            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <h2 className="mb-3 text-3xl font-semibold">
                  What would you like to research?
                </h2>

                <p className="text-gray-400">
                  Ask questions and let AI agents research the web,
                  news, and academic papers.
                </p>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-6">
                
                {currentChat?.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex gap-3 ${
                      msg.role === 'user'
                        ? 'justify-end'
                        : 'justify-start'
                    }`}
                  >
                    {msg.role === 'assistant' && (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold">
                        AI
                      </div>
                    )}

                    <div className="max-w-[80%]">

                      <div
                        className={`rounded-2xl px-5 py-3 text-sm leading-6 ${
                          msg.role === 'user'
                            ? 'bg-blue-600 text-white'
                            : 'bg-gray-800 text-gray-200'
                        }`}
                      >
                        {msg.role === 'assistant' && msg.activity?.length > 0 && (
                          <ActivityTimeline
                            activity={msg.activity}
                            task={msg.userQuery}
                          />
                        )}
                        
                        {msg.role === 'assistant' && msg.sources?.length > 0 && (
                          <details className="group mb-3 rounded-lg border border-gray-700">
                            <summary className="flex cursor-pointer list-none items-center justify-between p-3 text-sm font-semibold text-gray-300">
                              <span>
                                Retrieved Sources ({msg.sources.length})
                              </span>

                              <span className="text-gray-400 transition-transform duration-200 group-open:rotate-180">
                                ▼
                              </span>
                            </summary>

                            <div className="max-h-64 space-y-2 overflow-y-auto border-t border-gray-700 p-3">
                              {msg.sources.map((item, index) => {
                                const source = item.source || {}

                                const sourceTypeLabels = {
                                  web: 'Web',
                                  paper: 'Research Paper',
                                  pdf: 'PDF',
                                  news: 'News',
                                }

                                let domain = ''

                                try {
                                  domain = new URL(source.url).hostname.replace(/^www\./, '')
                                } catch {
                                  domain = source.url || ''
                                }

                                return (
                                  <a
                                    key={`${source.url}-${index}`}
                                    href={source.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block rounded-md bg-gray-800 p-3 hover:bg-gray-700"
                                  >
                                    <div className="flex items-start justify-between gap-3">
                                      <p className="text-sm font-medium text-blue-400">
                                        {source.title || 'Untitled Source'}
                                      </p>

                                      <span className="shrink-0 rounded-full bg-gray-700 px-2 py-1 text-xs text-gray-300">
                                        {sourceTypeLabels[source.source_type] || 'Source'}
                                      </span>
                                    </div>

                                    <p className="mt-2 text-xs text-gray-400">
                                      {domain}
                                    </p>
                                  </a>
                                )
                              })}
                            </div>
                          </details>
                        )}

                        {msg.content ? (
                          msg.role === 'assistant' ? (
                            <div className="markdown-content">
                              <ReactMarkdown
                                remarkPlugins={[remarkGfm]}
                                rehypePlugins={[rehypeHighlight]}
                                components={{
                                  pre({ children }) {
                                    return <CodeBlock>{children}</CodeBlock>
                                  },

                                  h1({ children }) {
                                    return (
                                      <h1 className="text-xl font-bold mt-6 mb-3 text-gray-100">
                                        {children}
                                      </h1>
                                    )
                                  },

                                  h2({ children }) {
                                    return (
                                      <h2 className="text-lg font-semibold mt-5 mb-2 text-gray-100">
                                        {children}
                                      </h2>
                                    )
                                  },

                                  h3({ children }) {
                                    return (
                                      <h3 className="text-base font-semibold mt-4 mb-2 text-gray-100">
                                        {children}
                                      </h3>
                                    )
                                  },

                                  p({ children }) {
                                    return (
                                      <p className="mb-3 leading-7 text-gray-200">
                                        {children}
                                      </p>
                                    )
                                  },

                                  ul({ children }) {
                                    return (
                                      <ul className="list-disc pl-6 mb-4 space-y-2 text-gray-200">
                                        {children}
                                      </ul>
                                    )
                                  },

                                  ol({ children }) {
                                    return (
                                      <ol className="list-decimal pl-6 mb-4 space-y-2 text-gray-200">
                                        {children}
                                      </ol>
                                    )
                                  },

                                  li({ children }) {
                                    return (
                                      <li className="pl-1 leading-7">
                                        {children}
                                      </li>
                                    )
                                  },

                                  a({ href, children }) {
                                    return (
                                      <a
                                        href={href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-blue-400 hover:text-blue-300 underline underline-offset-2"
                                      >
                                        {children}
                                      </a>
                                    )
                                  },

                                  strong({ children }) {
                                    return (
                                      <strong className="font-semibold text-white">
                                        {children}
                                      </strong>
                                    )
                                  },

                                  hr() {
                                    return <hr className="my-5 border-gray-700" />
                                  },
                                }}
                              >
                                {msg.content}
                              </ReactMarkdown>
                            </div>
                          ) : (
                            msg.content
                          )
                        ) : (
                          <span className="text-gray-400 animate-pulse">
                            Thinking...
                          </span>
                        )}
                      </div>
                      {msg.role === 'assistant' && msg.content && (
                        <CopyResponse content={msg.content} />
                      )}
                    </div>

                    {msg.role === 'user' && (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-700 text-xs font-bold">
                        U
                      </div>
                    )}
                  </div>
                ))}


                <div ref={messagesEndRef} />

              </div>
            )}

          </div>

          {/* Message Input */}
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

        </section>


      </main>
    </div>
  )
}

export default App
