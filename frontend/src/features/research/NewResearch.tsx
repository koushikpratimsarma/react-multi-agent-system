import { Sparkles } from 'lucide-react'
import { AGENT_NAME } from './branding'
type Props = {
  conversationMode: 'chat' | 'research'
}
export function NewResearch({ conversationMode }: Props) {
  const chat = conversationMode === 'chat'
  return (
    <div className="empty-state">
      {!chat && (
        <span className="hero-symbol">
          <Sparkles size={27} />
        </span>
      )}
      {chat ? (
        <h1>How can I help?</h1>
      ) : (
        <>
          <h1 className="research-title">
            <span className="research-greeting">Meet</span>{' '}
            <span className="research-name">{AGENT_NAME}</span>
          </h1>
          <h2 className="research-tagline">Curiosity in Clarity out</h2>
        </>
      )}
      <p className={chat ? undefined : 'research-description'}>
        {chat
          ? 'Ask anything, or choose Deep research for a thorough investigation.'
          : 'Your intelligent research companion. Ask complex questions, explore multiple perspectives, follow the evidence, and uncover answers that go deeper.'}
      </p>
    </div>
  )
}
