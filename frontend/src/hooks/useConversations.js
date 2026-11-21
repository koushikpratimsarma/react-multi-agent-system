
import { useState, useEffect } from 'react'
import {
  getConversations,
  getConversationMessages,
  deleteConversation,
} from '../api/conversations'

function useConversations(user, setMessage) {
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
