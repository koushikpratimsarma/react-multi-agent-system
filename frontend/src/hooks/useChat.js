
import { useState, useRef } from 'react'
import { streamChat } from '../api/chat'

function useChat({
  message,
  setMessage,
  chats,
  setChats,
  currentChatId,
  handleLogout,
}) {
  const [isTyping, setIsTyping] = useState(false)
  const abortControllerRef = useRef(null)

  function handleStopGeneration() {
    abortControllerRef.current?.abort()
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
    const controller = new AbortController()
    abortControllerRef.current = controller

    try {
      const chat = chats.find((item) => item.id === chatId)

      await streamChat({
        message: trimmedMessage,
        threadId: chat?.thread_id ?? null,
        token,
        signal: controller.signal,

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
    if (error.name === 'AbortError') {
        console.log('Generation stopped by user.')
        return
    }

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
      abortControllerRef.current = null
      setIsTyping(false)
    }
  }

  return {
    isTyping,
    handleSendMessage,
    handleStopGeneration,
  }
}

export default useChat
