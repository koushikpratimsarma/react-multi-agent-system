
import { useState, useRef } from 'react'
import {
  streamChat,
  approveDeepResearch,
} from '../api/chat'

function useChat({
  message,
  setMessage,
  chats,
  setChats,
  currentChatId,
  handleLogout,
  chatMode,
}) {
  const [isTyping, setIsTyping] = useState(false)
  const abortControllerRef = useRef(null)

  function handleStopGeneration() {
    abortControllerRef.current?.abort()
  }

  
  async function handleResearchApproval(msg, approved) {
    if (msg.researchStatus !== 'awaiting_approval') return

    const chat = chats.find(
      (item) => item.id === currentChatId
    )

    if (!chat?.thread_id) {
      console.error('Conversation thread ID is missing.')
      return
    }

    const token = localStorage.getItem('access_token')

    if (!token) {
      handleLogout()
      return
    }

    const updateMessage = (updates) => {
      setChats((previousChats) =>
        previousChats.map((item) =>
          item.id === currentChatId
            ? {
                ...item,
                messages: item.messages.map((message) =>
                  message.id === msg.id
                    ? { ...message, ...updates }
                    : message
                ),
              }
            : item
        )
      )
    }

    updateMessage({
      researchStatus: 'processing',
      researchDecision: approved ? 'approved' : 'rejected',
    })

    try {
      await approveDeepResearch({
        threadId: chat.thread_id,
        approved,
        plan: approved ? msg.researchPlan : null,
        token,

        onEvent: (event) => {
          console.log("DEEP RESEARCH EVENT:", event);

          if (event.type === "deep_research_started") {
            updateMessage({
              researchStatus: approved ? "researching" : "rejecting",
              researchProgress: [],
            });
          }

          else if (event.type === "deep_research_progress") {
            const progress = event.data;

            setChats((previousChats) =>
              previousChats.map((item) =>
                item.id === currentChatId
                  ? {
                      ...item,
                      messages: item.messages.map((message) =>
                        message.id === msg.id
                          ? {
                              ...message,
                              researchProgress: [
                                ...(message.researchProgress || []),
                                {
                                  ...progress,
                                  timestamp: new Date().toISOString(),
                                },
                              ],
                            }
                          : message
                      ),
                    }
                  : item
              )
            );
          }

          else if (event.type === "deep_research_complete") {
            updateMessage({
              researchStatus: event.data.status,
              finalReport: event.data.final_report,
              researchFindings: event.data.research_findings || [],
            });
          }

          else if (event.type === "error") {
            updateMessage({
              researchStatus: "error",
              researchError: event.data.message,
            });
          }
        },
      })
    } catch (error) {
      console.error('Deep Research approval failed:', error)

      updateMessage({
        researchStatus: 'error',
        researchError: error.message,
      })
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
    const controller = new AbortController()
    abortControllerRef.current = controller

    try {
      const chat = chats.find((item) => item.id === chatId)

      await streamChat({
        message: trimmedMessage,
        threadId: chat?.thread_id ?? null,
        mode: chatMode,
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
          // Receive Deep Research plan
          if (event.type === 'deep_research_plan') {
            const researchData = event.data

            setChats((previousChats) =>
              previousChats.map((item) =>
                item.id === chatId
                  ? {
                      ...item,
                      messages: item.messages.map((msg) =>
                        msg.id === assistantMessageId
                          ? {
                              ...msg,
                              researchPlan: researchData.plan,
                              workflowThreadId:
                                researchData.workflow_thread_id,
                              researchStatus: 'awaiting_approval',
                            }
                          : msg
                      ),
                    }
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
    handleResearchApproval,
  }
}

export default useChat
