import type { FormEvent, RefObject } from 'react'
import { FileText, Globe, Layers3, Play, ShieldCheck, Sparkles } from 'lucide-react'
import { demoQuery } from './fixtures'
type Props = {
  conversationMode: 'chat' | 'research'
  query: string
  setQuery: (value: string) => void
  submit: (event: FormEvent) => void
  textarea: RefObject<HTMLTextAreaElement | null>
  mock: boolean
  speed: number
  setSpeed: (value: number) => void
  scenario: string
  setScenario: (value: string) => void
}
export function NewResearch({
  conversationMode,
  query,
  setQuery,
  submit,
  textarea,
  mock,
  speed,
  setSpeed,
  scenario,
  setScenario,
}: Props) {
  const chat = conversationMode === 'chat'
  return (
    <div className="empty-state">
      {!chat && (
        <span className="hero-symbol">
          <Sparkles size={27} />
        </span>
      )}
      {!chat && <p className="eyebrow">A LITTLE CURIOSITY. A CLEARER PICTURE.</p>}
      <h1>
        {chat ? (
          'How can I help?'
        ) : (
          <>
            Go deeper.
            <br />
            See the whole story.
          </>
        )}
      </h1>
      <p>
        {chat ? (
          'Ask anything, or choose Deep research for a thorough investigation.'
        ) : (
          <>
            Follow every search, inspect the evidence, <br className="desktop-break" />
            and get an answer you can trace back to its sources.
          </>
        )}
      </p>
      <form className="query-composer" onSubmit={submit}>
        <label className="sr-only" htmlFor="research-query">
          {chat ? 'Message' : 'Research question'}
        </label>
        <textarea
          id="research-query"
          ref={textarea}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={chat ? 'Ask anything…' : 'What would you like to understand?'}
          required
          rows={3}
          maxLength={4000}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="composer-footer">
          <span>
            <Layers3 size={14} /> {chat ? 'Chat' : 'Deep research'}
          </span>
          <button className="primary" type="submit" disabled={!query.trim()}>
            <Play size={13} />
            {chat ? 'Send' : 'Start research'}
          </button>
        </div>
      </form>
      {mock && (
        <div className="mock-controls">
          <label>
            Playback
            <select
              aria-label="Replay speed"
              value={speed}
              onChange={(event) => setSpeed(Number(event.target.value))}
            >
              <option value={1}>1× · 3 minutes</option>
              <option value={10}>10× · 18 seconds</option>
              <option value={30}>30× · 6 seconds</option>
            </select>
          </label>
          <label>
            Scenario
            <select
              aria-label="Replay scenario"
              value={scenario}
              onChange={(event) => setScenario(event.target.value)}
            >
              <option value="complete">Complete report</option>
              <option value="cancel">Cancel during writing</option>
            </select>
          </label>
        </div>
      )}
      <p className="starter-label">A few good places to start</p>
      <div className="example-grid">
        {(chat
          ? [
              {
                icon: Globe,
                label: 'Look something up',
                query: 'What is the current weather in Guwahati?',
              },
              {
                icon: FileText,
                label: 'Write & refine',
                query: 'Help me write a concise project update.',
              },
              {
                icon: Layers3,
                label: 'Understand a concept',
                query: 'Explain retrieval-augmented generation in plain language.',
              },
              {
                icon: ShieldCheck,
                label: 'Make a plan',
                query: 'Help me break a complex task into clear next steps.',
              },
            ]
          : [
              { icon: Globe, label: 'Climate & cities', query: demoQuery },
              {
                icon: Layers3,
                label: 'Technology & trade-offs',
                query:
                  'Compare retrieval-augmented generation and long-context models for enterprise search.',
              },
              {
                icon: ShieldCheck,
                label: 'Policy & implications',
                query:
                  'What are the practical implications of AI regulation for small software teams?',
              },
              {
                icon: FileText,
                label: 'Evidence & context',
                query: 'What does current evidence say about the four-day workweek?',
              },
            ]
        ).map((example) => (
          <button
            className="example-card"
            key={example.label}
            onClick={() => {
              setQuery(example.query)
              textarea.current?.focus()
            }}
          >
            <example.icon size={16} />
            <strong>{example.label}</strong>
            <p>{example.query}</p>
          </button>
        ))}
      </div>
      {!chat && (
        <div className="empty-assurance">
          <ShieldCheck size={14} />
          Real activity. Visible sources. Room for uncertainty.
        </div>
      )}
    </div>
  )
}
