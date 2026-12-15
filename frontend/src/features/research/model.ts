import { z } from 'zod'
import { messageAttachmentSchema, type MessageAttachment } from '../attachments/model'

export const phases = [
  'Planning',
  'Searching',
  'Reading',
  'Analyzing',
  'Synthesizing',
  'Writing',
] as const
const base = {
  id: z.string().min(1),
  runId: z.string().min(1),
  seq: z.number().int().nonnegative(),
  at: z.number().finite(),
}
const status = z.enum(['queued', 'running', 'success', 'error', 'retrying', 'interrupted'])
export const sourceSchema = z.object({
  id: z.string().min(1),
  url: z
    .string()
    .url()
    .refine((v) => /^https?:\/\//i.test(v)),
  title: z.string(),
  snippet: z.string().optional(),
  publishedAt: z.string().optional(),
  assessment: z.string().optional(),
  favicon: z
    .string()
    .url()
    .refine((v) => /^https?:\/\//i.test(v))
    .optional(),
  toolId: z.string().optional(),
})
export const toolSchema = z.object({
  callId: z.string(),
  name: z.string(),
  summary: z.string(),
  input: z.record(z.string(), z.unknown()).optional(),
  group: z.string().optional(),
  attempt: z.number().int().positive().optional(),
  maxAttempts: z.number().int().positive().optional(),
})
export const eventSchema = z.discriminatedUnion('type', [
  z.object({
    ...base,
    type: z.literal('run_started'),
    query: z.string(),
    attachments: z.array(messageAttachmentSchema).optional(),
  }),
  z.object({
    ...base,
    type: z.literal('run_metadata'),
    threadId: z.string().optional(),
    backendRunId: z.string().optional(),
    replayUrl: z.string().optional(),
  }),
  z.object({
    ...base,
    type: z.literal('plan_created'),
    items: z.array(z.object({ id: z.string(), text: z.string() })),
    raw: z.record(z.string(), z.unknown()).optional(),
    approvalRequired: z.boolean().default(false),
  }),
  z.object({ ...base, type: z.literal('plan_approved') }),
  z.object({
    ...base,
    type: z.literal('planning_progress'),
    stage: z.enum(['understanding', 'generating']),
  }),
  z.object({
    ...base,
    type: z.literal('plan_item_updated'),
    itemId: z.string(),
    text: z.string().optional(),
    status,
    message: z.string().optional(),
  }),
  z.object({
    ...base,
    type: z.literal('phase_changed'),
    phase: z.enum(phases),
    inferred: z.boolean().default(false),
  }),
  z.object({ ...base, type: z.literal('tool_call_started'), ...toolSchema.shape }),
  z.object({
    ...base,
    type: z.literal('tool_call_progress'),
    callId: z.string(),
    message: z.string().optional(),
    resultCount: z.number().int().nonnegative().optional(),
    status: status.optional(),
    input: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    ...base,
    type: z.literal('tool_call_finished'),
    callId: z.string(),
    output: z.string().optional(),
    resultCount: z.number().int().nonnegative().optional(),
    httpStatus: z.number().int().optional(),
  }),
  z.object({
    ...base,
    type: z.literal('tool_call_failed'),
    callId: z.string(),
    error: z.string(),
    retrying: z.boolean().default(false),
  }),
  z.object({ ...base, type: z.literal('source_found'), source: sourceSchema }),
  z.object({ ...base, type: z.literal('reasoning_summary'), text: z.string() }),
  z.object({ ...base, type: z.literal('report_delta'), text: z.string() }),
  z.object({
    ...base,
    type: z.literal('report_snapshot'),
    text: z.string(),
    reportKind: z.enum(['chat', 'research']).optional(),
  }),
  z.object({
    ...base,
    type: z.literal('citation_added'),
    number: z.number().int().positive(),
    sourceId: z.string(),
    passage: z.string().optional(),
    claimId: z.string().optional(),
  }),
  z.object({
    ...base,
    type: z.literal('usage_updated'),
    tokens: z.number().int().nonnegative(),
    inputTokens: z.number().int().nonnegative().optional(),
    outputTokens: z.number().int().nonnegative().optional(),
    cachedInputTokens: z.number().int().nonnegative().optional(),
  }),
  z.object({
    ...base,
    type: z.literal('connection_changed'),
    state: z.enum(['connecting', 'connected', 'offline', 'reconnecting', 'interrupted']),
    message: z.string().optional(),
  }),
  z.object({ ...base, type: z.literal('stop_requested') }),
  z.object({ ...base, type: z.literal('stop_failed'), error: z.string() }),
  z.object({ ...base, type: z.literal('run_completed') }),
  z.object({
    ...base,
    type: z.literal('run_failed'),
    error: z.string(),
    rateLimited: z.boolean().default(false),
  }),
  z.object({ ...base, type: z.literal('run_cancelled'), acknowledged: z.boolean().default(false) }),
])
export type RunEvent = z.infer<typeof eventSchema>
export type Source = z.infer<typeof sourceSchema>
export type ToolStatus = z.infer<typeof status>
export type Tool = z.infer<typeof toolSchema> & {
  status: ToolStatus
  startedAt?: number
  endedAt?: number
  output?: string
  error?: string
  progress?: string
  resultCount?: number
  httpStatus?: number
  retries: string[]
}
export type PlanItem = { id: string; text: string; status: ToolStatus; message?: string }
export type Citation = {
  number: number
  sourceId: string
  passage?: string
  claimId?: string
  fromReport?: boolean
}
export type RunState = {
  id: string
  query: string
  attachments: MessageAttachment[]
  status: 'idle' | 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled'
  phase: (typeof phases)[number]
  inferredPhase: boolean
  planningStage?: 'understanding' | 'generating'
  startedAt?: number
  endedAt?: number
  threadId?: string
  backendRunId?: string
  replayUrl?: string
  events: RunEvent[]
  seen: Record<string, true>
  plan: PlanItem[]
  rawPlan?: Record<string, unknown>
  tools: Record<string, Tool>
  sources: Record<string, Source>
  sourceOrder: string[]
  aliases: Record<string, string>
  citations: Record<number, Citation>
  summaries: { id: string; text: string; at: number }[]
  report: string
  reportKind?: 'chat' | 'research'
  error?: string
  rateLimited: boolean
  stopping: boolean
  stopError?: string
  cancelAcknowledged: boolean
  tokens?: number
  usage?: { inputTokens: number; outputTokens: number; cachedInputTokens?: number }
  connection: 'connecting' | 'connected' | 'offline' | 'reconnecting' | 'interrupted'
  connectionMessage?: string
}
export function emptyRun(id = ''): RunState {
  return {
    id,
    query: '',
    attachments: [],
    status: 'idle',
    phase: 'Planning',
    inferredPhase: false,
    events: [],
    seen: {},
    plan: [],
    tools: {},
    sources: {},
    sourceOrder: [],
    aliases: {},
    citations: {},
    summaries: [],
    report: '',
    rateLimited: false,
    stopping: false,
    cancelAcknowledged: false,
    connection: 'connected',
  }
}
export function safeUrl(value: string): string | undefined {
  try {
    const u = new URL(value)
    if (!['https:', 'http:'].includes(u.protocol)) return
    return u.href
  } catch {
    return
  }
}
export function canonicalUrl(value: string): string {
  const safe = safeUrl(value)
  if (!safe) return value
  const url = new URL(safe)
  url.hash = ''
  for (const key of [...url.searchParams.keys()])
    if (/^(utm_|fbclid$|gclid$)/.test(key)) url.searchParams.delete(key)
  url.searchParams.sort()
  return url.href.replace(/\/$/, '')
}
export function domain(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return 'Unknown domain'
  }
}
function reconcileReportCitations(report: string, existing: Record<number, Citation>) {
  const citations = Object.fromEntries(
    Object.entries(existing).filter(([, citation]) => !citation.fromReport),
  )
  const patterns = [
    /^\[(\d+)\]:\s*<?(https?:\/\/[^\s>]+)>?(?:\s+"[^"]*")?\s*$/gm,
    /\[(\d+)\]\(<?(https?:\/\/[^\s)>]+)>?\)/g,
  ]
  for (const pattern of patterns)
    for (const match of report.matchAll(pattern)) {
      const number = Number(match[1]),
        url = safeUrl(match[2])
      if (url && !citations[number]) citations[number] = { number, sourceId: url, fromReport: true }
    }
  return citations
}
const terminal = (state: RunState) => ['completed', 'failed', 'cancelled'].includes(state.status)
function apply(state: RunState, event: RunEvent): RunState {
  const s = { ...state }
  const updateTool = (callId: string, patch: Partial<Tool>) => {
    const old = s.tools[callId] ?? {
      callId,
      name: 'Tool',
      summary: 'Tool details pending',
      status: 'queued' as const,
      retries: [],
    }
    s.tools = { ...s.tools, [callId]: { ...old, ...patch } }
  }
  switch (event.type) {
    case 'run_started':
      s.id = event.runId
      s.query = event.query
      s.attachments = event.attachments ?? []
      s.startedAt = event.at
      if (!terminal(s)) s.status = 'running'
      break
    case 'run_metadata':
      s.threadId = event.threadId ?? s.threadId
      s.backendRunId = event.backendRunId ?? s.backendRunId
      s.replayUrl = event.replayUrl ?? s.replayUrl
      break
    case 'plan_created':
      s.plan = event.items.map((item) => ({
        ...item,
        status: s.plan.find((p) => p.id === item.id)?.status ?? 'queued',
      }))
      s.rawPlan = event.raw
      if (!terminal(s) && event.approvalRequired) s.status = 'awaiting_approval'
      break
    case 'planning_progress':
      s.planningStage = event.stage
      break
    case 'plan_approved':
      if (!terminal(s)) s.status = 'running'
      break
    case 'plan_item_updated': {
      const old = s.plan.find((p) => p.id === event.itemId)
      const item = {
        id: event.itemId,
        text: event.text ?? old?.text ?? 'Research question',
        status: event.status,
        message: event.message ?? old?.message,
      }
      s.plan = old ? s.plan.map((p) => (p.id === event.itemId ? item : p)) : [...s.plan, item]
      break
    }
    case 'phase_changed':
      s.phase = event.phase
      s.inferredPhase = event.inferred
      break
    case 'tool_call_started': {
      const old = s.tools[event.callId]
      updateTool(event.callId, {
        ...event,
        status: old?.endedAt ? old.status : 'running',
        startedAt: old?.startedAt ?? event.at,
        retries: old?.retries ?? [],
      })
      break
    }
    case 'tool_call_progress':
      updateTool(event.callId, {
        progress: event.message,
        ...(event.input ? { input: event.input } : {}),
        ...(event.status ? { status: event.status } : {}),
        ...(event.resultCount !== undefined ? { resultCount: event.resultCount } : {}),
      })
      break
    case 'tool_call_finished':
      updateTool(event.callId, {
        status: 'success',
        endedAt: event.at,
        output: event.output,
        resultCount: event.resultCount ?? s.tools[event.callId]?.resultCount,
        httpStatus: event.httpStatus,
      })
      break
    case 'tool_call_failed': {
      const prior = s.tools[event.callId]
      updateTool(event.callId, {
        status: event.retrying ? 'retrying' : 'error',
        error: event.error,
        endedAt: event.retrying ? undefined : event.at,
        retries: [...(prior?.retries ?? []), event.error],
      })
      break
    }
    case 'source_found': {
      const key = canonicalUrl(event.source.url)
      const existingId = s.sourceOrder.find((id) => canonicalUrl(s.sources[id].url) === key)
      const id = existingId ?? event.source.id
      const prior = s.sources[id]
      const defined = Object.fromEntries(
        Object.entries(event.source).filter(([, value]) => value !== undefined && value !== ''),
      )
      s.sources = { ...s.sources, [id]: { ...prior, ...defined, id } as Source }
      s.aliases = { ...s.aliases, [event.source.id]: id, [event.source.url]: id, [key]: id }
      if (!existingId) s.sourceOrder = [...s.sourceOrder, id]
      break
    }
    case 'citation_added':
      s.citations = {
        ...s.citations,
        [event.number]: {
          number: event.number,
          sourceId: event.sourceId,
          passage: event.passage,
          claimId: event.claimId,
        },
      }
      break
    case 'reasoning_summary':
      s.summaries = [...s.summaries, { id: event.id, text: event.text, at: event.at }]
      break
    case 'report_delta':
      s.report += event.text
      s.citations = reconcileReportCitations(s.report, s.citations)
      break
    case 'report_snapshot':
      s.reportKind = event.reportKind ?? s.reportKind
      s.report = event.text
      s.citations = reconcileReportCitations(s.report, s.citations)
      break
    case 'usage_updated':
      s.tokens = event.tokens
      if (event.inputTokens !== undefined && event.outputTokens !== undefined)
        s.usage = {
          inputTokens: event.inputTokens,
          outputTokens: event.outputTokens,
          cachedInputTokens: event.cachedInputTokens,
        }
      break
    case 'connection_changed':
      s.connection = event.state
      s.connectionMessage = event.message
      break
    case 'stop_requested':
      s.stopping = true
      s.stopError = undefined
      break
    case 'stop_failed':
      s.stopping = false
      s.stopError = event.error
      break
    case 'run_completed':
      // Older saved checkpoints predate reportKind but retain the research workflow.
      if (!s.reportKind && s.plan.length > 0 && s.phase === 'Writing') s.reportKind = 'research'
      if (!terminal(s)) {
        s.status = 'completed'
        s.endedAt = event.at
      }
      break
    case 'run_failed':
      s.status = 'failed'
      s.error = event.error
      s.rateLimited = event.rateLimited
      s.endedAt = event.at
      break
    case 'run_cancelled':
      s.status = 'cancelled'
      s.cancelAcknowledged = event.acknowledged
      s.endedAt = event.at
      break
  }
  if (terminal(s)) {
    s.stopping = false
    s.stopError = undefined
    const active = Object.values(s.tools).filter((t) =>
      ['queued', 'running', 'retrying'].includes(t.status),
    )
    if (active.length) {
      s.tools = { ...s.tools }
      for (const tool of active)
        s.tools[tool.callId] = { ...tool, status: 'interrupted', endedAt: s.endedAt }
    }
  }
  return s
}
function compare(a: RunEvent, b: RunEvent) {
  return a.seq - b.seq || a.at - b.at || a.id.localeCompare(b.id)
}
export function runReducer(state: RunState, event: RunEvent): RunState {
  if (state.seen[event.id] || (state.id && event.runId !== state.id)) return state
  const events = [...state.events, event]
  const seen = { ...state.seen, [event.id]: true as const }
  if (state.events.length && compare(state.events[state.events.length - 1], event) > 0) {
    events.sort(compare)
    return { ...events.reduce(apply, emptyRun(state.id)), events, seen }
  }
  return { ...apply(state, event), events, seen }
}
export function reduceBatch(state: RunState, events: RunEvent[]) {
  return events.reduce(runReducer, state)
}
export function resolveSource(
  state: Pick<RunState, 'sources' | 'aliases'>,
  reference: string,
): Source | undefined {
  return (
    state.sources[reference] ??
    state.sources[state.aliases[reference] ?? state.aliases[canonicalUrl(reference)]]
  )
}
export function sourceNumber(
  state: Pick<RunState, 'sources' | 'aliases' | 'sourceOrder' | 'citations'> & { report?: string },
  source: Source,
): number {
  const explicit = Object.values(state.citations).find(
    (c) => resolveSource(state, c.sourceId)?.id === source.id,
  )
  if (explicit) return explicit.number
  const reserved = new Set([
    ...Object.keys(state.citations).map(Number),
    ...Array.from((state.report ?? '').matchAll(/\[(\d+)\](?!\()/g), (match) => Number(match[1])),
  ])
  const withoutExplicit = state.sourceOrder.filter(
    (id) =>
      !Object.values(state.citations).some((c) => resolveSource(state, c.sourceId)?.id === id),
  )
  let candidate = 1
  for (const id of withoutExplicit) {
    while (reserved.has(candidate)) candidate++
    if (id === source.id) return candidate
    candidate++
  }
  return candidate
}
export function canSteerResearch(state: RunState): boolean {
  return (
    state.status === 'running' &&
    !state.stopping &&
    !!state.threadId &&
    !!state.backendRunId &&
    !['Synthesizing', 'Writing'].includes(state.phase) &&
    !state.events.some(
      (event) =>
        event.type === 'phase_changed' && ['Synthesizing', 'Writing'].includes(event.phase),
    )
  )
}

export function duration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return seconds < 60
    ? seconds + 's'
    : Math.floor(seconds / 60) + 'm ' + String(seconds % 60).padStart(2, '0') + 's'
}
export function citedCount(state: RunState, source: Source) {
  let count = 0
  for (const match of state.report.replace(/^\[\d+\]:[^\n]*$/gm, '').matchAll(/\[(\d+)\](?!\()/g))
    if (resolveSource(state, state.citations[Number(match[1])]?.sourceId ?? '')?.id === source.id)
      count++
  for (const match of state.report
    .replace(/^\[\d+\]:[^\n]*$/gm, '')
    .matchAll(/\[[^\]]+\]\((https?:\/\/[^\s)]+)\)/g))
    if (canonicalUrl(match[1]) === canonicalUrl(source.url)) count++
  return count
}
