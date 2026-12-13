
import { useState, useEffect } from 'react'
import {
  getConversations,
  getConversationMessages,
  deleteConversation,
} from '../api/conversations'

function mapMessages(threadId, messages) {
  return messages.map((msg, index) => {
    const isReport = msg.agent_name === 'deep_research_report'
    return {
      id: `${threadId}-${index}`,
      role: msg.role,
      content: isReport ? '' : msg.content,
      finalReport: isReport ? msg.content : null,
      researchStatus: isReport ? 'completed' : undefined,
      researchProgress: isReport ? msg.activity || [] : [],
      agent_name: msg.agent_name,
      activity: isReport ? [] : msg.activity || [],
      sources: msg.sources || [],
    }
  })
}

function useConversations(user, setMessage) {
  const [conversationsLoading, setConversationsLoading] = useState(true)
  const [chats, setChats] = useState([
    {
      id: 1,
      title: 'New Conversation',
      messages: [],
      messagesLoaded: true,
    },
  ])

  const [currentChatId, setCurrentChatId] = useState(
    () => chats[0]?.id ?? 1
  )

  // Load conversations from PostgreSQL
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
          messagesLoaded: false,
        }))

        if (loadedChats.length > 0) {
          try {
            const data = await getConversationMessages(loadedChats[0].thread_id)
            loadedChats[0].messages = mapMessages(loadedChats[0].thread_id, data.messages)
            loadedChats[0].messagesLoaded = true
          } catch (error) {
            console.error('Failed to load conversation messages:', error)
            loadedChats[0].loadError = true
          }
          setChats(loadedChats)
          setCurrentChatId(loadedChats[0].id)
        } else {
          const newChat = {
            id: `new-${Date.now()}`,
            title: 'New Conversation',
            messages: [],
            messagesLoaded: true,
          }

          setChats([newChat])
          setCurrentChatId(newChat.id)
        }
      } catch (error) {
        console.error('Failed to load conversations:', error)
      } finally {
        setConversationsLoading(false)
      }
    }

    loadChats()
  }, [user])

  // Current conversation
  const currentChat = chats.find(
    (chat) => chat.id === currentChatId
  )

  const messages = currentChat?.messages ?? []

  // Create a new conversation
  function handleNewChat() {
    const newChat = {
      id: Date.now(),
      title: 'New Conversation',
      messages: [],
      messagesLoaded: true,
    }

    setChats((previousChats) => [
      newChat,
      ...previousChats,
    ])

    setCurrentChatId(newChat.id)
    setMessage('')
  }

  // Select an existing conversation
  async function handleSelectChat(chatId) {
    setCurrentChatId(chatId)
    setMessage('')

    const selectedChat = chats.find(
      (chat) => chat.id === chatId
    )

    if (!selectedChat?.thread_id) return
    // Cached messages may include a live response or an unapproved plan.
    if (selectedChat.messagesLoaded) return

    setChats((previous) => previous.map((chat) => chat.id === chatId ? { ...chat, loadError: false } : chat))
    try {
      const data = await getConversationMessages(
        selectedChat.thread_id
      )

      const loadedMessages = mapMessages(selectedChat.thread_id, data.messages)

      setChats((previousChats) =>
        previousChats.map((chat) =>
          chat.id === chatId && !chat.messagesLoaded
            ? { ...chat, messages: loadedMessages, messagesLoaded: true }
            : chat
        )
      )
    } catch (error) {
      console.error('Failed to load conversation messages:', error)
      setChats((previous) => previous.map((chat) => chat.id === chatId ? { ...chat, loadError: true } : chat))
    }
  }

  // Delete a conversation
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
      if (chatToDelete.thread_id) {
        await deleteConversation(chatToDelete.thread_id)
      }

      const remainingChats = chats.filter(
        (chat) => chat.id !== chatId
      )

      if (remainingChats.length === 0) {
        const newChat = {
          id: Date.now(),
          title: 'New Conversation',
          messages: [],
          messagesLoaded: true,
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

  return {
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
  }
}

export default useConversations
