import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSteps, formatDuration, getRunDuration, getRunState, getSources, researchEvents } from './activityModel.js'

test('repeated searches retain their actual queries and output', () => {
  const steps = buildSteps([
    { event_type: 'agent_start', agent: 'web_agent', occurred_at: 1000 },
    { event_type: 'tool_start', agent: 'web_agent', tool: 'tavily_web_search', input: { query: 'Rangia weather' }, occurred_at: 2000 },
    { event_type: 'tool_complete', agent: 'web_agent', tool: 'tavily_web_search', result_count: 5, result_summary: 'First results', occurred_at: 3000 },
    { event_type: 'tool_start', agent: 'web_agent', tool: 'tavily_web_search', input: { query: 'Rangia hourly forecast' }, occurred_at: 4000 },
    { event_type: 'tool_complete', agent: 'web_agent', tool: 'tavily_web_search', result_count: 3, occurred_at: 5000 },
  ])
  const tools = steps.filter((step) => step.kind === 'tool')
  assert.equal(tools.length, 2)
  assert.equal(tools[0].result, 'First results')
  assert.equal(tools[1].input.query, 'Rangia hourly forecast')
  assert.ok(tools.every((step) => step.parentId === steps[0].id))
})

test('tool call IDs match concurrent results arriving out of order', () => {
  const steps = buildSteps([
    { event_type: 'tool_start', tool: 'search', tool_call_id: 'a', input: { query: 'one' } },
    { event_type: 'tool_start', tool: 'search', tool_call_id: 'b', input: { query: 'two' } },
    { event_type: 'tool_complete', tool: 'search', tool_call_id: 'b', result_summary: 'second' },
    { event_type: 'tool_error', tool: 'search', tool_call_id: 'a', message: 'Rate limited' },
  ])
  assert.equal(steps[0].state, 'failed')
  assert.equal(steps[0].detail, 'Rate limited')
  assert.equal(steps[1].result, 'second')
})

test('concurrent research questions own their tools', () => {
  const steps = buildSteps(researchEvents([
    { event: 'research_question_started', question_id: 'q1', current_question: 1, question: 'One' },
    { event: 'research_question_started', question_id: 'q2', current_question: 2, question: 'Two' },
    { event: 'tool_started', question_id: 'q2', tool_name: 'tavily_web_search' },
    { event: 'tool_started', question_id: 'q1', tool_name: 'arxiv_search' },
    { event: 'tool_completed', question_id: 'q1', tool_name: 'arxiv_search', result_summary: 'papers' },
    { event: 'tool_completed', question_id: 'q2', tool_name: 'tavily_web_search', result_summary: 'web' },
  ]))
  assert.equal(steps[2].parentId, steps[1].id)
  assert.equal(steps[3].parentId, steps[0].id)
  assert.equal(steps[2].result, 'web')
})

test('retry continues the same question row', () => {
  const steps = buildSteps(researchEvents([
    { event: 'research_question_started', question_id: 'q', current_question: 1 },
    { event: 'research_question_retrying', question_id: 'q', message: 'Busy' },
    { event: 'research_question_started', question_id: 'q', current_question: 1 },
    { event: 'research_question_completed', question_id: 'q', answer: 'Findings' },
  ]))
  assert.equal(steps.length, 1)
  assert.equal(steps[0].state, 'complete')
  assert.equal(steps[0].result, 'Findings')
})

test('planning failures close the running planning row', () => {
  const steps = buildSteps(researchEvents([
    { event: 'planning_started' },
    { event: 'planning_failed', message: 'Plan generation timed out' },
  ]))
  assert.equal(steps.length, 1)
  assert.equal(getRunState(steps, false), 'failed')
  assert.equal(steps[0].detail, 'Plan generation timed out')
})

test('sources deduplicate page fragments and preserve source type', () => {
  const sources = getSources([
    { source_type: 'paper', source: { url: 'https://example.org/paper#abstract', title: 'A paper' } },
    { source: { url: 'https://example.org/paper#references' } },
    { source: { url: 'javascript:alert(1)' } },
    { source: { url: 'not a URL' } },
    null,
  ])
  assert.equal(sources.length, 1)
  assert.equal(sources[0].source_type, 'paper')
  assert.equal(sources[0].url, 'https://example.org/paper')
})

test('elapsed duration does not add overlapping agent work', () => {
  const steps = [
    { startedAt: 1000, completedAt: 44000 },
    { startedAt: 2000, completedAt: 36000 },
    { startedAt: 5000, completedAt: 10000 },
  ]
  assert.equal(getRunDuration(steps, false, 0), 43000)
  assert.equal(getRunDuration(steps, true, 51000), 50000)
  assert.equal(formatDuration(43000), '43s')
  assert.equal(formatDuration(64000), '1m 04s')
  assert.equal(getRunDuration([], false, 0), null)
})

test('missing starts do not invent durations', () => {
  const steps = buildSteps([{ event_type: 'tool_complete', tool: 'search', occurred_at: 1000 }])
  assert.equal(steps[0].startedAt, null)
  assert.equal(getRunDuration(steps, false, 0), null)
})

test('unfinished work is interrupted after the stream ends', () => {
  const steps = buildSteps([{ event_type: 'agent_start', agent: 'web_agent' }])
  assert.equal(getRunState(steps, true), 'running')
  assert.equal(getRunState(steps, false), 'stopped')
})

test('explicit stop stays stopped and malformed records are ignored', () => {
  const steps = buildSteps([null, 'bad event',
    { event_type: 'agent_start', agent: 'supervisor_agent' },
    { event_type: 'agent_complete', agent: 'supervisor_agent', message: 'Stopped by you' },
  ])
  assert.equal(steps.length, 1)
  assert.equal(getRunState(steps, false), 'stopped')
})
