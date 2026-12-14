import { z } from 'zod'
import { eventSchema, type RunEvent, type Source } from './model'
import { getApiUrl, getAuthHeaders, handleUnauthorized } from '../../api/client'

const objectSchema = z.record(z.string(), z.unknown())
const wireSchema = z.object({
  type: z.string(),
  data: z.unknown().optional(),
  occurred_at: z.string().optional(),
})
const planSchema = z.object({
  research_topic: z.string(),
  objective: z.string(),
  research_questions: z.array(z.string()),
})
export const object = (value: unknown): Record<string, unknown> =>
  objectSchema.safeParse(value).data ?? {}
const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback)
const numeric = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined
export class HttpError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}
export async function readSSE(
  response: Response,
  onEvent: (value: unknown, sseId?: string) => void,
  signal: AbortSignal,
) {
  if (!response.ok) {
    if (response.status === 401) handleUnauthorized()
    throw new HttpError(
      response.status === 429
        ? 'The research service is rate limited. Wait a moment and try again.'
        : 'Research request failed (HTTP ' + response.status + ').',
      response.status,
    )
  }
  if (!response.body) throw new Error('The server did not return a readable stream.')
  const reader = response.body.getReader(),
    decoder = new TextDecoder()
  let buffer = ''
  const block = (value: string) => {
    const lines = value.split('\n')
    const data = lines
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n')
    const id = lines
      .find((line) => line.startsWith('id:'))
      ?.slice(3)
      .trim()
    if (!data || data === '[DONE]') return
    let parsed: unknown
    try {
      parsed = JSON.parse(data)
    } catch {
      throw new Error(
        'The server sent an invalid research event. Your received results are preserved.',
      )
    }
    try {
      onEvent(parsed, id)
    } catch (error: unknown) {
      if (error instanceof z.ZodError)
        throw new Error(
          'The server sent a research event with an unsupported format. Received results are preserved.',
        )
      throw error
    }
  }
  try {
    while (true) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      buffer = (buffer + decoder.decode(value, { stream: !done })).replace(/\r\n/g, '\n')
      if (buffer.length > 4 * 1024 * 1024)
        throw new Error('A research event exceeded the safe stream size.')
      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        block(buffer.slice(0, boundary))
        buffer = buffer.slice(boundary + 2)
        boundary = buffer.indexOf('\n\n')
      }
      if (done) break
    }
    if (buffer.trim()) block(buffer)
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
export type EventInput = Record<string, unknown> & { type: string }
export function createEventFactory(runId: string, initial = 0) {
  let seq = initial
  return (data: EventInput): RunEvent =>
    eventSchema.parse({ id: runId + ':local:' + ++seq, runId, seq, at: Date.now(), ...data })
}
export function createAdapter(
  runId: string,
  emit: (event: RunEvent) => void,
  initial = 0,
  factory?: (data: EventInput) => RunEvent,
) {
  const make = factory ?? createEventFactory(runId, initial)
  const queues = new Map<string, string[]>(),
    active = new Map<string, { name: string; scope: string; closed: boolean }>()
  const outerIds = new Map<string, string>(),
    failed = new Set<string>()
  let callSequence = 0,
    reportStarted = false
  const push = (data: EventInput, at?: number) =>
    emit(make({ ...data, ...(at !== undefined ? { at } : {}) }))
  const source = (value: unknown, scope: string, at?: number) => {
    const data = object(value),
      raw = object(data.source)
    const url = text(raw.url)
    if (!/^https?:\/\//i.test(url)) return
    const id = text(raw.id, url)
    const toolId = [...active.entries()].reverse().find(([, item]) => item.scope === scope)?.[0]
    const record: Source = {
      id,
      url,
      title: text(raw.title, url),
      snippet: text(raw.snippet, text(raw.content, text(raw.description))) || undefined,
      publishedAt:
        text(raw.published_date) === 'Not available'
          ? undefined
          : text(raw.published_date) || undefined,
      toolId,
    }
    push({ type: 'source_found', source: record }, at)
  }
  const tool = (raw: Record<string, unknown>, scope: string, at?: number, outer = false) => {
    const kind = text(raw.event_type, text(raw.event)),
      name = text(raw.tool, text(raw.tool_name, 'research_tool'))
    const key = scope + ':' + name,
      queue = queues.get(key) ?? []
    const outerId = text(raw.tool_call_id)
    let callId = outerIds.get(outerId)
    const isStart = ['tool_start', 'tool_started'].includes(kind)
    if (!callId) {
      if (outer && isStart) {
        callId = queue.find((id) => !active.get(id)?.closed && ![...outerIds.values()].includes(id))
      } else callId = queue.find((id) => !active.get(id)?.closed)
    }
    if (!callId || (outer && isStart && outerIds.has(outerId))) {
      if (outerId && outerIds.has(outerId)) return
      callId = outerId || 'legacy-tool-' + ++callSequence
      queue.push(callId)
      queues.set(key, queue)
      active.set(callId, { name, scope, closed: false })
      const input = object(raw.tool_input ?? raw.input),
        detail = text(input.query, text(input.url, text(raw.message)))
      push(
        {
          type: 'tool_call_started',
          callId,
          name,
          summary:
            (/search/i.test(name)
              ? 'Searching: '
              : /crawl|fetch|pdf|read/i.test(name)
                ? 'Reading: '
                : 'Running: ') + (detail || name.replaceAll('_', ' ')),
          input,
          attempt: numeric(raw.attempt),
        },
        at,
      )
      push(
        {
          type: 'phase_changed',
          phase: /search/i.test(name)
            ? 'Searching'
            : /crawl|fetch|pdf|read/i.test(name)
              ? 'Reading'
              : 'Analyzing',
          inferred: true,
        },
        at,
      )
    } else if (isStart) {
      const input = object(raw.tool_input ?? raw.input)
      push(
        { type: 'tool_call_progress', callId, input, message: text(raw.message) || undefined },
        at,
      )
    }
    if (outerId) outerIds.set(outerId, callId)
    if (kind === 'tool_progress')
      push({ type: 'tool_call_progress', callId, message: text(raw.message) }, at)
    if (
      ['tool_error', 'tool_completed'].includes(kind) &&
      (kind === 'tool_error' || raw.status === 'error')
    ) {
      failed.add(callId)
      push(
        {
          type: 'tool_call_failed',
          callId,
          error: text(raw.message, text(raw.result_summary, 'The tool failed.')),
        },
        at,
      )
      if (outer) {
        const item = active.get(callId)
        if (item) item.closed = true
      }
    } else if (['tool_complete', 'tool_completed'].includes(kind)) {
      if (!failed.has(callId))
        push(
          {
            type: 'tool_call_finished',
            callId,
            output: text(raw.result_summary, text(raw.message)),
            resultCount: numeric(raw.result_count),
            httpStatus: numeric(raw.status_code),
          },
          at,
        )
      // Outer LangGraph events close correlation; custom events enrich that same call.
      if (outer || ![...outerIds.values()].includes(callId)) {
        const item = active.get(callId)
        if (item) item.closed = true
      }
    }
  }
  const progress = (value: unknown, parentAt?: number) => {
    const data = object(value),
      kind = text(data.event),
      scope = text(data.question_id, 'root')
    const parsedAt = Date.parse(text(data.occurred_at)),
      at = Number.isFinite(parsedAt) ? parsedAt : parentAt
    if (kind === 'agent_progress') {
      const inner = object(data.data)
      if (inner.event_type === 'source') source(inner, scope, at)
      else if (text(inner.event_type).startsWith('tool_')) tool(inner, scope, at)
      else if (inner.event_type === 'reasoning_summary')
        push({ type: 'reasoning_summary', text: text(inner.message) }, at)
    } else if (['tool_started', 'tool_completed'].includes(kind)) tool(data, scope, at, true)
    else if (kind.startsWith('research_question_')) {
      const itemId = 'q' + (numeric(data.current_question) ?? text(data.question_id, 'unknown'))
      const statuses: Record<string, string> = {
        queued: 'queued',
        started: 'running',
        completed: 'success',
        failed: 'error',
        retrying: 'retrying',
      }
      const suffix = kind.replace('research_question_', '')
      if (statuses[suffix])
        push(
          {
            type: 'plan_item_updated',
            itemId,
            text: text(data.question) || undefined,
            status: statuses[suffix],
            message: text(data.message) || undefined,
          },
          at,
        )
      if (suffix === 'retrying') {
        for (const [callId, item] of active)
          if (item.scope === scope && !item.closed) {
            push(
              {
                type: 'tool_call_failed',
                callId,
                error: text(data.message, 'Question attempt failed; retrying.'),
                retrying: false,
              },
              at,
            )
            item.closed = true
          }
      }
    } else if (kind === 'synthesis_started')
      push({ type: 'phase_changed', phase: 'Synthesizing', inferred: true }, at)
    else if (kind === 'report_token') {
      if (!reportStarted) {
        push({ type: 'phase_changed', phase: 'Writing', inferred: true }, at)
        reportStarted = true
      }
      push({ type: 'report_delta', text: text(data.content) }, at)
    } else if (kind === 'planning_failed')
      push(
        {
          type: 'run_failed',
          error: text(data.message, 'The research plan could not be created.'),
        },
        at,
      )
    else if (kind === 'planning_started') {
      push({ type: 'phase_changed', phase: 'Planning', inferred: true }, at)
      push({ type: 'planning_progress', stage: 'understanding' }, at)
    } else if (kind === 'plan_generation_started')
      push({ type: 'planning_progress', stage: 'generating' }, at)
    else if (kind === 'reasoning_summary')
      push({ type: 'reasoning_summary', text: text(data.message, text(data.text)) }, at)
  }
  return (value: unknown) => {
    const canonical = eventSchema.safeParse(value)
    if (canonical.success) {
      if (canonical.data.runId !== runId)
        throw new Error('The server returned an event for another research run.')
      emit(canonical.data)
      return
    }
    const wire = wireSchema.parse(value),
      data = object(wire.data)
    const parsedAt = Date.parse(wire.occurred_at ?? text(data.occurred_at)),
      at = Number.isFinite(parsedAt) ? parsedAt : undefined
    switch (wire.type) {
      case 'thread_id':
        push({ type: 'run_metadata', threadId: text(wire.data) }, at)
        break
      case 'deep_research_plan': {
        const plan = planSchema.parse(data.plan)
        push(
          {
            type: 'plan_created',
            items: plan.research_questions.map((question, i) => ({
              id: 'q' + (i + 1),
              text: question,
            })),
            raw: plan,
            approvalRequired: true,
          },
          at,
        )
        break
      }
      case 'deep_research_started':
        push({ type: 'plan_approved' }, at)
        if (data.run_id) push({ type: 'run_metadata', backendRunId: text(data.run_id) }, at)
        break
      case 'deep_research_progress':
        progress(wire.data, at)
        break
      case 'progress':
        if (text(data.event_type).startsWith('tool_')) tool(data, 'root', at)
        else if (
          ['reasoning_summary', 'agent_start', 'agent_complete', 'agent_error'].includes(
            text(data.event_type),
          )
        )
          push(
            {
              type: 'reasoning_summary',
              text: text(data.message),
            },
            at,
          )
        else if (
          data.event_type === 'usage' &&
          numeric(data.input_tokens) !== undefined &&
          numeric(data.output_tokens) !== undefined
        )
          push(
            {
              type: 'usage_updated',
              tokens: Number(data.input_tokens) + Number(data.output_tokens),
              inputTokens: data.input_tokens,
              outputTokens: data.output_tokens,
              cachedInputTokens: numeric(data.cached_input_tokens),
            },
            at,
          )
        break
      case 'sources':
        source(wire.data, 'root', at)
        break
      case 'usage':
        if (numeric(data.input_tokens) !== undefined && numeric(data.output_tokens) !== undefined)
          push(
            {
              type: 'usage_updated',
              tokens: Number(data.input_tokens) + Number(data.output_tokens),
              inputTokens: data.input_tokens,
              outputTokens: data.output_tokens,
              cachedInputTokens: numeric(data.cached_input_tokens),
            },
            at,
          )
        break
      case 'token':
        push({ type: 'report_delta', text: text(wire.data, text(data.content)) }, at)
        break
      case 'deep_research_cancelled':
        push({ type: 'run_cancelled', acknowledged: true }, at)
        break
      case 'chat_complete':
        push({ type: 'run_completed' }, at)
        break
      case 'deep_research_complete':
        if (typeof data.final_report === 'string')
          push({ type: 'report_snapshot', text: data.final_report, reportKind: 'research' }, at)
        if (data.status === 'completed') push({ type: 'run_completed' }, at)
        else if (data.status === 'rejected') push({ type: 'run_cancelled', acknowledged: true }, at)
        else
          push(
            {
              type: 'run_failed',
              error: 'Research ended without a complete report. Received evidence is preserved.',
            },
            at,
          )
        break
      case 'error':
        push({ type: 'run_failed', error: text(data.message, 'Research failed.') }, at)
        break
      case 'status':
      case 'deep_research_update':
        break
      default:
        throw new Error('Unsupported research event: ' + wire.type)
    }
  }
}
export async function requestResearch(
  path: '/chat/stream' | '/deep-research/approve',
  body: Record<string, unknown>,
  onEvent: (event: unknown) => void,
  signal: AbortSignal,
) {
  const response = await fetch(getApiUrl(path), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
    signal,
  })
  await readSSE(response, onEvent, signal)
}
export async function resumeResearch(
  replayUrl: string,
  cursor: string | undefined,
  onEvent: (event: unknown) => void,
  signal: AbortSignal,
) {
  const target = new URL(replayUrl, location.origin),
    api = new URL(getApiUrl('/'), location.origin)
  if (target.origin !== api.origin)
    throw new Error('The replay endpoint must belong to the configured research API.')
  if (cursor) target.searchParams.set('after', cursor)
  const response = await fetch(target, {
    headers: getAuthHeaders(cursor ? { 'Last-Event-ID': cursor } : {}),
    signal,
  })
  await readSSE(response, onEvent, signal)
}
