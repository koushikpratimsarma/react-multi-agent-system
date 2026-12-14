import { describe, expect, it } from 'vitest'
import { createAdapter, readSSE } from './transport'
import { emptyRun, reduceBatch, type RunEvent } from './model'
describe('backend SSE compatibility', () => {
  it('tracks understanding separately from plan generation', () => {
    const events: RunEvent[] = []
    const adapt = createAdapter('r', (event) => events.push(event))
    adapt({ type: 'deep_research_progress', data: { event: 'planning_started' } })
    expect(reduceBatch(emptyRun('r'), events).planningStage).toBe('understanding')
    adapt({ type: 'deep_research_progress', data: { event: 'plan_generation_started' } })
    expect(reduceBatch(emptyRun('r'), events).planningStage).toBe('generating')
    expect(events.filter((event) => event.type === 'reasoning_summary')).toHaveLength(0)
  })

  it('distinguishes a completed greeting from a final deep research report', () => {
    const greetingEvents: RunEvent[] = []
    const greeting = createAdapter('greeting', (event) => greetingEvents.push(event))
    greeting({ type: 'token', data: 'Hello! What would you like to explore?' })
    greeting({ type: 'chat_complete', data: {} })
    const chat = reduceBatch(emptyRun('greeting'), greetingEvents)
    expect(chat.status).toBe('completed')
    expect(chat.reportKind).not.toBe('research')

    const researchEvents: RunEvent[] = []
    createAdapter('research', (event) => researchEvents.push(event))({
      type: 'deep_research_complete',
      data: { status: 'completed', final_report: '# Final research findings' },
    })
    const research = reduceBatch(emptyRun('research'), researchEvents)
    expect(research.status).toBe('completed')
    expect(research.reportKind).toBe('research')
  })

  it('projects real chat usage, brief work updates and explicit completion', () => {
    const events: RunEvent[] = []
    const adapt = createAdapter('chat', (event) => events.push(event))
    adapt({
      type: 'progress',
      data: {
        event_type: 'agent_start',
        agent: 'web_agent',
        task: 'Guwahati weather',
        message: 'Checking weather',
      },
    })
    adapt({
      type: 'usage',
      data: { input_tokens: 26000, output_tokens: 836, cached_input_tokens: 17000 },
    })
    adapt({ type: 'chat_complete', data: {} })
    const state = reduceBatch(emptyRun('chat'), events)
    expect(state.status).toBe('completed')
    expect(state.usage).toEqual({ inputTokens: 26000, outputTokens: 836, cachedInputTokens: 17000 })
    expect(state.tokens).toBe(26836)
    expect(state.summaries[0].text).toBe('Checking weather')
  })
  it('does not invent usage when a backend sends only ordinary answer tokens', () => {
    const events: RunEvent[] = []
    createAdapter('chat', (event) => events.push(event))({ type: 'token', data: 'Hello' })
    expect(reduceBatch(emptyRun('chat'), events).usage).toBeUndefined()
  })
  it('correlates outer workflow and custom tool lifecycle into one call', () => {
    const events: RunEvent[] = [],
      adapt = createAdapter('r', (event) => events.push(event))
    const progress = (data: unknown) => adapt({ type: 'deep_research_progress', data })
    progress({
      event: 'tool_started',
      tool_call_id: 'call-1',
      tool_name: 'tavily_web_search',
      tool_input: { query: 'heat' },
      question_id: 'q',
    })
    progress({
      event: 'agent_progress',
      question_id: 'q',
      data: { event_type: 'tool_start', tool: 'tavily_web_search', input: { query: 'heat' } },
    })
    progress({
      event: 'agent_progress',
      question_id: 'q',
      data: {
        event_type: 'tool_complete',
        tool: 'tavily_web_search',
        result_count: 5,
        result_summary: 'Results',
      },
    })
    progress({
      event: 'tool_completed',
      question_id: 'q',
      tool_call_id: 'call-1',
      tool_name: 'tavily_web_search',
      result_summary: 'Final output',
    })
    const state = reduceBatch(emptyRun('r'), events)
    expect(Object.keys(state.tools)).toEqual(['call-1'])
    expect(state.tools['call-1'].resultCount).toBe(5)
    expect(state.tools['call-1'].status).toBe('success')
  })
  it('preserves a custom failure even when the outer tool returns an error string as success', () => {
    const events: RunEvent[] = [],
      adapt = createAdapter('r', (event) => events.push(event))
    for (const data of [
      { event: 'tool_started', tool_call_id: 'call', tool_name: 'crawl_html_page' },
      {
        event: 'agent_progress',
        data: { event_type: 'tool_error', tool: 'crawl_html_page', message: 'HTTP 403 blocked' },
      },
      {
        event: 'tool_completed',
        tool_call_id: 'call',
        tool_name: 'crawl_html_page',
        status: 'completed',
        result_summary: 'HTTP 403 blocked',
      },
    ])
      adapt({ type: 'deep_research_progress', data })
    expect(reduceBatch(emptyRun('r'), events).tools.call.status).toBe('error')
  })
  it('parses multiline SSE and CRLF split across arbitrary byte chunks', async () => {
    const encoder = new TextEncoder()
    const parts = [
      'id: e1\r',
      '\ndata: {"type":\r',
      '\ndata: "test"}\r',
      '\n\r',
      '\n: heartbeat\n\n',
    ]
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of parts) controller.enqueue(encoder.encode(part))
        controller.close()
      },
    })
    const received: unknown[] = []
    await readSSE(
      new Response(stream),
      (data, id) => received.push({ data, id }),
      new AbortController().signal,
    )
    expect(received).toEqual([{ data: { type: 'test' }, id: 'e1' }])
  })
  it('does not swallow exceptions from consumers as parse warnings', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"type":"test"}\n\n'))
        controller.close()
      },
    })
    await expect(
      readSSE(
        new Response(stream),
        () => {
          throw new Error('Consumer failure')
        },
        new AbortController().signal,
      ),
    ).rejects.toThrow('Consumer failure')
  })
})
