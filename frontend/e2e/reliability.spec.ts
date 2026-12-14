import { expect, test } from '@playwright/test'
import { authenticate, checkpointKey, openSavedResearch } from './support/savedResearch'
test('large saved runs virtualize timelines and sources and reveal a cited source outside the window', async ({
  page,
}) => {
  const id = 'large-replay'
  let seq = 0
  const events: Record<string, unknown>[] = []
  const push = (data: Record<string, unknown>) =>
    events.push({ id: id + ':' + ++seq, runId: id, seq, at: 1700000000000 + seq * 1000, ...data })
  push({ type: 'run_started', query: 'A large research trail' })
  for (let i = 0; i < 150; i++) {
    push({
      type: 'tool_call_started',
      callId: 'call-' + i,
      name: 'web_search',
      summary: 'Search ' + i,
      input: { query: 'Evidence ' + i },
    })
    push({
      type: 'source_found',
      source: {
        id: 'source-' + i,
        title: 'Evidence source ' + i,
        url: 'https://example.org/evidence/' + i,
        toolId: 'call-' + i,
      },
    })
    push({
      type: 'tool_call_finished',
      callId: 'call-' + i,
      resultCount: 1,
      output: 'Retrieved evidence',
    })
  }
  push({
    type: 'citation_added',
    number: 1,
    sourceId: 'source-149',
    passage: 'Supporting passage from source 149.',
  })
  push({
    type: 'report_snapshot',
    text: '# Large research report\n\nAn evidence-backed claim. [1]',
  })
  push({ type: 'run_completed' })
  const saved = JSON.stringify([
    {
      session: {
        id,
        title: 'A large research trail',
        loaded: true,
        conversationMode: 'research',
        createdAt: new Date().toISOString(),
      },
      events,
    },
  ])
  await authenticate(page)
  await page.addInitScript((value) => {
    localStorage.setItem('research-events:v1:live:101', value)
  }, saved)
  await page.goto('/?view=research')
  await page.getByRole('button', { name: 'A large research trail', exact: true }).click()
  await page.locator('.thinking-disclosure > summary').click()
  await page.getByRole('button', { name: 'Toggle evidence panel' }).click()
  await expect(page.getByRole('list', { name: 'Research activity timeline' })).toHaveClass(
    'virtual-scroll',
  )
  await expect(page.getByRole('list', { name: 'Research sources' })).toHaveClass('virtual-scroll')
  expect(await page.locator('.tool-card').count()).toBeLessThan(50)
  expect(await page.locator('.source-card').count()).toBeLessThan(50)
  await page
    .getByRole('article', { name: 'Research report' })
    .getByRole('button', { name: /^Citation 1:/ })
    .click()
  await expect(page.locator('[data-source-id="source-149"]')).toHaveClass(/selected/)
  await expect(page.getByText('Supporting passage from source 149.')).toBeVisible()
})
test('network loss preserves the run without repeating its creation POST', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('access_token', 'network-test'))
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { id: 91, username: 'Researcher' } }),
  )
  await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
  let starts = 0
  await page.route('**/chat/stream', (route) => {
    starts++
    return route.abort('failed')
  })
  await page.goto('/?view=research')
  await page
    .getByLabel('Research question', { exact: true })
    .fill('Research across a lost connection')
  await page.getByRole('button', { name: 'Start research', exact: true }).click()
  await expect(page.getByText('Connection interrupted', { exact: true })).toBeVisible()
  await expect(
    page.getByText('Live resume is unavailable on this backend. Retry starts a new run.'),
  ).toBeVisible()
  expect(starts).toBe(1)
})
test('completed authenticated research reopens from its saved event stream after reload', async ({
  page,
}) => {
  await openSavedResearch(page, { title: 'Persist this research trail' })
  await expect(page.locator('[data-run-status="completed"]')).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate((key) => localStorage.getItem(key)?.includes('run_completed'), checkpointKey),
    )
    .toBe(true)
  await page.reload()
  await page.getByRole('button', { name: 'Persist this research trail', exact: true }).click()
  await expect(page.locator('[data-run-status="completed"]')).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'A cooler city starts with a layered approach' }),
  ).toBeVisible()
  await expect(page.locator('.tool-card')).toHaveCount(3)
})
