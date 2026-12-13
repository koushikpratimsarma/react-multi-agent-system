
import { useState, useRef, useEffect } from 'react'
import {
  streamChat,
  approveDeepResearch,
  steerDeepResearch,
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
  const [activeStreams, setActiveStreams] = useState({})
  const [steeringStates, setSteeringStates] = useState({})
  const steeringInFlight = useRef(new Set())
  const selectedChatRef = useRef(currentChatId)
  useEffect(() => { selectedChatRef.current = currentChatId }, [currentChatId])
  const controllersRef = useRef(new Map())
  const messageSequenceRef = useRef(0)
  const isTyping = Boolean(activeStreams[currentChatId])
  const activeMessage = chats.find((chat) => chat.id === currentChatId)?.messages.find((item) => item.id === activeStreams[currentChatId])
  const canSteer = Boolean(activeMessage?.researchStatus === 'researching' && activeMessage.researchRunId && !activeMessage.researchProgress?.some((event) => event.event === 'synthesis_started'))
  const isSteering = Boolean(steeringStates[currentChatId]?.pending)
  const steeringError = steeringStates[currentChatId]?.error || ''

  function beginStream(chatId, messageId) {
    if (controllersRef.current.has(chatId)) return null
    const controller = new AbortController()
    controllersRef.current.set(chatId, controller)
    setActiveStreams((previous) => ({ ...previous, [chatId]: messageId }))
    return controller
  }

  function endStream(chatId, controller) {
    if (controllersRef.current.get(chatId) !== controller) return
    controllersRef.current.delete(chatId)
    setActiveStreams((previous) => {
      const next = { ...previous }
      delete next[chatId]
      return next
    })
  }

  function handleStopGeneration() {
    controllersRef.current.get(currentChatId)?.abort()
  }

  
  async function handleResearchApproval(msg, approved, updatedPlan = msg.researchPlan) {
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

    const controller = beginStream(currentChatId, msg.id)
    if (!controller) return

    const pendingQuestionTokens = new Map()
    let questionTokenTimer = null
    function flushQuestionTokens() {
      if (questionTokenTimer) clearTimeout(questionTokenTimer)
      questionTokenTimer = null
      if (!pendingQuestionTokens.size) return
      const chunks = [...pendingQuestionTokens.values()]
      pendingQuestionTokens.clear()
      setChats((previous) => previous.map((item) => item.id !== currentChatId ? item : {
        ...item,
        messages: item.messages.map((message) => {
          if (message.id !== msg.id) return message
          const streams = { ...(message.questionStreams || {}) }
          for (const chunk of chunks) {
            const prior = streams[chunk.question_id]
            const sameStream = prior?.streamId === chunk.stream_id && prior?.attempt === chunk.attempt
            streams[chunk.question_id] = { streamId: chunk.stream_id, attempt: chunk.attempt, text: ((sameStream ? prior.text : '') + chunk.content).slice(-4000) }
          }
          return { ...message, questionStreams: streams }
        }),
      }))
    }

    updateMessage({
      researchStatus: 'processing',
      researchDecision: approved ? 'approved' : 'rejected',
      researchPlan: approved ? updatedPlan : msg.researchPlan,
    })

    try {
      await approveDeepResearch({
        threadId: chat.thread_id,
        approved,
        plan: approved ? updatedPlan : null,
        token,
        signal: controller.signal,

        onEvent: (event) => {


          if (event.type === "deep_research_started") {
            updateMessage({
              researchStatus: approved ? "researching" : "rejecting",
              researchRunId: event.data.run_id,
              researchProgress: [],
            });
          }

          else if (event.type === "deep_research_progress") {
            const progress = event.data;

            if (progress.event === 'research_question_token' && progress.question_id && typeof progress.content === 'string') {
              const previous = pendingQuestionTokens.get(progress.question_id)
              const sameStream = previous?.stream_id === progress.stream_id && previous?.attempt === progress.attempt
              pendingQuestionTokens.set(progress.question_id, { ...progress, content: (sameStream ? previous.content : '') + progress.content })
              if (!questionTokenTimer) questionTokenTimer = setTimeout(flushQuestionTokens, 80)
              return
            }
            if (['research_question_started', 'research_question_retrying', 'research_question_completed', 'research_question_failed', 'synthesis_started'].includes(progress.event)) flushQuestionTokens()

            if (progress.event === 'agent_progress' && progress.data?.event_type === 'source' && progress.data.source?.url) {
              setChats((previous) => previous.map((item) => item.id !== currentChatId ? item : {
                ...item,
                messages: item.messages.map((message) => {
                  if (message.id !== msg.id) return message
                  const sources = message.sources || []
                  return sources.some((source) => source.source?.url === progress.data.source.url)
                    ? message : { ...message, sources: [...sources, progress.data] }
                }),
              }))
            }

            if (progress.event === 'report_token') {
              setChats((previousChats) =>
                previousChats.map((item) => item.id === currentChatId
                  ? { ...item, messages: item.messages.map((message) =>
                      message.id === msg.id
                        ? { ...message, finalReport: (message.finalReport || '') + progress.content }
                        : message) }
                  : item)
              )
              return
            }

            setChats((previousChats) =>
              previousChats.map((item) =>
                item.id === currentChatId
                  ? {
                      ...item,
                      messages: item.messages.map((message) =>
                        message.id === msg.id
                          ? {
                              ...message,
                              questionStreams: progress.event === 'research_question_retrying'
                                ? Object.fromEntries(Object.entries(message.questionStreams || {}).filter(([id]) => id !== progress.question_id))
                                : message.questionStreams,
                              researchPlan: progress.event === 'research_question_queued' && progress.current_question && progress.question && message.researchPlan
                                ? { ...message.researchPlan, research_questions: Object.assign([...message.researchPlan.research_questions], { [progress.current_question - 1]: progress.question }) }
                                : message.researchPlan,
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
      if (error.name === 'AbortError') {
        updateMessage({ researchStatus: 'stopped' })
      } else {
        console.error('Deep Research approval failed:', error)
        updateMessage({ researchStatus: 'error', researchError: error.message })
      }
    } finally {
      flushQuestionTokens()
      endStream(currentChatId, controller)
    }
  }


  async function handleResearchSteering(msg, question) {
    const chat = chats.find((item) => item.id === currentChatId)
    if (!chat?.thread_id || !msg.researchRunId) throw new Error('Research is not ready to accept questions.')
    const result = await steerDeepResearch({ threadId: chat.thread_id, runId: msg.researchRunId, question })
    setChats((previous) => previous.map((item) => item.id !== currentChatId ? item : {
      ...item,
      messages: item.messages.map((message) => {
        if (message.id !== msg.id || !message.researchPlan) return message
        const researchQuestions = [...message.researchPlan.research_questions]
        researchQuestions[result.current_question - 1] = result.question
        const alreadyStarted = (message.researchProgress || []).some((event) => event.question_id === result.question_id && event.event?.startsWith('research_question_'))
        return {
          ...message,
          researchPlan: { ...message.researchPlan, research_questions: researchQuestions },
          researchProgress: alreadyStarted ? message.researchProgress : [...(message.researchProgress || []), { ...result, event: 'research_question_queued', status: 'queued', timestamp: new Date().toISOString() }],
        }
      }),
    }))
    return result
  }

  async function handleSendSteering() {
    const text = message.trim()
    const chatId = currentChatId
    if (!text || !canSteer || steeringInFlight.current.has(chatId)) return
    steeringInFlight.current.add(chatId)
    setSteeringStates((previous) => ({ ...previous, [chatId]: { pending: true, error: '' } }))
    try {
      await handleResearchSteering(activeMessage, text)
      if (selectedChatRef.current === chatId) setMessage((current) => current.trim() === text ? '' : current)
      setSteeringStates((previous) => ({ ...previous, [chatId]: { pending: false, error: '' } }))
    } catch (error) {
      setSteeringStates((previous) => ({ ...previous, [chatId]: { pending: false, error: error.message || 'Could not add this task. Please try again.' } }))
    } finally {
      steeringInFlight.current.delete(chatId)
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
    const messageKey = `${Date.now()}-${++messageSequenceRef.current}`
    const assistantMessageId = `${messageKey}-assistant`
    const controller = beginStream(chatId, assistantMessageId)
    if (!controller) return

    const newMessage = {
      id: `${messageKey}-user`,
      role: 'user',
      content: trimmedMessage,
    }

    const assistantMessage = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      activity: [],
      sources: [],
      userQuery: trimmedMessage,
      startedAt: Date.now(),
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
              messagesLoaded: true,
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

    let pendingTokenText = ''
    let tokenFlushTimer = null
    const flushTokenText = () => {
      if (!pendingTokenText) return
      const tokenText = pendingTokenText
      pendingTokenText = ''
      if (tokenFlushTimer) {
        clearTimeout(tokenFlushTimer)
        tokenFlushTimer = null
      }
      setChats((previousChats) =>
        previousChats.map((item) =>
          item.id === chatId
            ? {
                ...item,
                messages: item.messages.map((msg) =>
                  msg.id === assistantMessageId
                    ? { ...msg, content: msg.content + tokenText }
                    : msg
                ),
              }
            : item
        )
      )
    }

    try {
      const chat = chats.find((item) => item.id === chatId)

      await streamChat({
        message: trimmedMessage,
        threadId: chat?.thread_id ?? null,
        mode: chatMode,
        token,
        signal: controller.signal,

        onEvent: (event) => {
          if (event.type === 'status') {
            setChats((previousChats) => previousChats.map((item) => item.id === chatId ? { ...item, messages: item.messages.map((msg) => msg.id === assistantMessageId ? { ...msg, streamPhase: event.data } : msg) } : item))
          }
          if (event.type === 'error') {
            flushTokenText()
            const errorMessage = event.data?.message || 'Could not complete this request. Please try again.'
            setChats((previousChats) => previousChats.map((item) => item.id !== chatId ? item : {
              ...item,
              messages: item.messages.map((msg) => msg.id !== assistantMessageId ? msg : {
                ...msg, content: errorMessage, researchStatus: 'error', researchError: errorMessage,
              }),
            }))
            return
          }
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
          if (event.type === 'deep_research_progress') {
            setChats((previousChats) =>
              previousChats.map((item) =>
                item.id === chatId
                  ? {
                      ...item,
                      messages: item.messages.map((msg) =>
                        msg.id === assistantMessageId
                          ? {
                              ...msg,
                              researchStatus: event.data?.event === 'planning_failed' ? 'error' : 'planning',
                              researchProgress: [
                                ...(msg.researchProgress || []),
                                event.data,
                              ],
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

            pendingTokenText += tokenText
            if (!tokenFlushTimer) tokenFlushTimer = setTimeout(flushTokenText, 35)
          }

          // 3. Receive agent and tool activity events
          if (event.type === 'progress') {
            const activity = event.data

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
                                  { ...activity, receivedAt: activity.receivedAt || Date.now() },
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
      flushTokenText()
    } catch (error) {
    if (error.name === 'AbortError') {
        console.log('Generation stopped by user.')
        setChats((previousChats) =>
          previousChats.map((item) =>
            item.id === chatId
              ? {
                  ...item,
                  messages: item.messages.map((msg) =>
                    msg.id === assistantMessageId
                      ? {
                          ...msg,
                          content: msg.content || 'Response stopped.',
                          researchStatus: msg.researchStatus === 'planning' ? 'stopped' : msg.researchStatus,
                          activity: [
                            ...(msg.activity || []),
                            { event_type: 'agent_complete', agent: 'supervisor_agent', message: 'Stopped by you', receivedAt: Date.now() },
                          ],
                        }
                      : msg
                  ),
                }
              : item
          )
        )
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
                        researchStatus: 'error',
                        researchError: error.message,
                        activity: [
                          ...(msg.activity || []),
                          { event_type: 'agent_error', agent: 'supervisor_agent', message: 'Request failed', receivedAt: Date.now() },
                        ],
                    }
                    : msg
                ),
            }
            : item
        )
    )
    } finally {
      flushTokenText()
      endStream(chatId, controller)
    }
  }

  return {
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
  }
}

export default useChat
