import { useMemo, useState } from 'react'
import { Check, ChevronDown, ChevronRight, CircleAlert, LoaderCircle, Search } from 'lucide-react'

const agents = {
  arxiv_agent: 'Academic search',
  deep_research_agent: 'Deep research',
  news_agent: 'News search',
  research_agent: 'Research',
  supervisor_agent: 'Coordinator',
  web_agent: 'Web agent',
  synthesis_agent: 'Report synthesis',
}

const tools = {
  arxiv_search: 'Search academic papers',
  exa_news_search: 'Search recent news',
  tavily_web_search: 'Search web sources',
  crawl_html_page: 'Read source page',
  extract_pdf_text: 'Read PDF',
}

const toMillis = (value) => {
  if (!value) return null
  const millis = typeof value === 'number' ? value : Date.parse(value)
  return Number.isFinite(millis) ? millis : null
}

function formatDuration(milliseconds) {
  if (milliseconds == null || milliseconds < 0) return ''
  if (milliseconds < 1000) return `${milliseconds} ms`
  return `${(milliseconds / 1000).toFixed(1)} s`
}

function buildSteps(activity) {
  const steps = []
  const runningAgents = new Map()
  const runningTools = new Map()

  activity.forEach((event) => {
    const at = toMillis(event.occurred_at || event.receivedAt || event.timestamp)
    const agent = event.agent || 'research_agent'
    const agentName = event.display_name || agents[agent] || agent.replace(/_agent$/, '').replaceAll('_', ' ')
    const agentKey = event.instance_id || agent

    if (event.event_type === 'agent_retry') {
      const step = (runningAgents.get(agentKey) || []).at(-1)
      if (step) { step.state = 'retrying'; step.detail = event.message || 'Retrying' }
      return
    }

    if (event.event_type === 'agent_start') {
      const previous = (runningAgents.get(agentKey) || []).at(-1)
      if (previous?.state === 'retrying') { previous.state = 'running'; previous.detail = 'Retrying'; return }
      const step = {
        id: `agent-${agent}-${steps.length}`,
        kind: 'agent',
        title: agentName,
        detail: agent === 'supervisor_agent' ? 'Selecting a research path' : 'Started',
        state: 'running',
        startedAt: at,
        input: event.task,
      }
      steps.push(step)
      const stack = runningAgents.get(agentKey) || []
      stack.push(step)
      runningAgents.set(agentKey, stack)
      return
    }

    if (event.event_type === 'agent_complete' || event.event_type === 'agent_error') {
      const stack = runningAgents.get(agentKey) || []
      let step = stack.pop()
      if (!step && event.event_type === 'agent_error') {
        step = {
          id: `agent-${agent}-${steps.length}`,
          kind: 'agent',
          title: agentName,
          state: 'failed',
          startedAt: at,
        }
        steps.push(step)
      }
      if (step) {
        step.state = event.event_type === 'agent_error' ? 'failed' : 'complete'
        step.detail = step.state === 'failed' ? (event.message || 'Failed') : (event.message || 'Complete')
        step.completedAt = at
        step.result = event.result || ''
      }
      return
    }

    if (!['tool_start', 'tool_progress', 'tool_complete', 'tool_error'].includes(event.event_type)) return

    const toolName = event.tool || 'research_tool'
    const key = `${agentKey}:${event.tool_call_id || toolName}`
    const stack = runningTools.get(key) || []
    let step = stack[stack.length - 1]

    if (event.event_type === 'tool_start' || !step || step.state !== 'running') {
      step = {
        id: `tool-${key}-${steps.length}`,
        kind: 'tool',
        title: tools[toolName] || `Run ${toolName.replaceAll('_', ' ')}`,
        agent: agentName,
        input: event.input || event.tool_input,
        detail: event.message || '',
        state: 'running',
        startedAt: at,
      }
      steps.push(step)
      stack.push(step)
      runningTools.set(key, stack)
    } else if (event.event_type === 'tool_progress') {
      step.detail = event.message || step.detail
    }

    if (event.event_type === 'tool_complete' || event.event_type === 'tool_error') {
      step.state = event.event_type === 'tool_error' ? 'failed' : 'complete'
      step.completedAt = at
      step.result = event.result_summary || ''
      step.detail = step.state === 'failed'
        ? (event.message || 'Failed')
        : event.result_count == null
          ? 'Complete'
          : `${event.result_count} results`
      stack.pop()
    }
  })

  return steps
}

function ActivityTrace({ activity = [], researchProgress = [], sources = [], isStreaming = false }) {
  const [expanded, setExpanded] = useState(false)
  const steps = useMemo(() => {
    const researchEvents = researchProgress.flatMap((item) => {
      const common = { occurred_at: item.occurred_at || item.timestamp, agent: 'deep_research_agent', instance_id: item.question_id, tool_call_id: item.tool_call_id }
      if (item.event === 'planning_started') return [{ ...common, event_type: 'agent_start', task: 'Create a research plan' }]
      if (item.event === 'planning_completed') return [{ ...common, event_type: 'agent_complete' }]
      if (item.event === 'research_question_started') return [{ ...common, event_type: 'agent_start', agent: 'research_agent', display_name: `Research agent · Q${item.current_question}`, task: item.question }]
      if (item.event === 'research_question_retrying') return [{ ...common, event_type: 'agent_retry', agent: 'research_agent', message: item.message }]
      if (item.event === 'research_question_completed' || item.event === 'research_question_failed') return [{ ...common, event_type: item.event === 'research_question_failed' ? 'agent_error' : 'agent_complete', agent: 'research_agent', result: item.answer, message: item.message }]
      if (item.event === 'tool_started') return [{ ...common, event_type: 'tool_start', display_name: `Question ${item.current_question}`, tool: item.tool_name, input: item.tool_input }]
      if (item.event === 'tool_completed') return [{ ...common, event_type: item.status === 'error' ? 'tool_error' : 'tool_complete', display_name: `Question ${item.current_question}`, tool: item.tool_name, result_summary: item.result_summary }]
      if (item.event === 'synthesis_started') return [{ ...common, event_type: 'agent_start', agent: 'synthesis_agent', task: 'Write the final report' }]
      if (item.event === 'synthesis_completed') return [{ ...common, event_type: 'agent_complete', agent: 'synthesis_agent' }]
      return []
    })
    return buildSteps([...activity, ...researchEvents])
  }, [activity, researchProgress])
  if (!steps.length) return null

  const currentStep = [...steps].reverse().find((step) => step.state === 'running' || step.state === 'retrying')
  const completed = steps.filter((step) => step.state === 'complete').length
  const failed = steps.filter((step) => step.state === 'failed').length
  const stopped = activity.some((event) => event.message === 'Stopped by you')
  const visible = expanded ? steps : steps.slice(-5)
  const summary = currentStep && isStreaming
    ? currentStep.kind === 'agent' && currentStep.title === 'Coordinator' && steps.some((step) => step.kind !== 'agent' && step.state === 'complete')
      ? 'Coordinating findings'
      : currentStep.title
    : isStreaming
      ? 'Finishing response'
      : failed
        ? `${failed} step${failed === 1 ? '' : 's'} failed`
        : stopped || currentStep
          ? 'Stopped'
          : 'Research complete'

  return (
    <section className="activity-trace" aria-label="Research activity">
      <header className="activity-trace-header">
        <span className="activity-trace-icon"><Search size={15} /></span>
        <div className="activity-trace-summary">
          <span className="activity-trace-title">Research activity</span>
          <span className="activity-trace-current" aria-live="polite">{summary}</span>
        </div>
        <div className="activity-trace-metrics">
          {sources.length > 0 && <span>{sources.length} source{sources.length === 1 ? '' : 's'}</span>}

          <span className={`activity-trace-indicator ${isStreaming ? 'running' : ''}`}>
            {isStreaming ? <><LoaderCircle size={13} className="animate-spin" /> Live</> : <><Check size={13} /> {completed} steps</>}
          </span>
        </div>
      </header>

      <ol className="activity-trace-steps">
        {visible.map((step) => {
          const Icon = step.state === 'complete' ? Check : step.state === 'failed' ? CircleAlert : step.state === 'running' || step.state === 'retrying' ? LoaderCircle : Search
          const duration = step.completedAt && step.startedAt
            ? formatDuration(step.completedAt - step.startedAt)
            : ''
          return (
            <li className={`activity-trace-step ${step.kind} ${step.state}`} key={step.id}>
              <span className="activity-trace-step-icon"><Icon size={13} className={['running', 'retrying'].includes(step.state) && isStreaming ? 'animate-spin' : ''} /></span>
              <details className="activity-trace-step-body">
                <summary>
                  <span className="activity-trace-step-name">{step.title}</span>
                  {step.agent && <span className="activity-trace-step-agent">{step.agent}</span>}
                  <span className="activity-trace-step-info">{step.state === 'running' && !isStreaming ? 'Interrupted' : step.detail}{duration && ` · ${duration}`}</span>
                  {(step.input || step.result) && <ChevronDown size={13} />}
                </summary>
                {(step.input || step.result) && <div className="activity-trace-step-content">
                  {step.input && <div><span>Input</span><pre>{typeof step.input === 'string' ? step.input : JSON.stringify(step.input, null, 2)}</pre></div>}
                  {step.result && <div><span>{step.kind === 'tool' ? 'Result excerpt' : 'Agent result'}</span><pre>{typeof step.result === 'string' ? step.result : JSON.stringify(step.result, null, 2)}</pre></div>}
                </div>}
              </details>
            </li>
          )
        })}
      </ol>

      {steps.length > 5 && (
        <button className="activity-trace-toggle" type="button" onClick={() => setExpanded((value) => !value)}>
          {expanded ? <>Show recent steps <ChevronDown size={13} /></> : <>Show all {steps.length} steps <ChevronRight size={13} /></>}
        </button>
      )}
    </section>
  )
}

export default ActivityTrace
