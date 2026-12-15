import { expect, test, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
async function auth(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('access_token', 'compact-test')
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          ;(window as unknown as { copied: string }).copied = value
        },
      },
    })
  })
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { id: 53, username: 'Researcher' } }),
  )
  await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
}
const sse = (events: unknown[]) =>
  events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('')

for (const view of ['chat', 'research'])
  test('greeting is a plain response and Enter sends in ' + view, async ({ page }) => {
    await auth(page)
    let messages = 0
    await page.route('**/chat/stream', (route) => {
      expect(route.request().postDataJSON().message).toBe('hi')
      messages++
      return route.fulfill({
        contentType: 'text/event-stream',
        body: sse([
          { type: 'thread_id', data: 'greeting-thread' },
          { type: 'token', data: 'Hello! How can I help?' },
          { type: 'chat_complete', data: {} },
        ]),
      })
    })
    await page.goto('/?view=' + view)

    await expect(page.locator('.example-card')).toHaveCount(0)
    await expect(page.getByText('A few good places to start')).toHaveCount(0)
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 })
      const composer = page.locator('.followup-composer')
      await expect(composer).toBeInViewport()
      const bounds = await composer.boundingBox()
      expect(bounds).not.toBeNull()
      expect(844 - (bounds!.y + bounds!.height)).toBeLessThan(40)
      if (view === 'research') {
        await expect(page.getByRole('heading', { name: 'Meet Gyanesh', level: 1 })).toBeVisible()
        const nameSize = await page
          .locator('.research-name')
          .evaluate((node) => parseFloat(getComputedStyle(node).fontSize))
        const taglineSize = await page
          .locator('.research-tagline')
          .evaluate((node) => parseFloat(getComputedStyle(node).fontSize))
        expect(nameSize).toBeGreaterThan(taglineSize)
        await mkdir('artifacts/screenshots', { recursive: true })
        await page.screenshot({ path: 'artifacts/screenshots/gyanesh-welcome-' + width + '.png' })
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
    }
    const input = page.getByRole('textbox', {
      name: view === 'chat' ? 'Message' : 'Research question',
      exact: true,
    })
    await input.fill('hi')
    await input.press('Shift+Enter')
    expect(messages).toBe(0)
    await input.press('Enter')
    await expect(page.getByText('Hello! How can I help?', { exact: true })).toBeVisible()
    await expect(page.getByText('completed', { exact: true })).toHaveCount(0)
    await expect(page.getByText('YOU', { exact: true })).toHaveCount(0)
    await expect(page.getByText('Every finding, traceable.', { exact: true })).toHaveCount(0)
    await expect(page.locator('.thinking-block')).toHaveCount(0)
    await expect(page.locator('.report-sources')).toHaveCount(0)
    await expect(page.getByText('Tokens unavailable', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Copy response', exact: true }).click()
    expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(
      'Hello! How can I help?',
    )
    expect(messages).toBe(1)
  })

test('sources and tool progress stay collapsed and Copy contains only the response', async ({
  page,
}) => {
  await auth(page)
  const answer = 'Latest observation from the source. [1](https://example.org/weather)'
  await page.route('**/chat/stream', (route) =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: sse([
        { type: 'thread_id', data: 'weather-thread' },
        {
          type: 'progress',
          data: {
            event_type: 'agent_start',
            agent: 'web_agent',
            message: 'Checking weather',
            task: '[{"role":"user","content":"weather"}]',
          },
        },
        {
          type: 'progress',
          data: {
            event_type: 'tool_start',
            tool: 'web_search',
            input: { query: 'current Mumbai weather' },
          },
        },
        {
          type: 'sources',
          data: { source: { title: 'Weather observation', url: 'https://example.org/weather' } },
        },
        {
          type: 'progress',
          data: {
            event_type: 'tool_complete',
            tool: 'web_search',
            result_count: 1,
            result_summary: 'Retrieved observation.',
          },
        },
        { type: 'token', data: answer },
        { type: 'chat_complete', data: {} },
      ]),
    }),
  )
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Current weather')
  await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter')
  await expect(page.getByText('Latest observation from the source.')).toBeVisible()
  await expect(page.locator('.thinking-disclosure')).not.toHaveAttribute('open')
  await expect(page.locator('.tool-card').first()).toBeHidden()
  await expect(page.locator('.report-sources')).not.toHaveAttribute('open')
  await expect(page.getByRole('link', { name: 'Open original', exact: true })).toBeHidden()
  await page.locator('.report-sources > summary').click()
  await page.getByRole('button', { name: 'Source 1: Weather observation', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Open original', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Copy response', exact: true }).click()
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(
    'Latest observation from the source. 1 (https://example.org/weather)',
  )
})

test('deleting a saved conversation removes server history and the local conversation', async ({
  page,
}) => {
  await auth(page)
  await page.route('**/conversations', (route) =>
    route.fulfill({ json: [{ thread_id: 'delete-thread', title: 'Delete this conversation' }] }),
  )
  let deleted = false
  await page.route('**/conversations/delete-thread', (route) => {
    if (route.request().method() === 'DELETE') {
      deleted = true
      return route.fulfill({ json: { thread_id: 'delete-thread' } })
    }
    return route.fulfill({
      json: {
        messages: [
          { role: 'user', content: 'Old question' },
          { role: 'assistant', content: 'Old answer', agent_name: 'supervisor_agent' },
        ],
      },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Delete this conversation', exact: true }).click()
  await expect(page.getByText('Old answer', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Delete Delete this conversation', exact: true }).click()
  await page.getByRole('button', { name: 'Delete conversation', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Delete this conversation', exact: true }),
  ).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  expect(deleted).toBe(true)
})

test('a generated plan is readable from the top before editing or approval', async ({ page }) => {
  await auth(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  const questions = Array.from(
    { length: 7 },
    (_, index) =>
      'Question ' +
      (index + 1) +
      (index % 2 === 0
        ? ': What are the main limitations?'
        : ': Compare retrieval methods, source quality, deployment requirements, implementation costs and evaluation trade-offs using primary evidence across different production environments.'),
  )
  await page.route('**/chat/stream', (route) =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: sse([
        { type: 'thread_id', data: 'review-thread' },
        {
          type: 'deep_research_plan',
          data: {
            plan: {
              research_topic: 'RAG',
              objective: 'Compare evidence',
              research_questions: questions,
            },
          },
        },
      ]),
    }),
  )
  await page.goto('/?view=research')
  await page.getByRole('textbox', { name: 'Research question', exact: true }).fill('Research RAG')
  await page.getByRole('textbox', { name: 'Research question', exact: true }).press('Enter')
  const plan = page.getByRole('region', { name: 'Research plan', exact: true })
  await expect(plan.getByText('Research plan', { exact: true })).toBeInViewport()
  await expect(plan.locator('.plan-list li')).toHaveCount(7)
  await expect(plan.getByText(questions[0], { exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Plan question 1', exact: true })).toHaveCount(0)
  await expect(page.locator('.thinking-disclosure')).not.toHaveAttribute('open')
  await mkdir('artifacts/screenshots', { recursive: true })
  await page.screenshot({ path: 'artifacts/screenshots/research-plan-review.png' })
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const editing of [false, true]) {
      if (editing) await plan.getByRole('button', { name: 'Edit plan', exact: true }).click()
      const positions = await plan.locator('.plan-list > li').evaluateAll((rows) =>
        rows.map((row) => {
          const button = row.querySelector<HTMLButtonElement>(
            'button[aria-label^="Remove question"]',
          )!
          const content = row.querySelector<HTMLElement>(':scope > span, :scope > textarea')!
          return {
            right: button.getBoundingClientRect().right,
            left: button.getBoundingClientRect().left,
            contentRight: content.getBoundingClientRect().right,
            rowRight: row.getBoundingClientRect().right,
          }
        }),
      )
      const edges = positions.map((position) => position.right)
      expect(Math.max(...edges) - Math.min(...edges)).toBeLessThan(1)
      for (const position of positions) {
        expect(position.left).toBeGreaterThan(position.contentRight)
        expect(position.right).toBeLessThanOrEqual(position.rowRight + 1)
      }
      if (editing) await plan.getByRole('button', { name: 'Done editing', exact: true }).click()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})

test('Stop waits for backend acknowledgement while generating a plan', async ({ page }) => {
  await auth(page)
  await page.addInitScript(() => {
    const original = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      if (String(input).endsWith('/chat/stream')) {
        const scope = window as unknown as { researchAborted: boolean }
        scope.researchAborted = false
        const encoder = new TextEncoder()
        return new Response(
          new ReadableStream({
            start(controller) {
              for (const event of [
                { type: 'thread_id', data: 'planning-thread' },
                { type: 'deep_research_progress', data: { event: 'planning_started' } },
              ])
                controller.enqueue(encoder.encode('data: ' + JSON.stringify(event) + '\n\n'))
              ;(window as unknown as { startPlan: () => void }).startPlan = () =>
                controller.enqueue(
                  encoder.encode(
                    'data: ' +
                      JSON.stringify({
                        type: 'deep_research_progress',
                        data: { event: 'plan_generation_started' },
                      }) +
                      '\n\n',
                  ),
                )
              init?.signal?.addEventListener('abort', () => {
                scope.researchAborted = true
                controller.error(new DOMException('Aborted', 'AbortError'))
              })
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
      }
      return original(input, init)
    }
  })
  let acknowledge: (() => void) | undefined
  const release = new Promise<void>((resolve) => {
    acknowledge = resolve
  })
  let stops = 0
  await page.route('**/deep-research/cancel', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ thread_id: 'planning-thread' })
    stops++
    await release
    await route.fulfill({ json: { status: 'cancelled' } })
  })
  await page.goto('/?view=research')
  await page.getByRole('textbox', { name: 'Research question', exact: true }).fill('Research RAG')
  await page.getByRole('textbox', { name: 'Research question', exact: true }).press('Enter')
  await expect(page.getByText('Understanding your request…', { exact: true })).toBeVisible()
  await page.evaluate(() => (window as unknown as { startPlan: () => void }).startPlan())
  await expect(page.getByText('Understanding your request…', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Generating research plan…', { exact: true })).toBeVisible()
  await expect(page.locator('.thinking-disclosure')).not.toHaveAttribute('open')
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stopping research' })).toBeDisabled()
  expect(
    await page.evaluate(() => (window as unknown as { researchAborted: boolean }).researchAborted),
  ).toBe(false)
  acknowledge?.()
  await expect(page.getByText('Research cancelled', { exact: true })).toBeVisible()
  expect(
    await page.evaluate(() => (window as unknown as { researchAborted: boolean }).researchAborted),
  ).toBe(true)
  expect(stops).toBe(1)
})
