import { expect, test } from '@playwright/test'

type StreamControls = { send: (event: unknown) => void; close: () => void }
const sse = (events: unknown[]) =>
  events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('')

for (const viewport of [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test('main composer adds tasks to active research on ' + viewport.name, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.addInitScript(() => {
      localStorage.setItem('access_token', 'steering-test')
      const original = window.fetch.bind(window)
      window.fetch = async (input, init) => {
        if (String(input).endsWith('/deep-research/approve')) {
          const encoder = new TextEncoder()
          return new Response(
            new ReadableStream({
              start(controller) {
                const controls: StreamControls = {
                  send: (event) =>
                    controller.enqueue(encoder.encode('data: ' + JSON.stringify(event) + '\n\n')),
                  close: () => controller.close(),
                }
                ;(window as unknown as { researchControls: StreamControls }).researchControls =
                  controls
                controls.send({ type: 'deep_research_started', data: { run_id: 'active-run' } })
                controls.send({
                  type: 'deep_research_progress',
                  data: {
                    event: 'tool_started',
                    tool_call_id: 'search',
                    tool_name: 'tavily_web_search',
                    tool_input: { query: 'urban cooling evidence' },
                  },
                })
              },
            }),
            { headers: { 'Content-Type': 'text/event-stream' } },
          )
        }
        return original(input, init)
      }
    })
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({ json: { id: 95, username: 'Researcher' } }),
    )
    await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
    let starts = 0
    await page.route('**/chat/stream', (route) => {
      starts++
      return route.fulfill({
        contentType: 'text/event-stream',
        body: sse([
          { type: 'thread_id', data: 'active-thread' },
          {
            type: 'deep_research_plan',
            data: {
              plan: {
                research_topic: 'Urban cooling',
                objective: 'Compare strategies',
                research_questions: [
                  'Compare benefits',
                  'Assess limitations',
                  'Review implementation',
                ],
              },
            },
          },
        ]),
      })
    })
    let releaseFirst: () => void = () => {}
    const firstResponse = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    let submissions = 0
    let added = 3
    await page.route('**/deep-research/steer', async (route) => {
      const body = route.request().postDataJSON()
      expect(body.thread_id).toBe('active-thread')
      expect(body.run_id).toBe('active-run')
      submissions++
      if (submissions === 1) {
        expect(body.question).toBe('Compare maintenance costs')
        await firstResponse
      }
      if (submissions === 2)
        return route.fulfill({
          status: 409,
          json: { detail: 'Could not add this task. Please retry.' },
        })
      added++
      return route.fulfill({ json: { current_question: added, question: body.question } })
    })

    await page.goto('/?view=research')
    await page.getByLabel('Research question', { exact: true }).fill('Compare urban cooling')
    await page.getByRole('button', { name: 'Start research', exact: true }).click()
    await expect(page.locator('[data-run-status="awaiting_approval"]')).toBeVisible()
    await expect(page.locator('.thinking-dots')).toHaveCount(0)
    await page.getByRole('button', { name: 'Start research', exact: true }).click()
    await expect(page.locator('[data-run-status="running"]')).toBeVisible()
    const dots = page.locator('.thinking-dots > span')
    await expect(dots).toHaveCount(3)
    await expect(dots.first()).toHaveCSS('animation-name', 'thinking-bounce')
    await page.locator('.thinking-disclosure > summary').click()

    const input = page.getByRole('textbox', { name: 'Message', exact: true })
    await input.fill('Compare maintenance costs')
    await input.press('Enter')
    await expect(page.getByRole('button', { name: 'Adding task', exact: true })).toBeDisabled()
    await input.fill('My next draft')
    await input.press('Enter')
    expect(submissions).toBe(1)
    releaseFirst()
    await expect(page.getByText('Task added to this research.', { exact: true })).toHaveCount(0)
    await expect(page.locator('.plan-list')).toContainText('Compare maintenance costs')
    await expect(input).toHaveValue('My next draft')
    expect(starts).toBe(1)

    await input.fill('Include deployment costs')
    await input.press('Enter')
    await expect(page.getByRole('alert')).toContainText('Could not add this task')
    await expect(input).toHaveValue('Include deployment costs')
    await page.getByRole('button', { name: 'Add task', exact: true }).click()
    await expect(page.getByText('Task added to this research.', { exact: true })).toHaveCount(0)
    await expect(input).toHaveValue('')
    await expect(page.locator('.plan-list')).toContainText('Include deployment costs')
    expect(submissions).toBe(3)
    expect(starts).toBe(1)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(dots.first()).toHaveCSS('animation-name', 'none')
    await page.evaluate(() => {
      ;(window as unknown as { researchControls: StreamControls }).researchControls.send({
        type: 'deep_research_progress',
        data: { event: 'synthesis_started' },
      })
    })
    await input.fill('Draft for the next report')
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
    await expect(
      page.getByText('Finishing the report. You can draft your next message here.'),
    ).toBeVisible()
    await input.press('Enter')
    expect(submissions).toBe(3)

    await page.evaluate(() => {
      const controls = (window as unknown as { researchControls: StreamControls }).researchControls
      controls.send({
        type: 'deep_research_complete',
        data: {
          status: 'completed',
          final_report: '# Cooling strategies\n\nFinal research findings.',
        },
      })
      controls.close()
    })
    await expect(page.locator('[data-run-status="completed"]')).toBeVisible()
    await expect(page.locator('.thinking-dots')).toHaveCount(0)
    await expect(input).toHaveValue('Draft for the next report')
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Download report (Markdown)' })).toBeVisible()
    expect(starts).toBe(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}
