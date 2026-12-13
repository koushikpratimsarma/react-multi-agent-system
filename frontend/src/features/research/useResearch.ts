import { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import {
  getConversations,
  getConversationMessages,
  deleteConversation,
} from '../../api/conversations'
import { emptyRun, eventSchema, reduceBatch, type RunEvent, type RunState } from './model'
import {
  createAdapter,
  HttpError,
  object,
  requestResearch,
  resumeResearch,
  type EventInput,
} from './transport'
import { mockEvents, replayMock } from './fixtures'
import { conversationTurns } from './history'
import { getApiUrl, getAuthHeaders, handleUnauthorized } from '../../api/client'

export type Session = {
  id: string
  title: string
  createdAt?: string
  backendId?: string
  loaded: boolean
  mode: 'live' | 'mock'
  conversationMode?: 'chat' | 'research'
  previousId?: string
}
const sessionsSchema = z.array(
  z.object({ thread_id: z.string(), title: z.string(), created_at: z.string().optional() }),
)
const historySchema = z.object({
  messages: z.array(
    z.object({
      role: z.string(),
      content: z.string(),
      agent_name: z.string().nullable().optional(),
      activity: z.array(z.unknown()).optional(),
      sources: z.array(z.unknown()).optional(),
      created_at: z.string().optional(),
    }),
  ),
})
const savedSchema = z.array(
  z.object({
    session: z.object({
      id: z.string(),
      title: z.string(),
      createdAt: z.string().optional(),
      backendId: z.string().optional(),
      loaded: z.boolean(),
      mode: z.enum(['live', 'mock']),
      conversationMode: z.enum(['chat', 'research']).optional(),
      previousId: z.string().optional(),
    }),
    events: z.array(eventSchema),
  }),
)
export function useResearch(mode: 'live' | 'mock', owner: string) {
  const storageKey = 'research-events:v1:' + mode + ':' + owner
  const [runs, setRuns] = useState<Record<string, RunState>>({})
  const [sessions, setSessions] = useState<Session[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [storageWarning, setStorageWarning] = useState('')
  const runRef = useRef(runs),
    sessionRef = useRef(sessions)
  const pending = useRef(new Map<string, RunEvent[]>())
  const counters = useRef(new Map<string, number>())
  const controllers = useRef(new Map<string, AbortController>())
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mounted = useRef(true)
  const deletedRuns = useRef(new Set<string>())
  const deletingThreads = useRef(new Set<string>())
  const stopping = useRef(new Set<string>())
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    if (!pending.current.size) return
    const next = { ...runRef.current }
    for (const [id, events] of pending.current)
      next[id] = reduceBatch(next[id] ?? emptyRun(id), events)
    pending.current.clear()
    runRef.current = next
    if (mounted.current) setRuns(next)
  }, [])
  const emit = useCallback(
    (value: RunEvent) => {
      if (deletedRuns.current.has(value.runId)) return
      const event = eventSchema.parse(value)
      counters.current.set(event.runId, Math.max(counters.current.get(event.runId) ?? 0, event.seq))
      pending.current.set(event.runId, [...(pending.current.get(event.runId) ?? []), event])
      if (!timer.current) timer.current = setTimeout(flush, 50)
    },
    [flush],
  )
  const make = useCallback((runId: string, data: EventInput): RunEvent => {
    const seq = (counters.current.get(runId) ?? 0) + 1
    counters.current.set(runId, seq)
    return eventSchema.parse({
      id: runId + ':client:' + crypto.randomUUID(),
      runId,
      seq,
      at: Date.now(),
      ...data,
    })
  }, [])
  const send = useCallback((id: string, data: EventInput) => emit(make(id, data)), [emit, make])
  const replaceSessions = useCallback((update: (items: Session[]) => Session[]) => {
    sessionRef.current = update(sessionRef.current)
    setSessions(sessionRef.current)
  }, [])
  const snapshot = useCallback(
    (id: string) => {
      flush()
      return runRef.current[id] ?? emptyRun(id)
    },
    [flush],
  )
  const refreshHistory = useCallback(async () => {
    if (mode === 'mock') {
      setHistoryLoading(false)
      return
    }
    setHistoryError('')
    try {
      const items = sessionsSchema.parse(await getConversations())
      if (!mounted.current) return
      replaceSessions((previous) => {
        const known = new Set(previous.map((s) => s.backendId ?? runRef.current[s.id]?.threadId))
        return [
          ...previous,
          ...items
            .filter(
              (item) => !known.has(item.thread_id) && !deletingThreads.current.has(item.thread_id),
            )
            .map((item) => ({
              id: 'history:' + item.thread_id,
              backendId: item.thread_id,
              title: item.title,
              createdAt: item.created_at,
              loaded: false,
              mode: 'live' as const,
            })),
        ]
      })
    } catch {
      if (mounted.current)
        setHistoryError(
          'Session history could not be loaded. Your current research is still available.',
        )
    } finally {
      if (mounted.current) setHistoryLoading(false)
    }
  }, [mode, replaceSessions])
  useEffect(() => {
    mounted.current = true
    const activeControllers = controllers.current
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) {
        const saved = savedSchema.parse(JSON.parse(raw))
        const restored: Record<string, RunState> = {}
        for (const item of saved) {
          let state = reduceBatch(emptyRun(item.session.id), item.events)
          if (state.status === 'running') {
            const seq = Math.max(0, ...state.events.map((e) => e.seq)) + 1
            state = reduceBatch(state, [
              eventSchema.parse({
                type: 'connection_changed',
                id: item.session.id + ':restored:' + seq,
                runId: item.session.id,
                seq,
                at: Date.now(),
                state: 'interrupted',
                message: 'This is a saved checkpoint. The previous connection ended.',
              }),
            ])
          }
          if (state.stopping)
            state = reduceBatch(state, [
              eventSchema.parse({
                type: 'stop_failed',
                id: item.session.id + ':restored-stop:' + crypto.randomUUID(),
                runId: item.session.id,
                seq: Math.max(0, ...state.events.map((event) => event.seq)) + 1,
                at: Date.now(),
                error:
                  'The previous Stop confirmation was interrupted. Retry Stop to check the backend.',
              }),
            ])
          restored[item.session.id] = state
          counters.current.set(item.session.id, Math.max(0, ...state.events.map((e) => e.seq)))
        }
        runRef.current = restored
        setRuns(restored)
        sessionRef.current = saved.map((item) => item.session)
        setSessions(sessionRef.current)
      }
    } catch {
      setStorageWarning(
        'Local research checkpoints are unavailable. Backend history can still be loaded.',
      )
    }
    void refreshHistory()
    return () => {
      mounted.current = false
      for (const controller of activeControllers.values()) controller.abort()
      activeControllers.clear()
      clearTimeout(timer.current)
      flush()
    }
  }, [storageKey, refreshHistory, flush])
  useEffect(() => {
    if (historyLoading) return
    const save = () => {
      try {
        const data = sessionRef.current
          .filter((s) => runRef.current[s.id]?.events.length)
          .map((session) => ({
            session: {
              ...session,
              backendId: runRef.current[session.id].threadId ?? session.backendId,
            },
            events: runRef.current[session.id].events,
          }))
        localStorage.setItem(storageKey, JSON.stringify(data))
      } catch {
        setStorageWarning(
          'Browser storage is full or unavailable. Keep this tab open; copying responses and backend history remain available.',
        )
      }
    }
    const timeout = setTimeout(save, 600)
    window.addEventListener('pagehide', save)
    return () => {
      clearTimeout(timeout)
      window.removeEventListener('pagehide', save)
    }
  }, [runs, sessions, storageKey, historyLoading])
  const perform = useCallback(
    async (id: string, operation: (controller: AbortController) => Promise<void>) => {
      if (controllers.current.has(id)) return
      const controller = new AbortController()
      controllers.current.set(id, controller)
      try {
        await operation(controller)
        const state = snapshot(id)
        if (state.status === 'running')
          send(id, {
            type: 'connection_changed',
            state: 'interrupted',
            message: 'The stream ended before completion. Received results are preserved.',
          })
      } catch (error: unknown) {
        if (!mounted.current || controller.signal.aborted) return
        if (error instanceof TypeError || !navigator.onLine)
          send(id, {
            type: 'connection_changed',
            state: navigator.onLine ? 'interrupted' : 'offline',
            message:
              'Connection lost. Received results are preserved. This backend cannot resume a legacy stream safely.',
          })
        else
          send(id, {
            type: 'run_failed',
            error: error instanceof Error ? error.message : 'The research request failed.',
            rateLimited: error instanceof HttpError && error.status === 429,
          })
      } finally {
        controllers.current.delete(id)
        flush()
      }
    },
    [send, snapshot, flush],
  )
  const start = useCallback(
    (
      query: string,
      options: {
        speed?: number
        cancelScenario?: boolean
        conversationMode?: 'chat' | 'research'
        previousId?: string
        threadId?: string
      } = {},
    ) => {
      const id = crypto.randomUUID(),
        createdAt = new Date().toISOString()
      replaceSessions((previous) => [
        {
          id,
          title: query,
          createdAt,
          loaded: true,
          mode,
          conversationMode: options.conversationMode ?? 'research',
          previousId: options.previousId,
        },
        ...previous,
      ])
      setSelectedId(id)
      void perform(id, async (controller) => {
        if (mode === 'mock') {
          const events = mockEvents(id, options.cancelScenario).map((event) =>
            event.type === 'run_started' ? { ...event, query } : event,
          )
          await replayMock(events, emit, controller.signal, options.speed ?? 1)
        } else {
          send(id, { type: 'run_started', query })
          send(id, { type: 'connection_changed', state: 'connecting' })
          const adapter = createAdapter(id, emit, 0, (data) => make(id, data))
          let connected = false
          await requestResearch(
            '/chat/stream',
            {
              message: query,
              mode: options.conversationMode === 'chat' ? 'chat' : 'deep_research',
              thread_id: options.threadId ?? null,
            },
            (event) => {
              if (!connected) {
                connected = true
                send(id, { type: 'connection_changed', state: 'connected' })
              }
              adapter(event)
            },
            controller.signal,
          )
          send(id, { type: 'connection_changed', state: 'connected' })
          // Legacy chat signals completion through a successful EOF.
          if (options.conversationMode === 'chat' && snapshot(id).status === 'running')
            send(id, { type: 'run_completed' })
        }
      })
      return id
    },
    [mode, replaceSessions, perform, emit, send, make, snapshot],
  )
  const approve = useCallback(
    (id: string, approved: boolean, editedPlan?: Record<string, unknown>) => {
      const state = snapshot(id)
      if (state.status !== 'awaiting_approval' || !state.threadId) return
      const plan = editedPlan ?? state.rawPlan
      if (approved && plan) {
        const questions = z
          .array(z.string().trim().min(1).max(2000))
          .min(3)
          .max(20)
          .parse(plan.research_questions)
        send(id, {
          type: 'plan_created',
          items: questions.map((text, i) => ({ id: 'q' + (i + 1), text })),
          raw: { ...plan, research_questions: questions },
          approvalRequired: true,
        })
      }
      void perform(id, async (controller) => {
        const adapter = createAdapter(id, emit, 0, (data) => make(id, data))
        send(id, { type: 'connection_changed', state: 'connecting' })
        let connected = false
        await requestResearch(
          '/deep-research/approve',
          { thread_id: state.threadId, approved, plan: approved ? plan : null },
          (event) => {
            if (!connected) {
              connected = true
              send(id, { type: 'connection_changed', state: 'connected' })
            }
            adapter(event)
          },
          controller.signal,
        )
        send(id, { type: 'connection_changed', state: 'connected' })
      })
    },
    [snapshot, perform, emit, make, send],
  )
  const cancel = useCallback(
    async (id: string): Promise<boolean> => {
      if (stopping.current.has(id)) return false
      const state = snapshot(id)
      if (['completed', 'cancelled', 'failed'].includes(state.status)) return true
      const session = sessionRef.current.find((item) => item.id === id)
      if (mode === 'mock' || session?.conversationMode === 'chat') {
        controllers.current.get(id)?.abort()
        send(id, { type: 'run_cancelled', acknowledged: mode === 'mock' })
        flush()
        return true
      }
      stopping.current.add(id)
      send(id, { type: 'stop_requested' })
      flush()
      try {
        let threadId = state.threadId
        const deadline = Date.now() + 20000
        while (!threadId && controllers.current.has(id) && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 50))
          threadId = snapshot(id).threadId
        }
        if (!threadId)
          throw new Error(
            'The server has not supplied a conversation ID yet. Please try Stop again.',
          )
        let confirmed = false
        for (let attempt = 0; attempt < 6; attempt++) {
          const response = await fetch(getApiUrl('/deep-research/cancel'), {
            method: 'POST',
            headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ thread_id: threadId }),
            signal: AbortSignal.timeout(10000),
          })
          if (!response.ok) {
            if (response.status === 401) handleUnauthorized()
            throw new Error(
              'The backend could not confirm Stop. Research may still be running. Try Stop again.',
            )
          }
          const result = z
            .object({ status: z.enum(['cancelled', 'cancelling']) })
            .parse(await response.json())
          if (result.status === 'cancelled' || snapshot(id).status === 'cancelled') {
            confirmed = true
            break
          }
          await new Promise((resolve) => setTimeout(resolve, 500))
        }
        if (!confirmed)
          throw new Error(
            'Stop was requested but the backend has not confirmed it yet. Try Stop again.',
          )
        controllers.current.get(id)?.abort()
        send(id, { type: 'run_cancelled', acknowledged: true })
        flush()
        return true
      } catch (reason: unknown) {
        send(id, {
          type: 'stop_failed',
          error: reason instanceof Error ? reason.message : 'Stop could not be confirmed.',
        })
        flush()
        return false
      } finally {
        stopping.current.delete(id)
      }
    },
    [mode, send, snapshot, flush],
  )
  const removeConversation = useCallback(
    async (session: Session) => {
      let backendId = session.backendId ?? runRef.current[session.id]?.threadId
      const ids = new Set([session.id])
      let changed = true
      while (changed) {
        changed = false
        for (const item of sessionRef.current) {
          const sameThread =
            backendId && (item.backendId ?? runRef.current[item.id]?.threadId) === backendId
          if (
            !ids.has(item.id) &&
            (sameThread ||
              (item.previousId && ids.has(item.previousId)) ||
              item.id === session.previousId)
          ) {
            ids.add(item.id)
            changed = true
          }
          if (ids.has(item.id) && item.previousId && !ids.has(item.previousId)) {
            ids.add(item.previousId)
            changed = true
          }
        }
      }
      for (const id of ids) {
        const current = runRef.current[id]
        if (
          current &&
          ['running', 'awaiting_approval'].includes(current.status) &&
          !(await cancel(id))
        )
          throw new Error(
            'Waiting for research to stop. Try deleting again after Stop is confirmed.',
          )
      }
      backendId ??= runRef.current[session.id]?.threadId
      if (backendId && mode === 'live') await deleteConversation(backendId)
      if (backendId) deletingThreads.current.add(backendId)
      for (const id of ids) {
        deletedRuns.current.add(id)
        controllers.current.get(id)?.abort()
        pending.current.delete(id)
        counters.current.delete(id)
      }
      runRef.current = Object.fromEntries(
        Object.entries(runRef.current).filter(([id]) => !ids.has(id)),
      )
      setRuns(runRef.current)
      replaceSessions((items) =>
        items.filter(
          (item) =>
            !ids.has(item.id) &&
            (!backendId || (item.backendId ?? runRef.current[item.id]?.threadId) !== backendId),
        ),
      )
      setSelectedId((current) => (ids.has(current) ? '' : current))
    },
    [cancel, mode, replaceSessions],
  )
  const resume = useCallback(
    (id: string) => {
      const state = snapshot(id)
      if (!state.replayUrl) return
      void perform(id, async (controller) => {
        send(id, { type: 'connection_changed', state: 'reconnecting' })
        const adapter = createAdapter(id, emit, 0, (data) => make(id, data))
        const cursor = [...state.events]
          .reverse()
          .find((event) => !event.id.includes(':client:') && !event.id.includes(':restored:'))?.id
        await resumeResearch(state.replayUrl!, cursor, (event) => adapter(event), controller.signal)
        send(id, { type: 'connection_changed', state: 'connected' })
      })
    },
    [snapshot, perform, send, emit, make],
  )
  useEffect(() => {
    const offline = () => {
      for (const id of controllers.current.keys())
        send(id, {
          type: 'connection_changed',
          state: 'offline',
          message: 'You are offline. Received evidence is preserved.',
        })
    }
    const online = () => {
      for (const state of Object.values(runRef.current))
        if (
          state.status === 'running' &&
          ['offline', 'interrupted'].includes(state.connection) &&
          state.replayUrl
        )
          resume(state.id)
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    return () => {
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
    }
  }, [send, resume])
  const select = useCallback(
    async (session: Session) => {
      setSelectedId(session.id)
      if (session.loaded || !session.backendId || controllers.current.has(session.id)) return
      const id = session.id
      send(id, { type: 'connection_changed', state: 'connecting' })
      try {
        const data = historySchema.parse(await getConversationMessages(session.backendId))
        const reports = conversationTurns(data.messages, session.title)
        if (!reports.length) {
          send(id, {
            type: 'run_started',
            query: data.messages.findLast((item) => item.role === 'user')?.content ?? session.title,
          })
          send(id, { type: 'run_metadata', threadId: session.backendId })
          send(id, { type: 'run_failed', error: 'No saved answer was found in this conversation.' })
        }
        let previousId: string | undefined
        const restoredSessions: Session[] = []
        for (const [index, { report, query }] of reports.entries()) {
          const turnId = index === reports.length - 1 ? id : id + ':turn:' + index
          send(turnId, {
            type: 'run_started',
            query,
            at: Date.parse(session.createdAt ?? '') || Date.now(),
          })
          send(turnId, { type: 'run_metadata', threadId: session.backendId })
          const adapter = createAdapter(turnId, emit, 0, (event) => make(turnId, event))
          for (const event of report?.activity ?? []) {
            const raw = object(event)
            adapter({ type: raw.event ? 'deep_research_progress' : 'progress', data: raw })
          }
          for (const source of report?.sources ?? []) adapter({ type: 'sources', data: source })
          if (report) {
            send(turnId, { type: 'report_snapshot', text: report.content })
            send(turnId, { type: 'run_completed' })
          } else
            send(turnId, {
              type: 'run_failed',
              error:
                'No saved answer is available for this question. Earlier answers belong to their original questions.',
            })
          send(turnId, { type: 'connection_changed', state: 'connected' })
          restoredSessions.push({
            ...session,
            id: turnId,
            loaded: true,
            previousId,
            conversationMode: report?.agent_name === 'deep_research_report' ? 'research' : 'chat',
          })
          previousId = turnId
        }
        replaceSessions((items) => [
          ...items.filter((item) => !restoredSessions.some((restored) => restored.id === item.id)),
          ...restoredSessions,
        ])
      } catch {
        send(id, {
          type: 'connection_changed',
          state: 'interrupted',
          message: 'Saved research could not be loaded. Select this session again to retry.',
        })
      }
      flush()
    },
    [send, emit, make, replaceSessions, flush],
  )
  const steer = useCallback(
    async (id: string, question: string) => {
      const state = snapshot(id)
      if (state.status !== 'running' || !state.threadId || !state.backendRunId)
        throw new Error('This run is no longer accepting questions.')
      const response = await fetch(getApiUrl('/deep-research/steer'), {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          thread_id: state.threadId,
          run_id: state.backendRunId,
          question: question.trim(),
        }),
      })
      if (!response.ok) {
        if (response.status === 401) handleUnauthorized()
        const detail = object(await response.json().catch(() => ({}))).detail
        throw new Error(
          typeof detail === 'string' ? detail : 'Could not add the question. Please try again.',
        )
      }
      const queued = z
        .object({ current_question: z.number().int().positive(), question: z.string() })
        .parse(await response.json())
      send(id, {
        type: 'plan_item_updated',
        itemId: 'q' + queued.current_question,
        text: queued.question,
        status: 'queued',
        message: 'Added to this research run',
      })
      flush()
    },
    [snapshot, send, flush],
  )
  const newResearch = useCallback(() => setSelectedId(''), [])
  return {
    runs,
    sessions,
    selectedId,
    state: runs[selectedId] ?? emptyRun(selectedId),
    historyLoading,
    historyError,
    storageWarning,
    start,
    approve,
    steer,
    cancel,
    removeConversation,
    resume,
    select,
    newResearch,
    refreshHistory,
  }
}
