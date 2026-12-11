
function ResearchPlanCard({
  plan,
  onApprove,
  onReject,
  status,
  researchProgress = [],
}) {
  if (!plan) return null

  const statusConfig = {
    awaiting_approval: {
      label: 'Awaiting your approval',
      style: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20',
    },
    processing: {
      label: 'Preparing research',
      style: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    },
    researching: {
      label: 'Research in progress',
      style: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    },
    rejecting: {
      label: 'Rejecting plan',
      style: 'bg-gray-500/10 text-gray-400 border-gray-500/20',
    },
    completed: {
      label: 'Research completed',
      style: 'bg-green-500/10 text-green-400 border-green-500/20',
    },
    rejected: {
      label: 'Research rejected',
      style: 'bg-gray-500/10 text-gray-400 border-gray-500/20',
    },
    error: {
      label: 'Research failed',
      style: 'bg-red-500/10 text-red-400 border-red-500/20',
    },
  }

  const currentStatus = statusConfig[status] || {
    label: status || 'Research plan',
    style: 'bg-gray-500/10 text-gray-400 border-gray-500/20',
  }

  const isAwaitingApproval = status === 'awaiting_approval'
  const isRunning = ['processing', 'researching'].includes(status)

  const questions = Array.isArray(plan.research_questions)
    ? plan.research_questions
    : []

  // Extract actual workflow events.
  const events = Array.isArray(researchProgress)
    ? researchProgress
    : []

  const questionStarted = events.filter(
    (item) => item.event === 'research_question_started'
  )

  const questionCompleted = events.filter(
    (item) => item.event === 'research_question_completed'
  )

  const completedCount = questionCompleted.length

  const latestQuestion = [...questionStarted].reverse()[0]

  const latestTool = [...events].reverse().find(
    (item) =>
      item.event === 'tool_started' ||
      item.event === 'tool_completed'
  )

  const synthesisStarted = events.some(
    (item) => item.event === 'synthesis_started'
  )

  const synthesisCompleted = events.some(
    (item) => item.event === 'synthesis_completed'
  )

  const progressPercentage = questions.length
    ? Math.round((completedCount / questions.length) * 100)
    : 0

  const getEventLabel = (event) => {
    switch (event) {
      case 'research_question_started':
        return 'Researching question'

      case 'research_question_completed':
        return 'Research question completed'

      case 'tool_started':
        return `Using ${eventDataToolName(event)}`

      case 'tool_completed':
        return `${eventDataToolName(event)} completed`

      case 'synthesis_started':
        return 'Generating final report'

      case 'synthesis_completed':
        return 'Final report generated'

      default:
        return event || 'Agent activity'
    }
  }

  function eventDataToolName(event) {
    return event.tool_name || 'Research tool'
  }

  const getEventStyle = (event) => {
    if (
      event === 'research_question_completed' ||
      event === 'tool_completed' ||
      event === 'synthesis_completed'
    ) {
      return 'text-green-400'
    }

    if (
      event === 'research_question_started' ||
      event === 'tool_started' ||
      event === 'synthesis_started'
    ) {
      return 'text-blue-400'
    }

    return 'text-gray-400'
  }

  return (
    <div className="mt-5 overflow-hidden rounded-xl border border-gray-700/80 bg-gray-900">

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-700/70 px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-lg">🔎</span>
            <h3 className="text-base font-semibold text-white">
              Deep Research Plan
            </h3>
          </div>

          <p className="mt-1 text-xs text-gray-500">
            Review the research approach before execution.
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${currentStatus.style}`}
        >
          {isRunning && (
            <span className="h-2 w-2 animate-pulse rounded-full bg-current" />
          )}
          {currentStatus.label}
        </span>
      </div>

      <div className="space-y-5 p-5">

        {/* Research Topic */}
        <section>
          {/* <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
            Research Topic
          </h4>

          <p className="text-sm font-medium leading-6 text-white">
            {plan.research_topic || 'Untitled research topic'}
          </p> */}
        </section>

        {/* Objective */}
        {plan.objective && (
          <section>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
              Research Objective
            </h4>

            <p className="text-sm leading-6 text-gray-300">
              {plan.objective}
            </p>
          </section>
        )}

        {/* Research Questions */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Research Questions
            </h4>

            <span className="rounded-md bg-gray-800 px-2 py-1 text-xs text-gray-400">
              {questions.length} questions
            </span>
          </div>

          <div className="space-y-3">
            {questions.map((question, index) => {
              const isCompleted = questionCompleted.some(
                (item) => item.current_question === index + 1
              )

              const isCurrent =
                latestQuestion?.current_question === index + 1 &&
                !isCompleted

              return (
                <div
                  key={index}
                  className={`flex gap-3 rounded-lg p-3 ${
                    isCurrent
                      ? 'border border-blue-500/30 bg-blue-500/5'
                      : 'bg-gray-800/60'
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold ${
                      isCompleted
                        ? 'bg-green-500/15 text-green-400'
                        : isCurrent
                          ? 'bg-blue-500/15 text-blue-400'
                          : 'bg-gray-700 text-gray-300'
                    }`}
                  >
                    {isCompleted ? '✓' : index + 1}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-6 text-gray-300">
                      {String(question).replace(/^\s*\d+[\.\)]\s*/, '')}
                    </p>

                    {isCurrent && (
                      <p className="mt-1 text-xs text-blue-400">
                        Currently researching...
                      </p>
                    )}

                    {isCompleted && (
                      <p className="mt-1 text-xs text-green-400">
                        Completed
                      </p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* Live Research Progress */}
        {events.length > 0 && (
          <section className="border-t border-gray-700/70 pt-5">

            <div className="mb-4 flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                Live Research Activity
              </h4>

              <span className="text-xs text-gray-400">
                {completedCount}/{questions.length} completed
              </span>
            </div>

            {/* Progress bar */}
            <div className="mb-5 h-1.5 overflow-hidden rounded-full bg-gray-700">
              <div
                className="h-full rounded-full bg-blue-500 transition-all duration-500"
                style={{ width: `${progressPercentage}%` }}
              />
            </div>

            {/* Current activity */}
            {latestQuestion && (
              <div className="mb-4 rounded-lg border border-blue-500/20 bg-blue-500/5 p-3">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-blue-400" />
                  <span className="text-xs font-medium text-blue-400">
                    Question {latestQuestion.current_question} of{' '}
                    {latestQuestion.total_questions}
                  </span>
                </div>

                <p className="mt-2 text-sm leading-6 text-gray-300">
                  {latestQuestion.question}
                </p>
              </div>
            )}

            {/* Latest tool */}
            {latestTool && isRunning && (
              <div className="mb-4 flex items-start gap-3 rounded-lg bg-gray-800/60 p-3">
                <span className="text-lg">⚙️</span>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-white">
                    {latestTool.tool_name || 'Research tool'}
                  </p>

                  <p className="mt-1 text-xs text-gray-400">
                    {latestTool.event === 'tool_started'
                      ? 'Executing tool...'
                      : 'Tool execution completed'}
                  </p>

                  {latestTool.tool_input && (
                    <p className="mt-2 break-words text-xs text-gray-500">
                      {JSON.stringify(latestTool.tool_input)}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Synthesis */}
            {synthesisStarted && (
              <div className="mb-4 flex items-center gap-3 rounded-lg bg-gray-800/60 p-3">
                <span className="text-lg">📝</span>

                <div>
                  <p className="text-sm font-medium text-white">
                    Final Report Synthesis
                  </p>

                  <p className="mt-1 text-xs text-gray-400">
                    {synthesisCompleted
                      ? 'Report generation completed'
                      : 'Generating the final research report...'}
                  </p>
                </div>

                {synthesisCompleted ? (
                  <span className="ml-auto text-green-400">✓</span>
                ) : (
                  <span className="ml-auto h-3 w-3 animate-spin rounded-full border-2 border-blue-400/30 border-t-blue-400" />
                )}
              </div>
            )}

            {/* Activity history */}
            <details className="group">
              <summary className="cursor-pointer text-xs font-medium text-gray-400 hover:text-gray-200">
                View activity history ({events.length} events)
              </summary>

              <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                {[...events].reverse().map((item, index) => (
                  <div
                    key={`${item.timestamp || ''}-${index}`}
                    className="flex items-start gap-3 rounded-md bg-gray-800/40 px-3 py-2"
                  >
                    <span className={`mt-0.5 text-xs ${getEventStyle(item.event)}`}>
                      ●
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-gray-300">
                        {getEventLabel(item.event)}
                      </p>

                      {item.question && (
                        <p className="mt-1 text-xs text-gray-500">
                          {item.question}
                        </p>
                      )}

                      {item.result_summary && (
                        <p className="mt-1 break-words text-xs text-gray-500">
                          {item.result_summary}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </details>

          </section>
        )}
      </div>

      {/* Running State */}
      {isRunning && events.length === 0 && (
        <div className="flex items-center gap-3 border-t border-gray-700/70 bg-blue-500/5 px-5 py-4">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-blue-400/30 border-t-blue-400" />

          <p className="text-sm text-blue-300">
            Preparing research execution...
          </p>
        </div>
      )}

      {/* Approval Actions */}
      {isAwaitingApproval && (
        <div className="flex flex-wrap items-center gap-3 border-t border-gray-700/70 px-5 py-4">
          <button
            onClick={onApprove}
            className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 focus:ring-offset-gray-900"
          >
            Approve & Start Research
          </button>

          <button
            onClick={onReject}
            className="rounded-lg border border-gray-600 px-4 py-2.5 text-sm font-medium text-gray-300 transition hover:border-gray-500 hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2 focus:ring-offset-gray-900"
          >
            Reject Plan
          </button>
        </div>
      )}

      {/* Completed State */}
      {status === 'completed' && (
        <div className="border-t border-gray-700/70 px-5 py-3">
          <p className="text-sm text-green-400">
            The research plan has been completed successfully.
          </p>
        </div>
      )}

      {/* Rejected State */}
      {status === 'rejected' && (
        <div className="border-t border-gray-700/70 px-5 py-3">
          <p className="text-sm text-gray-400">
            Research was not started because the plan was rejected.
          </p>
        </div>
      )}

      {/* Error State */}
      {status === 'error' && (
        <div className="border-t border-gray-700/70 px-5 py-3">
          <p className="text-sm text-red-400">
            Research execution failed. Please try again.
          </p>
        </div>
      )}
    </div>
  )
}

export default ResearchPlanCard
