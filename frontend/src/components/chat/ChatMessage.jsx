
import ActivityTimeline from '../agents/ActivityTimeline'
import SourcesPanel from '../agents/SourcesPanel'
import MarkdownRenderer from '../markdown/MarkdownRenderer'
import CopyResponse from './CopyResponse'
import ResearchPlanCard from './ResearchPlanCard'

function ChatMessage({ msg, onResearchApproval }) {
  const isAssistant = msg.role === 'assistant'
  const isUser = msg.role === 'user'

  return (
    <div
      className={`flex w-full gap-3 ${
        isUser ? 'justify-end' : 'justify-start'
      }`}
    >
      {/* Assistant Avatar */}
      {isAssistant && (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
          AI
        </div>
      )}

      {/* Message Content */}
      <div
        className={
          isAssistant
            ? 'min-w-0 max-w-full flex-1'
            : 'min-w-0 max-w-[80%]'
        }
      >
        {/* User Message */}
        {isUser && (
          <div className="rounded-2xl rounded-tr-sm bg-blue-600 px-5 py-3 text-sm leading-6 text-white">
            <p className="whitespace-pre-wrap break-words">
              {msg.content}
            </p>
          </div>
        )}

        {/* Assistant Message */}
        {isAssistant && (
          <div className="min-w-0 space-y-4">

            {/* Agent Activity */}
            {msg.activity?.length > 0 && (
              <ActivityTimeline
                activity={msg.activity}
                task={msg.userQuery}
              />
            )}

            {/* Assistant Response */}
            {msg.content && (
              <div className="rounded-2xl rounded-tl-sm bg-gray-800 px-5 py-4 text-sm leading-7 text-gray-200">
                <MarkdownRenderer content={msg.content} />
              </div>
            )}

            {/* Thinking Indicator */}
            {!msg.content &&
              !msg.researchPlan &&
              !msg.finalReport && (
                <div className="flex items-center gap-2 px-2 py-3 text-sm text-gray-400">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-blue-400" />
                  Thinking...
                </div>
              )}

            {/* Deep Research Plan */}
            {msg.researchPlan && (
              <ResearchPlanCard
                plan={msg.researchPlan}
                status={msg.researchStatus}
                researchProgress={msg.researchProgress || []}
                onApprove={() => onResearchApproval(msg, true)}
                onReject={() => onResearchApproval(msg, false)}
              />
            )}

            {/* Retrieved Sources */}
            {msg.sources?.length > 0 && (
              <SourcesPanel sources={msg.sources} />
            )}

            {/* Final Research Report */}
            {msg.finalReport && (
              <div>
                <div className="overflow-hidden rounded-xl border border-gray-700 bg-gray-900">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700 px-5 py-4">
                    <div>
                      <h3 className="text-base font-semibold text-white">
                        Final Research Report
                      </h3>
                      <p className="mt-1 text-xs text-gray-500">
                        Research findings and analysis
                      </p>
                    </div>

                    <span className="rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1 text-xs font-medium text-green-400">
                      Completed
                    </span>
                  </div>

                  <div className="px-5 py-4">
                    <MarkdownRenderer content={msg.finalReport} />
                  </div>
                </div>

                {/* Copy Deep Research Report */}
                <CopyResponse content={msg.finalReport} />
              </div>
            )}
          </div>
        )}
      </div>

      {/* User Avatar */}
      {isUser && (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-700 text-xs font-bold text-white">
          U
        </div>
      )}
    </div>
  )
}

export default ChatMessage
