
import { useEffect, useState } from 'react'
import ActivityTrace from '../agents/ActivityTrace'
import SourcesPanel from '../agents/SourcesPanel'
import MarkdownRenderer from '../markdown/MarkdownRenderer'
import CopyResponse from './CopyResponse'
import ResearchPlanCard from './ResearchPlanCard'
import ResearchLivePanel from './ResearchLivePanel'

function ChatMessage({ msg, onResearchApproval, onResearchSteering, isStreaming = false }) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const isAssistant = msg.role === 'assistant'
  const isUser = msg.role === 'user'

  useEffect(() => {
    if (!isStreaming || !msg.startedAt) return undefined
    const updateElapsed = () => setElapsedSeconds(Math.floor((Date.now() - msg.startedAt) / 1000))
    updateElapsed()
    const timer = window.setInterval(updateElapsed, 1000)
    return () => window.clearInterval(timer)
  }, [isStreaming, msg.startedAt])

  return (
    <div
      className={`flex w-full gap-3 ${
        isUser ? 'justify-end' : 'justify-start'
      }`}
    >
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
            <div className="user-bubble rounded-2xl rounded-tr-sm bg-blue-600 px-5 py-3 text-sm leading-6 text-white">
            <p className="whitespace-pre-wrap break-words">
              {msg.content}
            </p>
          </div>
        )}

        {/* Assistant Message */}
        {isAssistant && (
          <div className="min-w-0 space-y-4">

            <ResearchLivePanel status={msg.researchStatus} progress={msg.researchProgress || []} streams={msg.questionStreams || {}} />

            {/* Agent Activity */}
            {(msg.activity?.length > 0 || msg.researchProgress?.length > 0) && (
              <ActivityTrace
                activity={msg.activity || []}
                researchProgress={msg.researchProgress || []}
                sources={msg.sources || []}
                startedAt={msg.startedAt}
                isStreaming={isStreaming || ['processing', 'researching'].includes(msg.researchStatus)}
              />
            )}

            {/* Assistant Response */}
            {msg.content && (
              <div className="assistant-response rounded-2xl rounded-tl-sm px-5 py-4 text-sm leading-7 text-gray-200">
                <div className="answer-meta mb-3 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[.1em] text-gray-500">
                  <span>Assistant</span>
                  {isStreaming && <span className="answer-live ml-auto inline-flex items-center gap-1.5 normal-case tracking-normal"><span className="live-shimmer h-1.5 w-1.5 rounded-full" /> Generating · {elapsedSeconds}s</span>}
                </div>
                <MarkdownRenderer content={msg.content} />
              </div>
            )}

            {/* Thinking Indicator */}
            {!msg.content &&
              !msg.researchPlan &&
              !msg.finalReport &&
              !msg.activity?.length &&
              !msg.researchProgress?.length && (
                <div className="initial-status flex items-center gap-3 px-1 py-3 text-sm text-gray-500" role="status" aria-live="polite">
                  <span className="live-shimmer h-2 w-2 rounded-full" />
                  {msg.researchStatus === 'planning' ? 'Building the research plan' : msg.activity?.length ? 'Preparing your answer' : (msg.streamPhase || 'Connecting to research')}{isStreaming ? ` · ${elapsedSeconds}s` : ''}
                </div>
              )}

            {/* Deep Research Plan */}
            {msg.researchPlan && (
              <ResearchPlanCard
                plan={msg.researchPlan}
                status={msg.researchStatus}
                researchProgress={msg.researchProgress || []}
                onApprove={(plan) => onResearchApproval(msg, true, plan)}
                onReject={() => onResearchApproval(msg, false)}
                onRetry={(question) => onResearchSteering(msg, question)}
              />
            )}

            {/* Retrieved Sources */}
            {msg.sources?.length > 0 && !msg.activity?.length && !msg.researchProgress?.length && (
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
                      {msg.researchStatus === 'completed' ? ((msg.researchProgress || []).some((event) => event.event === 'research_question_failed') ? 'Completed with failed tasks' : 'Completed') : 'Generating'}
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
