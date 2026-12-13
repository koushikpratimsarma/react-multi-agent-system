import { LoaderCircle } from 'lucide-react'

function ResearchLivePanel({ status, progress = [], streams = {} }) {
  if (!['processing', 'researching'].includes(status)) return null
  const questions = new Map()
  for (const event of progress) {
    if (!event.question_id || !event.event?.startsWith('research_question_')) continue
    questions.set(event.question_id, event)
  }
  const writing = progress.some((event) => event.event === 'synthesis_started')
  const active = [...questions.values()].filter((item) => ['research_question_started', 'research_question_retrying'].includes(item.event))
  const queued = [...questions.values()].filter((item) => item.event === 'research_question_queued').length

  return <section className="research-live" aria-label="Live research">
    <div className="research-live-header">
      <span className="research-live-pulse" />
      <div><strong>{writing ? 'Writing the report' : status === 'processing' ? 'Preparing research' : 'Research in progress'}</strong>
        <p>{writing ? 'The final report will stream here as it is written.' : `${active.length} active${queued ? ` · ${queued} queued` : ''}`}</p></div>
      <span className="research-live-badge">Live</span>
    </div>
    {!writing && active.length > 0 && <div className="research-live-items">
      {active.map((item) => {
        const stream = streams[item.question_id]
        return <div className="research-live-item" key={item.question_id}>
          <div className="research-live-item-top"><LoaderCircle size={13} className="animate-spin" /><span>Question {item.current_question}</span><span>{item.event === 'research_question_retrying' || item.attempt > 1 ? 'Retrying' : 'Researching'}</span></div>
          <p className="research-live-question">{item.question}</p>
          {stream?.text ? <div className="research-live-output"><span>Agent update</span><p>{stream.text}</p></div> : <p className="research-live-wait">{item.event === 'research_question_retrying' ? item.message : 'Waiting for agent text; tool activity appears below.'}</p>}
        </div>
      })}
    </div>}
  </section>
}
export default ResearchLivePanel
