import { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { getConversations, getConversationMessages } from '../../api/conversations'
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

export type Session = {
  id: string
  title: string
  createdAt?: string
  backendId?: string
  loaded: boolean
  mode: 'live' | 'mock'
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
            .filter((item) => !known.has(item.thread_id))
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
          'Browser storage is full or unavailable. Keep this tab open; exports and backend history remain available.',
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
    (query: string, options: { speed?: number; cancelScenario?: boolean } = {}) => {
      const id = crypto.randomUUID(),
        createdAt = new Date().toISOString()
      replaceSessions((previous) => [
        { id, title: query, createdAt, loaded: true, mode },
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
            { message: query, mode: 'deep_research', thread_id: null },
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
        }
      })
      return id
    },
    [mode, replaceSessions, perform, emit, send, make],
  )
  const approve = useCallback(
    (id: string, approved: boolean) => {
      const state = snapshot(id)
      if (state.status !== 'awaiting_approval' || !state.threadId) return
      void perform(id, async (controller) => {
        const adapter = createAdapter(id, emit, 0, (data) => make(id, data))
        send(id, { type: 'connection_changed', state: 'connecting' })
        let connected = false
        await requestResearch(
          '/deep-research/approve',
          { thread_id: state.threadId, approved, plan: approved ? state.rawPlan : null },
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
    (id: string) => {
      controllers.current.get(id)?.abort()
      controllers.current.delete(id)
      send(id, { type: 'run_cancelled', acknowledged: mode === 'mock' })
      flush()
    },
    [mode, send, flush],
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
        const reportIndex = data.messages.findLastIndex((message) => message.role === 'assistant')
        const report = data.messages[reportIndex]
        const query =
          data.messages
            .slice(0, reportIndex < 0 ? undefined : reportIndex)
            .findLast((message) => message.role === 'user')?.content ?? session.title
        send(id, {
          type: 'run_started',
          query,
          at: Date.parse(session.createdAt ?? '') || Date.now(),
        })
        send(id, { type: 'run_metadata', threadId: session.backendId })
        const adapter = createAdapter(id, emit, 0, (data) => make(id, data))
        for (const event of report?.activity ?? []) {
          const raw = object(event)
          adapter({ type: raw.event ? 'deep_research_progress' : 'progress', data: raw })
        }
        for (const source of report?.sources ?? []) adapter({ type: 'sources', data: source })
        if (report) {
          send(id, { type: 'report_snapshot', text: report.content })
          send(id, { type: 'run_completed' })
        } else
          send(id, { type: 'run_failed', error: 'No saved report was found in this conversation.' })
        send(id, { type: 'connection_changed', state: 'connected' })
        replaceSessions((items) =>
          items.map((item) => (item.id === id ? { ...item, loaded: true } : item)),
        )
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
    cancel,
    resume,
    select,
    newResearch,
    refreshHistory,
  }
}
