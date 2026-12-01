
import ActivityTimeline from '../agents/ActivityTimeline'
import SourcesPanel from '../agents/SourcesPanel'
import MarkdownRenderer from '../markdown/MarkdownRenderer'
import CopyResponse from './CopyResponse'
import ResearchPlanCard from './ResearchPlanCard'
function ChatMessage({ msg, onResearchApproval }) {
  return (
    <div
      className={`flex gap-3 ${
        msg.role === 'user'
          ? 'justify-end'
          : 'justify-start'
      }`}
    >
      {/* Assistant Avatar */}
      {msg.role === 'assistant' && (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold">
          AI
        </div>
      )}

      {/* Message Content */}
      
      <div className="max-w-[80%]">
        <div
          className={`rounded-2xl px-5 py-3 text-sm leading-6 ${
            msg.role === 'user'
              ? 'bg-blue-600 text-white'
              : 'bg-gray-800 text-gray-200'
          }`}
        >
          {/* Agent Activity */}
          {msg.role === 'assistant' && msg.activity?.length > 0 && (
            <ActivityTimeline
              activity={msg.activity}
              task={msg.userQuery}
            />
          )}

          {/* Retrieved Sources */}
          {msg.role === 'assistant' && (
            <SourcesPanel sources={msg.sources} />
          )}

          {/* Message Text */}
          {msg.content ? (
            msg.role === 'assistant' ? (
              <MarkdownRenderer content={msg.content} />
            ) : (
              msg.content
            )
          ) : !msg.researchPlan ? (
            <span className="text-gray-400 animate-pulse">
              Thinking...
            </span>
          ) : null}

          {/* Deep Research Plan */}
          {msg.role === 'assistant' && msg.researchPlan && (
            <ResearchPlanCard
              plan={msg.researchPlan}
              status={msg.researchStatus}
              onApprove={() => onResearchApproval(msg, true)}
              onReject={() => onResearchApproval(msg, false)}
            />
          )}
        </div>

  {/* Copy Assistant Response */}
  {msg.role === 'assistant' && msg.content && (
    <CopyResponse content={msg.content} />
  )}
</div>


      {/* User Avatar */}
      {msg.role === 'user' && (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-700 text-xs font-bold">
          U
        </div>
      )}
    </div>
  )
}

export default ChatMessage
