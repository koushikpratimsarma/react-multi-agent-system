const agentNames = {
  arxiv_agent: 'Academic research', deep_research_agent: 'Deep research',
  news_agent: 'News research', research_agent: 'Research',
  supervisor_agent: 'Coordinator', web_agent: 'Web research', synthesis_agent: 'Report writing',
}

const toolNames = {
  arxiv_search: 'Academic search', exa_news_search: 'News search',
  tavily_web_search: 'Web search', crawl_html_page: 'Read webpage', extract_pdf_text: 'Read PDF',
}

export function toMillis(value) {
  if (value == null || value === '') return null
  const result = typeof value === 'number' ? value : Date.parse(value)
  return Number.isFinite(result) ? result : null
}

export function formatDuration(milliseconds) {
  if (milliseconds == null || milliseconds < 0) return ''
  const seconds = Math.round(milliseconds / 1000)
  if (seconds < 1) return '<1s'
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`
}

export function getSources(sources = []) {
  const unique = new Map()
  for (const item of sources) {
    const source = item?.source
    if (!source?.url) continue
    try {
      const url = new URL(source.url)
      if (!['http:', 'https:'].includes(url.protocol)) continue
      url.hash = ''
      if (unique.has(url.href)) continue
      unique.set(url.href, {
        ...source, url: url.href, domain: url.hostname.replace(/^www\./, ''),
        source_type: source.source_type || item.source_type || 'web',
      })
    } catch { /* Skip records without a usable source URL. */ }
  }
  return [...unique.values()]
}

export function researchEvents(progress = []) {
  return progress.flatMap((item) => {
    const common = {
      occurred_at: item.occurred_at || item.timestamp, agent: 'deep_research_agent',
      instance_id: item.question_id, tool_call_id: item.tool_call_id,
    }
    if (item.event === 'planning_started') return [{ ...common, event_type: 'agent_start', task: 'Create a research plan' }]
    if (item.event === 'planning_completed') return [{ ...common, event_type: 'agent_complete' }]
    if (item.event === 'planning_failed') return [{ ...common, event_type: 'agent_error', message: item.message }]
    if (item.event === 'research_question_started') return [{ ...common, event_type: 'agent_start', agent: 'research_agent', display_name: `Question ${item.current_question}`, task: item.question }]
    if (item.event === 'research_question_retrying') return [{ ...common, event_type: 'agent_retry', agent: 'research_agent', message: item.message }]
    if (['research_question_completed', 'research_question_failed'].includes(item.event)) return [{
      ...common, agent: 'research_agent', result: item.answer, message: item.message,
      event_type: item.event === 'research_question_failed' ? 'agent_error' : 'agent_complete',
    }]
    if (item.event === 'tool_started') return [{ ...common, event_type: 'tool_start', tool: item.tool_name, input: item.tool_input }]
    if (item.event === 'tool_completed') return [{ ...common, event_type: item.status === 'error' ? 'tool_error' : 'tool_complete', tool: item.tool_name, result_summary: item.result_summary }]
    if (item.event === 'synthesis_started') return [{ ...common, event_type: 'agent_start', agent: 'synthesis_agent', task: 'Write the final report' }]
    if (item.event === 'synthesis_completed') return [{ ...common, event_type: 'agent_complete', agent: 'synthesis_agent' }]
    return []
  })
}

export function buildSteps(events = []) {
  const steps = []
  const agents = new Map()
  const tools = new Map()

  for (const event of events) {
    if (!event || typeof event !== 'object') continue
    const at = toMillis(event.occurred_at || event.receivedAt || event.timestamp)
    const agent = event.agent || 'research_agent'
    const scope = event.instance_id || agent
    const title = event.display_name || agentNames[agent] || agent.replace(/_agent$/, '').replaceAll('_', ' ')

    if (event.event_type === 'agent_retry') {
      const step = agents.get(scope)?.at(-1)
      if (step) { step.state = 'retrying'; step.detail = event.message || 'Retrying request' }
      continue
    }
    if (event.event_type === 'agent_start') {
      const previous = agents.get(scope)?.at(-1)
      if (previous?.state === 'retrying') { previous.state = 'running'; continue }
      const step = {
        id: `agent-${steps.length}`, kind: 'agent', agent, title,
        input: event.task, state: 'running', startedAt: at,
      }
      steps.push(step)
      const active = agents.get(scope) || []
      active.push(step)
      agents.set(scope, active)
      continue
    }
    if (['agent_complete', 'agent_error'].includes(event.event_type)) {
      let step = agents.get(scope)?.pop()
      if (!step) {
        step = { id: `agent-${steps.length}`, kind: 'agent', agent, title }
        steps.push(step)
      }
      step.state = event.event_type === 'agent_error' ? 'failed' : event.message === 'Stopped by you' ? 'stopped' : 'complete'
      step.completedAt = at
      step.result = event.result
      step.detail = step.state === 'failed' ? event.message || 'Request failed' : undefined
      continue
    }

    if (!['tool_start', 'tool_progress', 'tool_complete', 'tool_error'].includes(event.event_type)) continue
    const tool = event.tool || 'research_tool'
    const key = `${scope}:${event.tool_call_id || tool}`
    const active = tools.get(key) || []
    let step = active[0]
    if (event.event_type === 'tool_start' || !step) {
      step = {
        id: `tool-${steps.length}`, kind: 'tool', tool, agent,
        parentId: agents.get(scope)?.at(-1)?.id,
        title: toolNames[tool] || tool.replaceAll('_', ' '),
        input: event.input || event.tool_input, state: 'running',
        startedAt: event.event_type === 'tool_start' ? at : null,
      }
      steps.push(step)
      active.push(step)
      tools.set(key, active)
    }
    if (event.event_type === 'tool_progress') step.detail = event.message
    if (['tool_complete', 'tool_error'].includes(event.event_type)) {
      step.state = event.event_type === 'tool_error' ? 'failed' : 'complete'
      step.completedAt = at
      step.result = event.result_summary
      step.resultCount = event.result_count
      step.detail = step.state === 'failed' ? event.message || 'Search failed' : undefined
      active.shift()
    }
  }
  return steps
}

export function getRunState(steps, isStreaming) {
  if (isStreaming) return 'running'
  if (steps.some((step) => step.state === 'failed')) return 'failed'
  if (steps.some((step) => ['running', 'retrying', 'stopped'].includes(step.state))) return 'stopped'
  return 'complete'
}

export function getRunDuration(steps, isStreaming, now) {
  const starts = steps.map((step) => step.startedAt).filter((at) => at != null)
  if (!starts.length) return null
  const ends = isStreaming ? [now] : steps.map((step) => step.completedAt).filter((at) => at != null)
  if (!ends.length) return null
  return Math.max(0, Math.max(...ends) - Math.min(...starts))
}
