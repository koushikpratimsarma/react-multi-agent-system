import { expect, test, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
async function auth(page: Page) {
  await page.addInitScript(() => localStorage.setItem('access_token', 'mode-switch-test'))
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { id: 73, username: 'Researcher' } }),
  )
  await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
}
const sse = (events: unknown[]) =>
  events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('')
for (const viewport of [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'tablet', width: 900, height: 1100 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test('shared chat keeps new topics and drafts isolated on ' + viewport.name, async ({ page }) => {
    await page.setViewportSize(viewport)
    await auth(page)
    const requests: { message: string; mode: string; thread_id: string | null }[] = []
    await page.route('**/chat/stream', (route) => {
      const body = route.request().postDataJSON() as (typeof requests)[number]
      requests.push(body)
      return route.fulfill({
        contentType: 'text/event-stream',
        body: sse(
          body.message.includes('weather')
            ? [
                { type: 'thread_id', data: 'normal-chat-thread' },
                {
                  type: 'progress',
                  data: {
                    event_type: 'agent_start',
                    agent: 'web_agent',
                    message: 'Checking current weather',
                    task: 'Delhi weather',
                  },
                },
                {
                  type: 'progress',
                  data: {
                    event_type: 'tool_start',
                    tool: 'tavily_web_search',
                    input: { query: 'current weather Delhi India' },
                  },
                },
                {
                  type: 'sources',
                  data: {
                    source: {
                      title: 'Weather observation',
                      url: 'https://example.org/weather',
                      snippet: 'Retrieved observation from the test fixture.',
                    },
                  },
                },
                {
                  type: 'progress',
                  data: {
                    event_type: 'tool_complete',
                    tool: 'tavily_web_search',
                    result_count: 1,
                    result_summary: 'Retrieved weather observation (test fixture).',
                  },
                },
                {
                  type: 'token',
                  data: 'Delhi weather answer for the latest question. [1](https://example.org/weather)',
                },
                {
                  type: 'usage',
                  data: {
                    input_tokens: 26000,
                    output_tokens: 836,
                    cached_input_tokens: 17000,
                    scope: 'supervisor',
                  },
                },
                { type: 'chat_complete', data: {} },
              ]
            : [
                { type: 'thread_id', data: 'normal-chat-thread' },
                { type: 'token', data: 'Earlier self-evolving agents answer.' },
                { type: 'chat_complete', data: {} },
              ],
        ),
      })
    })
    await page.goto('/')
    const modes = page.getByRole('navigation', { name: 'Conversation mode' })
    await expect(modes).toHaveCount(1)
    await expect(modes.getByRole('button', { name: 'Chat', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page
      .getByRole('textbox', { name: 'Message', exact: true })
      .fill('Research self-evolving agents')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.locator('[data-run-status="completed"]')).toBeVisible()
    await page
      .getByRole('textbox', { name: 'Message', exact: true })
      .fill('tell me the current weather in delhi')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.locator('[data-run-status="completed"]')).toBeVisible()
    await expect(page.locator('.user-message p').last()).toHaveText(
      'tell me the current weather in delhi',
    )
    await expect(page.getByRole('article', { name: 'Assistant response' }).last()).toContainText(
      'Delhi weather answer',
    )
    await expect(
      page.getByRole('article', { name: 'Assistant response' }).last(),
    ).not.toContainText('self-evolving')
    expect(requests).toEqual([
      { message: 'Research self-evolving agents', mode: 'chat', thread_id: null },
      {
        message: 'tell me the current weather in delhi',
        mode: 'chat',
        thread_id: 'normal-chat-thread',
      },
    ])
    await page.locator('.thinking-disclosure > summary').click()
    await expect(page.getByText('Searching: current weather Delhi India')).toBeVisible()
    await expect(page.locator('.usage-note').last()).toContainText('26,000 input')
    await expect(page.locator('.usage-note').last()).toContainText('836 output')
    await page.locator('.tool-disclosure > summary').click()
    await expect(
      page.getByText('Retrieved weather observation (test fixture).', { exact: true }),
    ).toBeVisible()
    await page.locator('.thinking-disclosure > summary').click()
    const draft = 'Investigate this in depth'
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill(draft)
    await page.getByRole('textbox', { name: 'Message', exact: true }).blur()
    await page.locator('.run-scroll').evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value
      }, theme)
      await mkdir('artifacts/screenshots', { recursive: true })
      await page.screenshot({
        path: 'artifacts/screenshots/shared-chat-' + viewport.name + '-' + theme + '.png',
      })
    }
    await page.evaluate(() => {
      document.documentElement.dataset.sameDocument = 'yes'
    })
    await modes.getByRole('button', { name: 'Deep research', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-same-document', 'yes')
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue(draft)
    await modes.getByRole('button', { name: 'Chat', exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue(draft)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}
test('active research continues when switching modes and opening another conversation', async ({
  page,
}) => {
  await auth(page)
  await page.route('**/chat/stream', (route) =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: sse([
        { type: 'thread_id', data: 'ongoing-thread' },
        {
          type: 'deep_research_plan',
          data: {
            plan: {
              research_topic: 'Ongoing research',
              objective: 'Keep researching',
              research_questions: ['Find evidence', 'Assess limitations', 'Write findings'],
            },
          },
        },
      ]),
    }),
  )
  await page.addInitScript(() => {
    const original = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      if (String(input).endsWith('/deep-research/approve')) {
        return new Response(
          new ReadableStream({
            start(controller) {
              const encoder = new TextEncoder()
              const send = (event: unknown) =>
                controller.enqueue(encoder.encode('data: ' + JSON.stringify(event) + '\n\n'))
              ;(window as unknown as { finishResearch: () => void }).finishResearch = () => {
                send({
                  type: 'deep_research_complete',
                  data: {
                    status: 'completed',
                    final_report:
                      '# Findings\n\nResearch continued while viewing another conversation.',
                  },
                })
                controller.close()
              }
              send({ type: 'deep_research_started', data: { run_id: 'ongoing-run' } })
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
      }
      return original(input, init)
    }
  })
  await page.goto('/?view=research')
  await page.getByLabel('Research question', { exact: true }).fill('Keep this research alive')
  await page.getByRole('button', { name: 'Start research', exact: true }).click()
  await expect(page.locator('.plan-card')).toBeVisible()
  await page.getByRole('button', { name: 'Start research', exact: true }).click()
  await expect(page.locator('[data-run-status="running"]')).toBeVisible()
  await page.evaluate(() => {
    document.documentElement.dataset.sameDocument = 'yes'
  })
  const modes = page.getByRole('navigation', { name: 'Conversation mode' })
  await modes.getByRole('button', { name: 'Chat', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-same-document', 'yes')
  await expect(page.getByText('Connection interrupted', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /^New chat/ }).click()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  await modes.getByRole('button', { name: 'Deep research', exact: true }).click()
  await page.getByRole('button', { name: 'Keep this research alive', exact: true }).click()
  await page.evaluate(() => (window as unknown as { finishResearch: () => void }).finishResearch())
  await expect(page.locator('[data-run-status="completed"]')).toBeVisible()
  await expect(page.getByText('Connection interrupted', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('article', { name: 'Research report' })).toBeVisible()
})

test('history keeps an unanswered question separate from an earlier topic', async ({ page }) => {
  await auth(page)
  await page.route('**/conversations', (route) =>
    route.fulfill({ json: [{ thread_id: 'unfinished-thread', title: 'Saved conversation' }] }),
  )
  await page.route('**/conversations/unfinished-thread', (route) =>
    route.fulfill({
      json: {
        messages: [
          { role: 'user', content: 'Research self-evolving agents' },
          { role: 'assistant', content: 'Old research answer', agent_name: 'supervisor_agent' },
          { role: 'user', content: 'Current weather in Delhi' },
        ],
      },
    }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Saved conversation', exact: true }).click()
  await expect(page.locator('.user-message p').last()).toHaveText('Current weather in Delhi')
  await expect(page.getByRole('alert')).toContainText(
    'No saved answer is available for this question',
  )
  await expect(page.locator('.previous-turn')).toContainText('Old research answer')
  await expect(page.getByRole('article', { name: 'Assistant response' })).toHaveCount(1)
})

test('edited plan and steering stay attached to the active research run', async ({ page }) => {
  await auth(page)
  await page.route('**/chat/stream', (route) =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: sse([
        { type: 'thread_id', data: 'research-thread' },
        {
          type: 'deep_research_plan',
          data: {
            plan: {
              research_topic: 'Agents',
              objective: 'Compare evidence',
              research_questions: ['First question', 'Second question', 'Third question'],
            },
          },
        },
      ]),
    }),
  )
  await page.addInitScript(() => {
    const original = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      if (String(input).endsWith('/deep-research/approve')) {
        const scope = window as unknown as { approval: unknown; finishResearch: () => void }
        scope.approval = JSON.parse(String(init?.body))
        const encoder = new TextEncoder()
        return new Response(
          new ReadableStream({
            start(controller) {
              const send = (event: unknown) =>
                controller.enqueue(encoder.encode('data: ' + JSON.stringify(event) + '\n\n'))
              send({
                type: 'deep_research_started',
                data: { approved: true, run_id: 'active-run' },
              })
              send({
                type: 'deep_research_progress',
                data: {
                  event: 'research_question_started',
                  current_question: 1,
                  question: 'Edited first question',
                },
              })
              scope.finishResearch = () => {
                send({
                  type: 'deep_research_complete',
                  data: {
                    status: 'completed',
                    final_report: 'Completed with the added questions.',
                  },
                })
                controller.close()
              }
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
      }
      return original(input, init)
    }
  })
  let steerCalls = 0
  await page.route('**/deep-research/steer', (route) => {
    const body = route.request().postDataJSON()
    expect(body).toEqual({
      thread_id: 'research-thread',
      run_id: 'active-run',
      question: 'Investigate safety limits',
    })
    steerCalls++
    return route.fulfill({
      json: { question_id: 'added-question', current_question: 5, question: body.question },
    })
  })
  await page.goto('/?view=research')
  await page.getByLabel('Research question', { exact: true }).fill('Research agents')
  await page.getByRole('button', { name: 'Start research', exact: true }).click()
  await page.getByRole('button', { name: 'Edit plan', exact: true }).click()
  await page.getByLabel('Plan question 1', { exact: true }).fill('Edited first question')
  await page.getByLabel('Add a question to the plan', { exact: true }).fill('My custom question')
  await page.getByRole('button', { name: 'Add question', exact: true }).click()
  await expect(page.getByLabel('Plan question 4', { exact: true })).toHaveValue(
    'My custom question',
  )
  await page.getByRole('button', { name: 'Start research' }).click()
  await expect(page.locator('[data-run-status="running"]')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { approval: unknown }).approval)).toEqual({
    thread_id: 'research-thread',
    approved: true,
    plan: {
      research_topic: 'Agents',
      objective: 'Compare evidence',
      research_questions: [
        'Edited first question',
        'Second question',
        'Third question',
        'My custom question',
      ],
    },
  })
  await page
    .getByRole('navigation', { name: 'Conversation mode' })
    .getByRole('button', { name: 'Chat', exact: true })
    .click()
  await page
    .getByRole('navigation', { name: 'Conversation mode' })
    .getByRole('button', { name: 'Deep research', exact: true })
    .click()
  await page.locator('.thinking-disclosure > summary').click()
  await page.getByLabel('Steer research · add a question').fill('Investigate safety limits')
  await page.getByRole('button', { name: 'Add question', exact: true }).click()
  await expect(page.locator('.plan-list')).toContainText('Investigate safety limits')
  expect(steerCalls).toBe(1)
  await expect(page.getByText('Connection interrupted', { exact: true })).toHaveCount(0)
  await page.evaluate(() => (window as unknown as { finishResearch: () => void }).finishResearch())
  await expect(page.locator('[data-run-status="completed"]')).toBeVisible()
  await expect(page.getByLabel('Steer research · add a question')).toHaveCount(0)
})
