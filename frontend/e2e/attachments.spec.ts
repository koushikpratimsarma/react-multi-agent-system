import { expect, test } from '@playwright/test'
import { authenticate, selectSavedResearch } from './support/savedResearch'

const id = '705a0fc7-75ab-4dd4-b837-875e18c8fc02'
const document = {
  id,
  filename: 'evidence.pdf',
  media_type: 'application/pdf',
  size: 20,
  status: 'processing',
  error: null,
  pages: null,
}
const sse = (events: unknown[]) =>
  events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('')

for (const width of [1440, 390]) {
  test(
    'upload and mode switch share the composer at width ' + width,
    async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 })
      await authenticate(page)
      await page.route('**/api/documents', (route) =>
        route.fulfill({ status: 202, json: document }),
      )
      let finish = false
      await page.route('**/api/documents/' + id, (route) =>
        route.fulfill({
          json: finish ? { ...document, status: 'ready', pages: 2 } : document,
        }),
      )
      const bodies: Record<string, unknown>[] = []
      await page.route('**/chat/stream', (route) => {
        bodies.push(route.request().postDataJSON())
        return route.fulfill({
          contentType: 'text/event-stream',
          body: sse([
            { type: 'thread_id', data: 'document-thread' },
            { type: 'token', data: 'The attached evidence identifies two limitations.' },
            { type: 'chat_complete', data: {} },
          ]),
        })
      })
      await page.goto('/')
      const composer = page.locator('.query-composer')
      await expect(page.locator('.workspace-bar .product-mode-switch')).toHaveCount(0)
      const mode = composer.getByRole('navigation', { name: 'Conversation mode' })
      await expect(mode).toBeVisible()
      const position = await composer.evaluate((element) => {
        const plus = element.querySelector('.attachment-add')!.getBoundingClientRect()
        const modes = element.querySelector('.product-mode-switch')!.getBoundingClientRect()
        return {
          beside: modes.left >= plus.right && Math.abs(modes.top - plus.top) < 10,
          overflow: element.scrollWidth > element.clientWidth,
        }
      })
      expect(position).toEqual({ beside: true, overflow: false })
      await composer
        .getByRole('textbox', { name: 'Message', exact: true })
        .fill('Find the limitations')
      await page.getByLabel('Upload documents', { exact: true }).setInputFiles({
        name: 'evidence.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.7\n'),
      })
      await expect(page.getByText('Processing...', { exact: true })).toBeVisible()
      await expect(composer.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
      finish = true
      await expect(page.getByText('Ready', { exact: true })).toBeVisible()
      await composer.getByRole('textbox', { name: 'Message', exact: true }).press('Enter')
      await expect(page.getByRole('article', { name: 'Assistant response' })).toContainText(
        'two limitations',
      )
      expect(bodies[0]).toMatchObject({ document_ids: [id], mode: 'chat' })
      const sent = page.locator('.user-message').getByRole('link', { name: 'Open evidence.pdf' })
      await expect(sent).toBeVisible()
      await expect(composer.locator('.attachment-list')).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Remove evidence.pdf' })).toHaveCount(0)
      await expect(page.locator('body')).toHaveJSProperty('scrollWidth', width)

      await page.route('**/api/documents?thread_id=*', (route) =>
        route.fulfill({ json: [{ ...document, status: 'ready', pages: 2 }] }),
      )
      const choosing = page.waitForEvent('filechooser')
      await composer.getByRole('button', { name: 'Attach files', exact: true }).click()
      await (await choosing).setFiles([])
      await expect(composer.locator('.attachment-list')).toHaveCount(0)
      await expect(sent).toBeVisible()

      const input = composer.getByRole('textbox', { name: 'Message', exact: true })
      await input.fill('What else does this document explain?')
      await input.press('Enter')
      await expect.poll(() => bodies.length).toBe(2)
      expect(bodies[1]).toMatchObject({ thread_id: 'document-thread', mode: 'chat' })
      expect(bodies[1]).not.toHaveProperty('document_ids')
      await expect(sent).toHaveCount(1)
      await expect(page.locator('.user-message')).toHaveCount(2)
      await expect(composer.locator('.attachment-list')).toHaveCount(0)
      await page.screenshot({ path: testInfo.outputPath('sent-attachment.png') })
    },
  )
}

test('failed indexing preserves the draft and allows removing the file', async ({ page }) => {
  await authenticate(page)
  await page.route('**/api/documents', (route) =>
    route.fulfill({
      status: 202,
      json: { ...document, status: 'failed', error: 'No readable text was found.' },
    }),
  )
  await page.route('**/api/documents/' + id, (route) => route.fulfill({ status: 204 }))
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Keep my draft')
  await page.getByLabel('Upload documents', { exact: true }).setInputFiles({
    name: 'evidence.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\n'),
  })
  await expect(page.getByRole('alert')).toContainText('No readable text')
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Remove evidence.pdf' }).click()
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue(
    'Keep my draft',
  )
})

test('document citations open originals with authentication', async ({ page }) => {
  await authenticate(page)
  let authorization = ''
  await page.route('**/api/documents/' + id + '/content', (route) => {
    authorization = route.request().headers().authorization
    return route.fulfill({
      contentType: 'application/pdf',
      body: Buffer.from('%PDF-1.7\n%%EOF'),
    })
  })
  await page.route('**/chat/stream', (route) => {
    const url = new URL(route.request().url()).origin + '/api/documents/' + id + '/content?page=2'
    return route.fulfill({
      contentType: 'text/event-stream',
      body: sse([
        { type: 'thread_id', data: 'citation-thread' },
        {
          type: 'sources',
          data: {
            source: {
              title: 'evidence.pdf - Page 2',
              url,
              snippet: 'Evidence from the uploaded file.',
            },
          },
        },
        { type: 'token', data: 'The file describes a limitation. [1](' + url + ')' },
        { type: 'chat_complete', data: {} },
      ]),
    })
  })
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Find evidence')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const report = page.getByRole('article', { name: 'Assistant response' })
  await report.locator('details.report-sources > summary').click()
  await report.getByRole('button', { name: 'Source 1: evidence.pdf - Page 2' }).click()
  const popup = page.waitForEvent('popup')
  await page
    .getByRole('dialog', { name: 'Source 1 preview' })
    .getByRole('link', { name: 'Open original', exact: true })
    .click()
  const tab = await popup
  await expect.poll(() => authorization).toBe('Bearer saved-research-test')
  await expect.poll(() => tab.url()).toContain('blob:')
  await tab.close()
})

test('saved conversation restores attachments only on their original question', async ({
  page,
}) => {
  await authenticate(page)
  await page.route('**/conversations', (route) =>
    route.fulfill({
      json: [
        {
          thread_id: 'document-thread',
          title: 'Read my document',
          created_at: new Date().toISOString(),
        },
      ],
    }),
  )
  await page.route('**/conversations/document-thread', (route) =>
    route.fulfill({
      json: {
        messages: [
          {
            role: 'user',
            content: 'Read my document',
            attachments: [{ id, filename: 'evidence.pdf' }],
          },
          { role: 'assistant', content: 'The document describes two limitations.' },
          { role: 'user', content: 'Explain the second limitation.' },
          { role: 'assistant', content: 'Scanned tables have lower recall.' },
        ],
      },
    }),
  )
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Read my document', exact: true })).toBeVisible()
  await selectSavedResearch(page, 'Read my document')
  await expect(page.locator('.user-message')).toHaveCount(2)
  await expect(
    page.locator('.user-message').first().getByRole('link', { name: 'Open evidence.pdf' }),
  ).toBeVisible()
  await expect(page.locator('.user-message').last().locator('.message-attachments')).toHaveCount(0)
  await expect(page.locator('.query-composer .attachment-list')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Remove evidence.pdf' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Read my document', exact: true })).toBeVisible()
  await selectSavedResearch(page, 'Read my document')
  await expect(page.getByRole('link', { name: 'Open evidence.pdf' })).toHaveCount(1)
})

test('research keeps the sent document beside its query through plan approval', async ({
  page,
}) => {
  await authenticate(page)
  await page.route('**/api/documents', (route) =>
    route.fulfill({
      status: 202,
      json: { ...document, status: 'ready', pages: 2 },
    }),
  )
  await page.route('**/chat/stream', (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      mode: 'deep_research',
      document_ids: [id],
    })
    return route.fulfill({
      contentType: 'text/event-stream',
      body: sse([
        { type: 'thread_id', data: 'research-document-thread' },
        {
          type: 'deep_research_plan',
          data: {
            plan: {
              research_topic: 'Document evidence',
              objective: 'Evaluate the document',
              research_questions: [
                'Summarize findings',
                'Evaluate limitations',
                'Compare evidence',
              ],
            },
          },
        },
      ]),
    })
  })
  await page.route('**/deep-research/approve', (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      thread_id: 'research-document-thread',
      approved: true,
    })
    return route.fulfill({
      contentType: 'text/event-stream',
      body: sse([
        { type: 'deep_research_started', data: { run_id: 'document-run' } },
        {
          type: 'deep_research_progress',
          data: { event: 'report_token', content: 'The document identifies two limitations.' },
        },
        { type: 'deep_research_complete', data: { status: 'completed' } },
      ]),
    })
  })
  await page.goto('/?view=research')
  await page.getByLabel('Upload documents', { exact: true }).setInputFiles({
    name: 'evidence.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7'),
  })
  await expect(page.getByText('Ready', { exact: true })).toBeVisible()
  const input = page.getByRole('textbox', { name: 'Research question', exact: true })
  await input.fill('Research the uploaded document')
  await input.press('Enter')
  await expect(page.getByRole('button', { name: 'Start research', exact: true })).toBeVisible()
  await expect(
    page.locator('.user-message').getByRole('link', { name: 'Open evidence.pdf' }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove evidence.pdf' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Start research', exact: true }).click()
  await expect(page.locator('[data-run-status="completed"]')).toBeVisible()
  await expect(
    page.locator('.user-message').getByRole('link', { name: 'Open evidence.pdf' }),
  ).toBeVisible()
  await expect(page.locator('.query-composer .attachment-list')).toHaveCount(0)
})
