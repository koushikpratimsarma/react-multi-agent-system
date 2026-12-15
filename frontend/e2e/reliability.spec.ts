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
  await expect(page.getByText('Research interrupted', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Restart research', exact: true })).toBeVisible()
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

for (const width of [1440, 390]) {
  test(
    'restored interrupted research has one compact recovery action at width ' + width,
    async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 })
      await openSavedResearch(page, { cancel: true, title: 'Interrupted research' })
      await page.addInitScript((key) => {
        const saved = JSON.parse(localStorage.getItem(key)!)
        const events = saved[0].events
        for (const event of events) if (event.type === 'run_cancelled') event.acknowledged = false
        const seq = Math.max(...events.map((event: { seq: number }) => event.seq)) + 1
        events.push({
          type: 'connection_changed',
          state: 'interrupted',
          id: 'restored-connection',
          runId: saved[0].session.id,
          seq,
          at: Date.now(),
          message: 'This is a saved checkpoint. The previous connection ended.',
        })
        localStorage.setItem(key, JSON.stringify(saved))
      }, checkpointKey)
      let starts = 0
      await page.route('**/chat/stream', (route) => {
        starts++
        return route.fulfill({
          contentType: 'text/event-stream',
          body:
            'data: ' +
            JSON.stringify({ type: 'token', data: 'New attempt response.' }) +
            '\n\n' +
            'data: ' +
            JSON.stringify({ type: 'chat_complete', data: {} }) +
            '\n\n',
        })
      })
      await page.reload()
      if (width < 768) await page.getByRole('button', { name: 'Open sessions' }).click()
      await page.getByRole('button', { name: 'Interrupted research', exact: true }).click()
      const notice = page.locator('.run-notice')
      await expect(notice).toHaveCount(1)
      await expect(notice.getByText('Research interrupted', { exact: true })).toBeVisible()
      await expect(notice.getByRole('button')).toHaveCount(1)
      await expect(page.getByText('Partial response', { exact: true })).toBeVisible()
      await page.locator('.thinking-disclosure > summary').click()
      await expect(page.locator('.work-notes, .reasoning-summary')).toHaveCount(0)
      await expect(page.getByText(/saved checkpoint|Live resume|Stopped receiving/)).toHaveCount(0)
      expect((await notice.boundingBox())!.height).toBeLessThan(140)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      expect(starts).toBe(0)
      await page.screenshot({ path: testInfo.outputPath('compact-recovery.png') })
      await notice.getByRole('button', { name: 'Restart research', exact: true }).click()
      await expect(page.getByText('New attempt response.', { exact: true })).toBeVisible()
      expect(starts).toBe(1)
    },
  )
}
