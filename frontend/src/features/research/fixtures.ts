import { eventSchema, type RunEvent } from './model'
export const demoQuery = 'How are cities adapting to extreme heat, and which strategies work best?'
export function mockEvents(runId: string, cancel = false): RunEvent[] {
  const start = Date.now()
  let seq = 0
  const event = (seconds: number, data: Record<string, unknown>) =>
    eventSchema.parse({ id: runId + ':' + ++seq, runId, seq, at: start + seconds * 1000, ...data })
  const events = [
    event(0, { type: 'run_started', query: demoQuery }),
    event(1, { type: 'phase_changed', phase: 'Planning' }),
    event(3, {
      type: 'plan_created',
      items: [
        { id: 'q1', text: 'Compare urban cooling strategies and their evidence' },
        { id: 'q2', text: 'Understand costs, trade-offs, and local conditions' },
        { id: 'q3', text: 'Identify practical recommendations and evidence gaps' },
      ],
    }),
    event(5, { type: 'plan_item_updated', itemId: 'q1', status: 'running' }),
    event(6, { type: 'phase_changed', phase: 'Searching' }),
    event(7, {
      type: 'tool_call_started',
      callId: 'search-1',
      name: 'web_search',
      summary: 'Searching: “urban heat adaptation evidence”',
      input: { query: 'urban heat adaptation evidence', max_results: 5 },
      group: 'search-batch-1',
    }),
    event(7, {
      type: 'tool_call_started',
      callId: 'search-2',
      name: 'web_search',
      summary: 'Searching: “cool roofs and city trees trade-offs”',
      input: { query: 'cool roofs and city trees trade-offs' },
      group: 'search-batch-1',
    }),
    event(18, {
      type: 'source_found',
      source: {
        id: 'epa',
        title: 'Heat Island Reduction Strategies',
        url: 'https://www.epa.gov/heatislands/heat-island-cooling-strategies',
        snippet:
          'Illustrative fixture excerpt: communities can use trees, vegetation, green roofs, cool roofs, and cool pavements to reduce heat island effects.',
        assessment: 'Mock primary source',
        toolId: 'search-1',
      },
    }),
    event(20, {
      type: 'source_found',
      source: {
        id: 'who',
        title: 'Heat and health',
        url: 'https://www.who.int/news-room/fact-sheets/detail/climate-change-heat-and-health',
        snippet:
          'Illustrative fixture excerpt: heat exposure can affect health and requires coordinated prevention and response.',
        toolId: 'search-2',
        assessment: 'Mock primary source',
      },
    }),
    event(23, {
      type: 'tool_call_finished',
      callId: 'search-1',
      resultCount: 5,
      output: 'Located guidance on trees, vegetation, cool roofs and pavements.',
    }),
    event(25, {
      type: 'tool_call_finished',
      callId: 'search-2',
      resultCount: 4,
      output: 'Located public-health guidance and adaptation considerations.',
    }),
    event(27, { type: 'phase_changed', phase: 'Reading' }),
    event(28, {
      type: 'tool_call_started',
      callId: 'fetch-1',
      name: 'fetch_url',
      summary: 'Reading EPA cooling strategies',
      input: { url: 'https://www.epa.gov/heatislands/heat-island-cooling-strategies' },
    }),
    event(37, {
      type: 'tool_call_failed',
      callId: 'fetch-1',
      error: 'HTTP 429 · Source rate limit. Retry 2 of 3 scheduled.',
      retrying: true,
    }),
    event(42, {
      type: 'tool_call_progress',
      callId: 'fetch-1',
      status: 'retrying',
      message: 'Retry 2 of 3 · Waiting for the source to accept requests',
    }),
    event(48, {
      type: 'tool_call_progress',
      callId: 'fetch-1',
      status: 'running',
      message: 'Retry 2 of 3 · Reading the original page',
    }),
    event(60, {
      type: 'tool_call_finished',
      callId: 'fetch-1',
      httpStatus: 200,
      output:
        'Illustrative fixture excerpt: urban vegetation provides shade; reflective materials reduce absorbed sunlight. Performance depends on local conditions.',
    }),
    event(62, { type: 'plan_item_updated', itemId: 'q1', status: 'success' }),
    event(65, { type: 'plan_item_updated', itemId: 'q2', status: 'running' }),
    event(68, { type: 'phase_changed', phase: 'Analyzing' }),
    event(70, {
      type: 'reasoning_summary',
      text: 'Comparing cooling benefits with maintenance needs and water use. Evidence varies by climate and neighborhood.',
    }),
    event(83, { type: 'plan_item_updated', itemId: 'q2', status: 'success' }),
    event(85, { type: 'plan_item_updated', itemId: 'q3', status: 'running' }),
    event(97, {
      type: 'reasoning_summary',
      text: 'The sources cover different outcomes: surface cooling and health protection. Keeping these distinctions visible in the report.',
    }),
    event(110, { type: 'phase_changed', phase: 'Synthesizing' }),
    event(117, { type: 'plan_item_updated', itemId: 'q3', status: 'success' }),
    event(120, { type: 'phase_changed', phase: 'Writing' }),
    event(122, {
      type: 'citation_added',
      number: 1,
      sourceId: 'epa',
      passage:
        'Illustrative fixture passage: communities can use trees, vegetation, green roofs, cool roofs, and cool pavements to reduce heat island effects.',
    }),
    event(123, {
      type: 'citation_added',
      number: 2,
      sourceId: 'who',
      passage:
        'Illustrative fixture passage: heat exposure can affect health and requires coordinated prevention and response.',
    }),
  ]
  const report =
    '# A cooler city starts with a layered approach\n\n> Demonstration report. This fixture illustrates the interface; its passages are not verified quotations.\n\n## What the evidence suggests\n\n**Combine shade, reflective surfaces, and heat-health planning.** No single measure addresses every form of heat exposure. Vegetation and changes to roofs and pavements provide complementary options. [1]\n\nPublic-health measures should accompany changes to the built environment, with particular attention to people most exposed to heat. [2]\n\n## Strategies at a glance\n\n| Strategy | Contribution | Trade-off to investigate |\n| --- | --- | --- |\n| Trees and vegetation | Shade and local cooling | Water, space, and maintenance |\n| Cool roofs | Reduced solar absorption | Local climate and roof condition |\n| Heat-health planning | Protection during extreme events | Access, communication, and coordination |\n\n## A practical path forward\n\n1. Map where heat and vulnerability overlap.\n2. Evaluate complementary measures for local conditions.\n3. Track exposure and health outcomes over time.\n\n## Evidence gaps\n\nThis demonstration does not quantify comparative cost-effectiveness. Local measurements and implementation costs are needed before choosing a strategy. [1][2]\n'
  const chunks = report.match(/[\s\S]{1,70}/g) ?? []
  chunks.forEach((text, i) =>
    events.push(event(125 + (i * 50) / chunks.length, { type: 'report_delta', text })),
  )
  events.push(event(180, { type: 'run_completed' }))
  if (!cancel) return events
  const subset = events.filter((e) => e.at < start + 145000)
  subset.push(event(145, { type: 'run_cancelled', acknowledged: true }))
  return subset
}
export async function replayMock(
  events: RunEvent[],
  emit: (event: RunEvent) => void,
  signal: AbortSignal,
  speed = 1,
) {
  let previous = events[0]?.at ?? 0
  for (const event of events) {
    signal.throwIfAborted()
    const delay = Math.max(0, (event.at - previous) / speed)
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer)
        reject(new DOMException('Stopped', 'AbortError'))
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort)
        resolve()
      }, delay)
      signal.addEventListener('abort', abort, { once: true })
    })
    signal.throwIfAborted()
    emit(event)
    previous = event.at
  }
}
