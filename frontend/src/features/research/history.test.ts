import { describe, expect, it } from 'vitest'
import { conversationTurns } from './history'

describe('saved conversation turns', () => {
  it('keeps the latest unanswered question distinct from the previous answer', () => {
    expect(
      conversationTurns(
        [
          { role: 'user', content: 'Research self-evolving agents' },
          { role: 'assistant', content: 'Internal findings', agent_name: 'research_agent' },
          { role: 'assistant', content: 'Earlier agent report', agent_name: 'supervisor_agent' },
          { role: 'user', content: 'Current weather in Delhi' },
        ],
        'Conversation',
      ),
    ).toEqual([
      {
        query: 'Research self-evolving agents',
        report: {
          role: 'assistant',
          content: 'Earlier agent report',
          agent_name: 'supervisor_agent',
        },
      },
      { query: 'Current weather in Delhi' },
    ])
  })
  it('keeps final deep research available in the same history', () => {
    const report = {
      role: 'assistant',
      content: 'Final research',
      agent_name: 'deep_research_report',
    }
    expect(conversationTurns([{ role: 'user', content: 'Research' }, report], 'Saved')).toEqual([
      { query: 'Research', report },
    ])
  })
})
