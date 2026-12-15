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

it('restores uploaded files on their original user message without repeating them on follow-ups', () => {
  const attachments = [{ id: '705a0fc7-75ab-4dd4-b837-875e18c8fc02', filename: 'evidence.pdf' }]
  const turns = conversationTurns(
    [
      { role: 'user', content: 'Summarize this file', attachments },
      { role: 'assistant', content: 'Summary.' },
      { role: 'user', content: 'What are its limitations?', attachments: [] },
    ],
    'Saved chat',
  )
  expect(turns[0].attachments).toEqual(attachments)
  expect(turns[1].attachments).toBeUndefined()
})
