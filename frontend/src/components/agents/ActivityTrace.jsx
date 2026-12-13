import { useEffect, useId, useMemo, useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, CircleAlert, Clock3, FileText, Globe, LoaderCircle, Search, Square } from 'lucide-react'
import MarkdownRenderer from '../markdown/MarkdownRenderer'
import SourcesPanel from './SourcesPanel'
import { buildSteps, formatDuration, getRunDuration, getRunState, getSources, researchEvents } from './activityModel'

const statusLabels = { complete: 'Done', failed: 'Failed', stopped: 'Stopped', running: 'Working', retrying: 'Retrying' }

function StepIcon({ step, live }) {
  if (step.state === 'failed') return <CircleAlert size={14} />
  if (step.state === 'complete') return <Check size={14} />
  if (step.state === 'stopped' || !live) return <Square size={12} />
  return <LoaderCircle size={14} className="animate-spin" />
}

function StepDetails({ step }) {
  const input = step.input
  const request = typeof input === 'string' ? input : input?.query || input?.url
  const parameters = input && typeof input === 'object' && Object.keys(input).some((key) => !['query', 'url'].includes(key))
  if (!request && !parameters && !step.result && !step.detail) return null
  return <details className="research-step-details">
    <summary>View {step.kind === 'agent' ? 'task and notes' : 'details'}<ChevronDown size={12} aria-hidden="true" /></summary>
    <div className="research-step-detail-body">
      {request && <div className="research-step-section"><span className="research-detail-label">{step.kind === 'agent' ? 'Assigned task' : 'Request'}</span><p className="research-step-request">{request}</p></div>}
      {step.detail && step.state === 'failed' && <p className="research-step-error" role="status">{step.detail}</p>}
      {parameters && <details className="research-parameters"><summary>Parameters</summary><pre>{JSON.stringify(input, null, 2)}</pre></details>}
      {step.result && <div className="research-step-section">
        <span className="research-detail-label">{step.kind === 'agent' ? 'Research notes' : 'Tool output excerpt'}</span>
        <div className="research-step-output">
          {typeof step.result === 'string' ? <MarkdownRenderer content={step.result} /> : <pre>{JSON.stringify(step.result, null, 2)}</pre>}
        </div>
      </div>}
    </div>
  </details>
}

function ToolStep({ step, live }) {
  const query = typeof step.input === 'string' ? step.input : step.input?.query || step.input?.url
  const duration = step.startedAt != null && step.completedAt != null ? formatDuration(step.completedAt - step.startedAt) : ''
  const label = !live && ['running', 'retrying'].includes(step.state) ? 'Interrupted' : statusLabels[step.state]
  const Icon = /search/.test(step.tool) ? Search : FileText
  return <li className={`research-tool ${step.state}`}>
    <span className="research-tool-icon"><Icon size={13} aria-hidden="true" /></span>
    <div className="research-tool-body">
      <div className="research-tool-top"><span>{step.title}</span>
        <span className="research-tool-meta">
          {step.resultCount != null && step.state === 'complete' ? `${step.resultCount} results` : label}
          {duration && <><span aria-hidden="true">·</span><span>{duration}</span></>}
        </span>
      </div>
      {query && <p className="research-tool-query" title={query}>{query}</p>}
      <StepDetails step={step} />
    </div>
  </li>
}

function ActivityTrace({ activity = [], researchProgress = [], sources = [], isStreaming = false }) {
  const [expanded, setExpanded] = useState(null)
  const [tab, setTab] = useState('activity')
  const [now, setNow] = useState(Date.now)
  const id = useId()
  function handleTabKey(event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'Home' ? 'activity' : event.key === 'End' ? 'sources' : tab === 'activity' ? 'sources' : 'activity'
    setTab(next)
    document.getElementById(`${id}-${next}-tab`)?.focus()
  }
  useEffect(() => {
    if (!isStreaming) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [isStreaming])
  const steps = useMemo(() => buildSteps([...activity, ...researchEvents(researchProgress)]), [activity, researchProgress])
  const records = useMemo(() => getSources(sources), [sources])
  if (!steps.length) return <SourcesPanel sources={sources} />

  const state = getRunState(steps, isStreaming)
  const open = expanded ?? isStreaming
  const agentSteps = steps.filter((step) => step.kind === 'agent')
  const toolSteps = steps.filter((step) => step.kind === 'tool')
  const agentIds = new Set(agentSteps.map((step) => step.id))
  const ungrouped = toolSteps.filter((step) => !agentIds.has(step.parentId))
  const searchCount = toolSteps.filter((step) => /search/.test(step.tool)).length
  const readCount = toolSteps.filter((step) => ['crawl_html_page', 'extract_pdf_text'].includes(step.tool)).length
  const current = [...steps].reverse().find((step) => ['running', 'retrying'].includes(step.state) && step.agent !== 'supervisor_agent')
  const title = state === 'running' ? current?.title || 'Researching'
    : state === 'failed' ? 'Research needs attention'
      : state === 'stopped' ? 'Research stopped' : 'Research complete'
  const metrics = [
    searchCount ? `${searchCount} search${searchCount === 1 ? '' : 'es'}` : '',
    readCount ? `${readCount} document${readCount === 1 ? '' : 's'} opened` : '',
    records.length ? `${records.length} source${records.length === 1 ? '' : 's'} found` : '',
  ].filter(Boolean)
  const duration = formatDuration(getRunDuration(steps, isStreaming, now))
  const domains = [...new Set(records.map((source) => source.domain))]
  const HeaderIcon = state === 'running' ? LoaderCircle : state === 'failed' ? CircleAlert : state === 'stopped' ? Square : Check

  return <section className={`research-activity ${state}`} aria-label="Research activity">
    <button type="button" className="research-activity-toggle" aria-expanded={open} aria-controls={`${id}-content`} onClick={() => setExpanded(!open)}>
      <span className="research-activity-status"><HeaderIcon size={16} className={state === 'running' ? 'animate-spin' : ''} aria-hidden="true" /></span>
      <span className="research-activity-heading"><span className="research-activity-title" role="status">{title}</span>
        <span className="research-activity-subtitle">{metrics.length ? metrics.join(' · ') : state === 'running' ? 'Gathering information for your answer' : 'View the work behind this response'}</span>
      </span>
      <span className="research-activity-right">{duration && <span className="research-activity-duration" title="Elapsed time; concurrent work is not added together"><Clock3 size={12} aria-hidden="true" />{duration}</span>}
        <span className="research-activity-view">{open ? 'Hide' : 'View activity'}</span>
        <ChevronDown size={15} className={open ? 'is-open' : ''} aria-hidden="true" />
      </span>
    </button>

    {!open && domains.length > 0 && <div className="research-domain-strip">
      <Globe size={12} aria-hidden="true" />
      {domains.slice(0, 3).map((domain) => <span key={domain}>{domain}</span>)}
      <button type="button" onClick={() => { setTab('sources'); setExpanded(true) }}>
        {domains.length > 3 ? `+${domains.length - 3} more` : 'View sources'}<ArrowUpRight size={11} aria-hidden="true" />
      </button>
    </div>}

    {open && <div className="research-activity-content" id={`${id}-content`}>
      <div className="research-activity-tabs" role="tablist" aria-label="Research details" onKeyDown={handleTabKey}>
        <button type="button" id={`${id}-activity-tab`} role="tab" tabIndex={tab === 'activity' ? 0 : -1} aria-selected={tab === 'activity'} aria-controls={`${id}-activity`} onClick={() => setTab('activity')}>Activity<span>{steps.length}</span></button>
        <button type="button" id={`${id}-sources-tab`} role="tab" tabIndex={tab === 'sources' ? 0 : -1} aria-selected={tab === 'sources'} aria-controls={`${id}-sources`} onClick={() => setTab('sources')}>Sources<span>{records.length}</span></button>
      </div>
      {tab === 'activity' ? <div role="tabpanel" id={`${id}-activity`} aria-labelledby={`${id}-activity-tab`} className="research-activity-timeline">
        <ol className="research-agent-list">
          {agentSteps.map((step) => {
            const children = toolSteps.filter((tool) => tool.parentId === step.id)
            const label = !isStreaming && ['running', 'retrying'].includes(step.state) ? 'Interrupted' : statusLabels[step.state]
            const elapsed = step.startedAt != null && step.completedAt != null ? formatDuration(step.completedAt - step.startedAt) : ''
            return <li className={`research-agent ${step.state}`} key={step.id}>
              <span className="research-agent-marker"><StepIcon step={step} live={isStreaming} /></span>
              <div className="research-agent-body">
                <div className="research-agent-top"><span className="research-agent-name">{step.title}</span><span className="research-agent-meta">{label}{elapsed && <span title={step.agent === 'supervisor_agent' ? 'Total coordination time, including delegated work' : 'Elapsed time, including tool calls'}>{elapsed}{step.agent === 'supervisor_agent' ? ' total' : ''}</span>}</span></div>
                <StepDetails step={step} />
                {children.length > 0 && <ol className="research-tool-list">{children.map((tool) => <ToolStep key={tool.id} step={tool} live={isStreaming} />)}</ol>}
              </div>
            </li>
          })}
          {ungrouped.length > 0 && <li className="research-ungrouped"><ol className="research-tool-list">{ungrouped.map((step) => <ToolStep key={step.id} step={step} live={isStreaming} />)}</ol></li>}
        </ol>
      </div> : <div role="tabpanel" id={`${id}-sources`} aria-labelledby={`${id}-sources-tab`} className="research-activity-sources">
        {records.length ? <SourcesPanel sources={sources} embedded /> : <p className="research-empty">Sources will appear here when a search returns links.</p>}
      </div>}
      <div className="research-activity-footnote">Activity shows recorded searches and tool results. Sources found may not all be cited in the answer.</div>
    </div>}
  </section>
}

export default ActivityTrace
