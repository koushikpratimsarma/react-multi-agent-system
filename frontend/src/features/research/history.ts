import type { MessageAttachment } from '../attachments/model'

export type SavedMessage = {
  role: string
  content: string
  agent_name?: string | null
  activity?: unknown[]
  sources?: unknown[]
  attachments?: MessageAttachment[]
}
export type SavedTurn = { query: string; report?: SavedMessage; attachments?: MessageAttachment[] }

/** Keep unanswered turns and exclude internal subagent messages. */
export function conversationTurns(messages: SavedMessage[], fallback: string): SavedTurn[] {
  const turns: SavedTurn[] = []
  for (const message of messages) {
    if (message.role === 'user')
      turns.push({
        query: message.content,
        ...(message.attachments?.length ? { attachments: message.attachments } : {}),
      })
    else if (
      message.role === 'assistant' &&
      (!message.agent_name ||
        ['supervisor_agent', 'deep_research_report'].includes(message.agent_name))
    ) {
      if (!turns.length) turns.push({ query: fallback })
      turns[turns.length - 1].report = message
    }
  }
  return turns
}
