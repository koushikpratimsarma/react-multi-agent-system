import {
  CheckCircle2,
  XCircle,
  LoaderCircle,
  Bot,
  Newspaper,
  Globe,
  BookOpen,
  GraduationCap,
} from 'lucide-react'

function ActivityTimeline({ activity = [], task = '' }) {
  if (!activity.length) return null

  const formatName = (name = '') =>
    name
      .replace(/_agent$/, '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (char) => char.toUpperCase())

  const formatTask = (task) => {
    if (!task) return ''

    if (typeof task !== 'string') {
      return String(task)
    }

    try {
      const parsed = JSON.parse(task)

      if (Array.isArray(parsed) && parsed.length > 0) {
        const lastMessage = parsed[parsed.length - 1]

        if (typeof lastMessage === 'string') {
          return lastMessage
        }

        return lastMessage.content || task
      }

      if (parsed && typeof parsed === 'object') {
        return parsed.content || task
      }
    } catch {
      // Task is already a normal text string.
    }

    return task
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
        agent: agentName,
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
      event.event_type === 'tool_start' ||
      event.event_type === 'tool_progress' ||
      event.event_type === 'tool_complete' ||
      event.event_type === 'tool_error'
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
        label = event.result_count !== undefined
          ? `Completed · ${event.result_count} results`
          : event.message || 'Completed'

        toolRun.status = 'Completed'
      } else if (event.event_type === 'tool_error') {
        label = event.message || 'Failed'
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

  const renderExecution = (execution) => (
    <div
      key={execution.id}
      className="rounded-lg border border-gray-700 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-medium text-gray-200">
          {execution.agent === 'supervisor_agent' && (
            <Bot size={16} className="text-gray-400" />
          )}

          {execution.agent === 'news_agent' && (
            <Newspaper size={16} className="text-blue-400" />
          )}

          {execution.agent === 'web_agent' && (
            <Globe size={16} className="text-blue-400" />
          )}

          {execution.agent === 'research_agent' && (
            <BookOpen size={16} className="text-purple-400" />
          )}

          {execution.agent === 'arxiv_agent' && (
            <GraduationCap size={16} className="text-purple-400" />
          )}

          {execution.agent === 'deep_research_agent' && (
            <BookOpen size={16} className="text-purple-400" />
          )}

          {formatName(execution.agent)}
        </span>

        <span
          className={`flex items-center gap-1.5 text-xs ${
            execution.status === 'Completed'
              ? 'text-green-400'
              : execution.status === 'Failed'
                ? 'text-red-400'
                : 'text-yellow-400'
          }`}
        >
          {execution.status === 'Completed' && (
            <CheckCircle2 size={16} />
          )}

          {execution.status === 'Failed' && (
            <XCircle size={16} />
          )}

          {execution.status === 'Running' && (
            <LoaderCircle size={16} className="animate-spin" />
          )}

          {execution.status}
        </span>
      </div>

      {execution.task && (
        <p className="mt-2 text-sm text-gray-400">
          {execution.task}
        </p>
      )}

      {execution.tools.length > 0 && (
        <div className="mt-3 space-y-2 pl-3">
          {execution.tools.map((tool) => (
            <div
              key={tool.id}
              className="rounded-lg border border-gray-700 bg-gray-800/60 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-gray-300">
                  {formatName(tool.name)}
                </span>

                <span
                  className={`flex items-center gap-1.5 text-xs ${
                    tool.status === 'Completed'
                      ? 'text-green-400'
                      : tool.status === 'Failed'
                        ? 'text-red-400'
                        : 'text-yellow-400'
                  }`}
                >
                  {tool.status === 'Completed' && (
                    <CheckCircle2 size={14} />
                  )}

                  {tool.status === 'Failed' && (
                    <XCircle size={14} />
                  )}

                  {tool.status === 'Running' && (
                    <LoaderCircle size={14} className="animate-spin" />
                  )}

                  {tool.status}
                </span>
              </div>

              {tool.events.map((label, index) => (
                <div
                  key={index}
                  className="ml-2 mt-2 flex items-center gap-2"
                >
                  {tool.status === 'Completed' ? (
                    <CheckCircle2 size={13} className="text-green-400 shrink-0" />
                  ) : tool.status === 'Failed' && index === tool.events.length - 1 ? (
                    <XCircle size={13} className="text-red-400 shrink-0" />
                  ) : tool.status === 'Running' && index === tool.events.length - 1 ? (
                    <LoaderCircle size={13} className="text-yellow-400 shrink-0 animate-spin" />
                  ) : (
                    <CheckCircle2 size={13} className="text-green-400 shrink-0" />
                  )}

                  <span className="text-xs text-gray-400">
                    {label}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {execution.children.length > 0 && (
        <div className="ml-2 mt-3 space-y-3 border-l-2 border-gray-700 pl-4">
          {execution.children.map(renderExecution)}
        </div>
      )}
    </div>
  )

  return (
    <div className="mb-3 rounded-lg border border-gray-700 p-3">
      <p className="mb-3 text-sm font-semibold text-gray-300">
        Agent Execution Trace
      </p>

      <div className="mb-3 flex items-center gap-2 font-medium text-gray-200">
        <Bot size={18} className="text-gray-400" />
        Supervisor Agent
      </div>

      {task && (
        <p className="mb-3 ml-6 text-sm text-gray-400">
          Task: {task}
        </p>
      )}

      <div className="space-y-2 pl-3">
        {executions.map(renderExecution)}
      </div>
    </div>
  )
}
export default ActivityTimeline