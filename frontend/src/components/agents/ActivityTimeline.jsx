
import { useState } from 'react'
import {
  CheckCircle2,
  XCircle,
  LoaderCircle,
  Bot,
  Newspaper,
  Globe,
  BookOpen,
  GraduationCap,
  ChevronDown,
  ChevronRight,
  Activity,
} from 'lucide-react'

function ActivityTimeline({ activity = [], task = '' }) {
  const [isExpanded, setIsExpanded] = useState(true)

  if (!activity.length) return null

  const formatName = (name = '') =>
    name
      .replace(/_agent$/, '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (char) => char.toUpperCase())

  const formatTask = (value) => {
    if (!value) return ''

    if (typeof value !== 'string') {
      return String(value)
    }

    try {
      const parsed = JSON.parse(value)

      if (Array.isArray(parsed) && parsed.length > 0) {
        const lastMessage = parsed[parsed.length - 1]

        if (typeof lastMessage === 'string') return lastMessage

        return lastMessage.content || value
      }

      if (parsed && typeof parsed === 'object') {
        return parsed.content || value
      }
    } catch {
      // Keep the original task text.
    }

    return value
  }

  const executions = []
  const activeAgents = new Map()
  let executionId = 0

  const getActiveAgent = (agentName) => {
    const stack = activeAgents.get(agentName)
    return stack?.[stack.length - 1]
  }

  activity.forEach((event) => {
    const agentName = event.agent

    if (event.event_type === 'agent_start') {
      const parent = getActiveAgent(event.parent_agent)

      const execution = {
        id: executionId++,
        agent: agentName || 'unknown_agent',
        task: formatTask(event.task),
        status: 'Running',
        tools: [],
        children: [],
      }

      if (parent) {
        parent.children.push(execution)
      } else {
        executions.push(execution)
      }

      const stack = activeAgents.get(agentName) || []
      stack.push(execution)
      activeAgents.set(agentName, stack)

      return
    }

    const currentExecution = getActiveAgent(agentName)

    if (!currentExecution) return

    if (
      [
        'tool_start',
        'tool_progress',
        'tool_complete',
        'tool_error',
      ].includes(event.event_type)
    ) {
      let toolRun = currentExecution.tools
        .slice()
        .reverse()
        .find(
          (tool) =>
            tool.name === event.tool &&
            tool.status === 'Running'
        )

      if (event.event_type === 'tool_start' || !toolRun) {
        toolRun = {
          id: executionId++,
          name: event.tool || 'Unknown Tool',
          status: 'Running',
          events: [],
        }

        currentExecution.tools.push(toolRun)
      }

      let label = event.message

      if (event.event_type === 'tool_start') {
        label = 'Started'
      } else if (event.event_type === 'tool_complete') {
        label =
          event.result_count !== undefined
            ? `Completed · ${event.result_count} results`
            : event.message || 'Completed'

        toolRun.status = 'Completed'
      } else if (event.event_type === 'tool_error') {
        label = event.message || 'Tool execution failed'
        toolRun.status = 'Failed'
      } else {
        label = event.message || 'Working...'
      }

      toolRun.events.push(label)
      return
    }

    if (event.event_type === 'agent_complete') {
      currentExecution.status = 'Completed'
    }

    if (event.event_type === 'agent_error') {
      currentExecution.status = 'Failed'
    }

    if (
      event.event_type === 'agent_complete' ||
      event.event_type === 'agent_error'
    ) {
      const stack = activeAgents.get(agentName) || []
      stack.pop()

      if (stack.length === 0) {
        activeAgents.delete(agentName)
      }
    }
  })

  const countExecutions = (items) =>
    items.reduce(
      (total, item) =>
        total + 1 + countExecutions(item.children),
      0
    )

  const hasRunningExecution = (items) =>
    items.some(
      (item) =>
        item.status === 'Running' ||
        item.tools.some((tool) => tool.status === 'Running') ||
        hasRunningExecution(item.children)
    )

  const totalAgents = countExecutions(executions)
  const isRunning = hasRunningExecution(executions)

  const getAgentIcon = (agent) => {
    const iconProps = { size: 16 }

    switch (agent) {
      case 'supervisor_agent':
        return <Bot {...iconProps} className="text-gray-400" />

      case 'news_agent':
        return <Newspaper {...iconProps} className="text-blue-400" />

      case 'web_agent':
        return <Globe {...iconProps} className="text-cyan-400" />

      case 'research_agent':
      case 'deep_research_agent':
        return <BookOpen {...iconProps} className="text-purple-400" />

      case 'arxiv_agent':
        return <GraduationCap {...iconProps} className="text-purple-400" />

      default:
        return <Bot {...iconProps} className="text-gray-400" />
    }
  }

  const StatusIndicator = ({ status }) => {
    if (status === 'Completed') {
      return (
        <span className="flex items-center gap-1.5 text-xs text-green-400">
          <CheckCircle2 size={14} />
          Completed
        </span>
      )
    }

    if (status === 'Failed') {
      return (
        <span className="flex items-center gap-1.5 text-xs text-red-400">
          <XCircle size={14} />
          Failed
        </span>
      )
    }

    return (
      <span className="flex items-center gap-1.5 text-xs text-blue-400">
        <LoaderCircle size={14} className="animate-spin" />
        Running
      </span>
    )
  }

  const renderExecution = (execution) => (
    <div
      key={execution.id}
      className="relative rounded-lg border border-gray-700/80 bg-gray-800/40 p-3"
    >
      {/* Agent Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {getAgentIcon(execution.agent)}

          <span className="truncate text-sm font-medium text-gray-200">
            {formatName(execution.agent)}
          </span>
        </div>

        <StatusIndicator status={execution.status} />
      </div>

      {/* Agent Task */}
      {execution.task && (
        <p className="mt-2 break-words text-xs leading-5 text-gray-400">
          {execution.task}
        </p>
      )}

      {/* Tool Executions */}
      {execution.tools.length > 0 && (
        <div className="mt-3 space-y-2 border-l border-gray-700 pl-3">
          {execution.tools.map((tool) => (
            <div
              key={tool.id}
              className="rounded-lg border border-gray-700/70 bg-gray-900/70 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-gray-300">
                  {formatName(tool.name)}
                </span>

                <StatusIndicator status={tool.status} />
              </div>

              {tool.events.map((label, index) => (
                <div
                  key={index}
                  className="mt-2 flex items-start gap-2"
                >
                  {index === tool.events.length - 1 &&
                  tool.status === 'Running' ? (
                    <LoaderCircle
                      size={13}
                      className="mt-0.5 shrink-0 animate-spin text-blue-400"
                    />
                  ) : tool.status === 'Failed' &&
                    index === tool.events.length - 1 ? (
                    <XCircle
                      size={13}
                      className="mt-0.5 shrink-0 text-red-400"
                    />
                  ) : (
                    <CheckCircle2
                      size={13}
                      className="mt-0.5 shrink-0 text-green-400"
                    />
                  )}

                  <span className="break-words text-xs leading-5 text-gray-400">
                    {label}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Nested Agents */}
      {execution.children.length > 0 && (
        <div className="ml-2 mt-3 space-y-2 border-l-2 border-gray-700 pl-3">
          {execution.children.map(renderExecution)}
        </div>
      )}
    </div>
  )

  return (
    <div className="activity-card animate-fade-up mb-4 overflow-hidden rounded-xl border border-gray-700/80 bg-gray-900/70">
      {/* Timeline Header */}
      <button
        type="button"
        onClick={() => setIsExpanded((previous) => !previous)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-gray-800/60"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/10">
            <Activity size={17} className="text-blue-400" />
          </div>

          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-200">
              Research activity
            </p>

            <p className="text-xs text-gray-500">
              {totalAgents} agent{totalAgents !== 1 ? 's' : ''}
              {' · '}
              {isRunning ? 'In progress' : 'Complete'}
            </p>
          </div>

          {isRunning && (
            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-blue-400" />
          )}
        </div>

        {isExpanded ? (
          <ChevronDown size={18} className="shrink-0 text-gray-400" />
        ) : (
          <ChevronRight size={18} className="shrink-0 text-gray-400" />
        )}
      </button>

      {/* Expanded Timeline */}
      {isExpanded && (
        <div className="border-t border-gray-700/70 p-4">
          {/* {task && (
            <div className="mb-4 rounded-lg bg-gray-800/60 p-3">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-gray-500">
                User Request
              </p>

              <p className="break-words text-sm leading-6 text-gray-300">
                {formatTask(task)}
              </p>
            </div>
          )} */}

          <div className="mb-3 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Live execution
            </p>

            <span className="text-xs text-gray-500">
              {isRunning ? 'Streaming updates' : 'Run complete'}
            </span>
          </div>

          <div className="space-y-2">
            {executions.map(renderExecution)}
          </div>
        </div>
      )}
    </div>
  )
}

export default ActivityTimeline
