import { test, expect, type Page } from '@playwright/test'
import { mkdir, readFile } from 'node:fs/promises'
async function mockRun(page: Page) {
  await page.goto('/?mock=1&speed=30')
  await page
    .getByLabel('Research question', { exact: true })
    .fill('How are cities adapting to extreme heat?')
  await page.getByRole('button', { name: 'Start research', exact: true }).click()
  await expect(page.locator('.run-status.completed')).toBeVisible()
}
test('mock run shows parallel work, retry evidence, citation selection and exports', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  await mockRun(page)
  await expect(page.getByText('2 overlapping calls')).toBeAttached()
  await page.locator('[data-tool-id="fetch-1"] summary').first().click()
  await expect(page.getByText('Errors & retries')).toBeVisible()
  const report = page.getByRole('article', { name: 'Research report' })
  await report
    .getByRole('button', { name: /^Citation 1:/ })
    .first()
    .click()
  await expect(page.locator('.inspector-pane [data-source-id="epa"]')).toHaveClass(/selected/)
  await expect(page.getByText('EXACT SUPPORTING PASSAGE')).toBeVisible()
  await page.keyboard.press('Escape')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export Markdown', exact: true }).click()
  const exported = await download
  expect(exported.suggestedFilename()).toBe('research-report.md')
  const path = await exported.path()
  expect(await readFile(path!, 'utf8')).toContain('[1]')
  await page.evaluate(() => {
    window.print = () => {
      document.documentElement.dataset.printRequested = 'true'
    }
  })
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-print-requested', 'true')
  await mkdir('artifacts', { recursive: true })
  await page.pdf({ path: 'artifacts/research-report.pdf', format: 'A4', printBackground: true })
  expect((await readFile('artifacts/research-report.pdf')).subarray(0, 4).toString()).toBe('%PDF')
  const timings = await page.evaluate(() =>
    performance.getEntriesByName('research-render').map((entry) => entry.duration),
  )
  expect(timings.length).toBeGreaterThan(0)
  expect(errors).toEqual([])
})
test('cancellation fixture preserves partial report and sources', async ({ page }) => {
  await page.goto('/?mock=1&speed=30')
  await page.getByLabel('Replay scenario').selectOption('cancel')
  await page.getByLabel('Research question', { exact: true }).fill('Cancellation demonstration')
  await page.getByRole('button', { name: 'Start research', exact: true }).click()
  await expect(page.locator('.run-status.cancelled')).toBeVisible()
  await expect(
    page.getByText('Partial report · received content has been preserved.'),
  ).toBeVisible()
  await expect(page.locator('.source-card')).toHaveCount(2)
})
test('real transport uses authenticated planning and approval endpoints', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('access_token', 'browser-test-token'))
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { id: 17, username: 'Researcher' } }),
  )
  await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
  const sse = (events: unknown[]) =>
    events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('')
  await page.route('**/chat/stream', async (route) => {
    expect(route.request().headers().authorization).toBe('Bearer browser-test-token')
    expect(route.request().postDataJSON().mode).toBe('deep_research')
    await route.fulfill({
      contentType: 'text/event-stream',
      body: sse([
        { type: 'thread_id', data: 'owned-thread' },
        {
          type: 'deep_research_plan',
          data: {
            plan: {
              research_topic: 'Heat',
              objective: 'Compare evidence',
              research_questions: ['Find primary evidence', 'Assess limitations', 'Write findings'],
            },
          },
        },
      ]),
    })
  })
  await page.route('**/deep-research/approve', async (route) => {
    expect(route.request().postDataJSON().thread_id).toBe('owned-thread')
    expect(route.request().postDataJSON().approved).toBe(true)
    await route.fulfill({
      contentType: 'text/event-stream',
      body: sse([
        { type: 'deep_research_started', data: { run_id: 'backend-run' } },
        {
          type: 'deep_research_progress',
          data: {
            event: 'tool_started',
            tool_call_id: 'backend-search',
            tool_name: 'tavily_web_search',
            tool_input: { query: 'heat evidence' },
          },
        },
        {
          type: 'deep_research_progress',
          data: {
            event: 'agent_progress',
            data: {
              event_type: 'source',
              source: {
                title: 'Research evidence',
                url: 'https://example.org/evidence',
                content: 'Retrieved evidence excerpt',
              },
              index: 1,
            },
          },
        },
        {
          type: 'deep_research_progress',
          data: {
            event: 'tool_completed',
            tool_call_id: 'backend-search',
            tool_name: 'tavily_web_search',
            result_summary: 'Primary evidence found',
          },
        },
        {
          type: 'deep_research_progress',
          data: {
            event: 'report_token',
            content:
              '# Findings\n\nSupported [evidence](https://example.org/evidence). Unknown numeric citation [9].',
          },
        },
        {
          type: 'deep_research_complete',
          data: {
            status: 'completed',
            final_report:
              '# Findings\n\nSupported [evidence](https://example.org/evidence). Unknown numeric citation [9].',
          },
        },
      ]),
    })
  })
  await page.goto('/?view=research')
  await page.getByLabel('Research question', { exact: true }).fill('Investigate heat evidence')
  await page.getByRole('button', { name: 'Start research', exact: true }).click()
  await page.getByRole('button', { name: 'Approve & start research' }).click()
  await expect(page.locator('.run-status.completed')).toBeVisible()
  await page.getByRole('button', { name: /Citation 9:/ }).click()
  await expect(page.getByText('Source 9 is pending')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Citation 1:/ }).click()
  await expect(page.locator('[data-source-id="https://example.org/evidence"]')).toHaveClass(
    /selected/,
  )
  await expect(page.getByText(/backend has not provided an exact supporting passage/)).toBeVisible()
})
test('rate limits retain honest failure and retry controls', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('access_token', 'browser-test-token'))
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { id: 18, username: 'Researcher' } }),
  )
  await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
  await page.route('**/chat/stream', (route) =>
    route.fulfill({ status: 429, body: 'Too many requests' }),
  )
  await page.goto('/?view=research')
  await page.getByLabel('Research question', { exact: true }).fill('Rate limited query')
  await page.getByRole('button', { name: 'Start research', exact: true }).click()
  await expect(page.getByText('Research service rate limited')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry research', exact: true })).toBeVisible()
})
for (const viewport of [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'tablet', width: 900, height: 1100 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  for (const theme of ['light', 'dark']) {
    test('visual review ' + viewport.name + ' ' + theme, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.addInitScript((value) => {
        localStorage.setItem('research-theme', value)
      }, theme)
      await page.goto('/?mock=1&speed=30')
      await mkdir('artifacts/screenshots', { recursive: true })
      await page.screenshot({
        path: 'artifacts/screenshots/' + viewport.name + '-' + theme + '-empty.png',
        fullPage: true,
      })
      await page
        .getByLabel('Research question', { exact: true })
        .fill('How are cities adapting to extreme heat?')
      await page.getByRole('button', { name: 'Start research', exact: true }).click()
      await expect(page.locator('.run-status.completed')).toBeVisible()
      await page.locator('.run-scroll').evaluate((element) => {
        element.scrollTop = 0
      })
      await page.screenshot({
        path: 'artifacts/screenshots/' + viewport.name + '-' + theme + '-run.png',
        fullPage: true,
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      if (viewport.name === 'mobile') {
        await page
          .getByRole('article', { name: 'Research report' })
          .getByRole('button', { name: /^Citation 1:/ })
          .first()
          .click()
        await expect(page.getByRole('dialog', { name: 'Sources & activity' })).toBeVisible()
        await expect(page.getByRole('dialog').locator('[data-source-id="epa"]')).toHaveClass(
          /selected/,
        )
        await page.screenshot({
          path: 'artifacts/screenshots/' + viewport.name + '-' + theme + '-sources.png',
          fullPage: true,
        })
      }
    })
  }
}
