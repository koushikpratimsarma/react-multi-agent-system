
function ResearchPlanCard({ plan, onApprove, onReject, status }) {
  if (!plan) return null

  return (
    <div className="mt-4 rounded-xl border border-gray-700 bg-gray-900 p-4">
      <div className="mb-4">
        <h3 className="text-base font-semibold text-white">
          Deep Research Plan
        </h3>

        <p className="mt-1 text-xs text-yellow-400">
          {status === 'awaiting_approval'
            ? 'Awaiting approval'
            : status}
        </p>
      </div>

      <div className="space-y-4">
        <div>
          <h4 className="mb-1 text-sm font-semibold text-gray-300">
            Research Topic
          </h4>
          <p className="text-sm text-gray-400">
            {plan.research_topic}
          </p>
        </div>

        <div>
          <h4 className="mb-1 text-sm font-semibold text-gray-300">
            Objective
          </h4>
          <p className="text-sm text-gray-400">
            {plan.objective}
          </p>
        </div>

        <div>
          <h4 className="mb-2 text-sm font-semibold text-gray-300">
            Research Questions
          </h4>

          <ol className="list-decimal space-y-2 pl-5 text-sm text-gray-400">
            {plan.research_questions?.map((question, index) => (
              <li key={index}>{question}</li>
            ))}
          </ol>
        </div>
      </div>

      {status === 'awaiting_approval' && (
        <div className="mt-5 flex gap-3 border-t border-gray-700 pt-4">
          <button
            onClick={onApprove}
            className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-500"
          >
            Approve & Start Research
          </button>

          <button
            onClick={onReject}
            className="rounded-lg border border-gray-600 px-5 py-2 text-sm font-medium text-gray-300 hover:bg-gray-800"
          >
            Reject
          </button>
        </div>
      )}
    </div>
  )
}

export default ResearchPlanCard
