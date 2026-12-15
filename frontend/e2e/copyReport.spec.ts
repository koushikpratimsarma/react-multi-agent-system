import { expect, test } from '@playwright/test'
import { authenticate } from './support/savedResearch'

for (const width of [1440, 390]) {
  test(
    'copies the entire formatted answer without the source appendix at width ' + width,
    async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'])
      await page.setViewportSize({ width, height: 1000 })
      await authenticate(page)
      const paragraphs = Array.from(
        { length: 500 },
        (_, index) =>
          'Paragraph ' + index + ': ' + 'Evidence with caf\u00e9 and \u03b1. '.repeat(45),
      )
      const answer = [
        '# Full answer',
        '**Key finding**',
        'Paper reference [arXiv:2507.21046].',
        ...paragraphs,
        '| Method | Result |\n| --- | --- |\n| OCR | Available |',
        'FINAL RESPONSE PARAGRAPH',
        '## Sources',
        '[Evidence](https://example.org/evidence)',
      ].join('\n\n')
      await page.route('**/chat/stream', (route) =>
        route.fulfill({
          contentType: 'text/event-stream',
          body: [
            { type: 'thread_id', data: 'copy-thread' },
            ...[answer.slice(0, 2000), answer.slice(2000)].map((data) => ({ type: 'token', data })),
            { type: 'chat_complete', data: {} },
          ]
            .map((event) => 'data: ' + JSON.stringify(event) + '\n\n')
            .join(''),
        }),
      )
      await page.goto('/')
      await page
        .getByRole('textbox', { name: 'Message', exact: true })
        .fill('Research the evidence')
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      const report = page.getByRole('article', { name: 'Assistant response' })
      await expect(report.getByText('FINAL RESPONSE PARAGRAPH', { exact: true })).toBeAttached()
      await expect(report.locator('.report-sources')).not.toHaveAttribute('open')
      await expect(
        report.getByRole('link', { name: 'arXiv:2507.21046', exact: true }),
      ).toHaveAttribute('href', 'https://arxiv.org/abs/2507.21046')
      await report.getByRole('button', { name: 'Copy response', exact: true }).click()
      await expect(report.getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
      const copied = await page.evaluate(async () => {
        const items = await navigator.clipboard.read()
        const item = items[0]
        return {
          text: (await (await item.getType('text/plain')).text()).replace(/\r\n/g, '\n'),
          html: await (await item.getType('text/html')).text(),
        }
      })
      expect(copied.text.startsWith('Full answer\n\nKey finding')).toBe(true)
      for (const paragraph of paragraphs) expect(copied.text).toContain(paragraph.trim())
      expect(copied.text).toContain('FINAL RESPONSE PARAGRAPH')
      expect(copied.text).not.toContain('Evidence (https://example.org/evidence)')
      expect(copied.text).not.toMatch(/^#{1,6} /m)
      expect(copied.html).toContain('<strong>Key finding</strong>')
      expect(copied.html).toContain('<table>')
      expect(copied.html).not.toContain('https://example.org/evidence')
      expect(copied.text).not.toContain('Download PDF')
      expect(copied.text).not.toContain('claim verification')
      expect(copied.text).toContain('arXiv:2507.21046 (https://arxiv.org/abs/2507.21046)')
      // Paste into Gyanesh's real composer to catch silent input truncation.
      const composer = page.getByRole('textbox', { name: 'Message', exact: true })
      await composer.focus()
      await page.keyboard.press('ControlOrMeta+V')
      await expect(composer).toHaveValue(copied.text)
      expect(
        await composer.evaluate((element) => (element as HTMLTextAreaElement).value.length),
      ).toBe(copied.text.length)
      await composer.fill('')
      // Exercise a real paste rather than only inspecting the clipboard API result.
      await page.evaluate(() => {
        const field = document.createElement('textarea')
        field.id = 'paste-check'
        document.body.append(field)
      })
      await page.locator('#paste-check').focus()
      await page.keyboard.press('ControlOrMeta+V')
      await expect(page.locator('#paste-check')).toHaveValue(copied.text)
      await page.evaluate(() => {
        const editor = document.createElement('div')
        editor.id = 'rich-paste-check'
        editor.contentEditable = 'true'
        document.body.append(editor)
      })
      await page.locator('#rich-paste-check').focus()
      await page.keyboard.press('ControlOrMeta+V')
      await expect(page.locator('#rich-paste-check')).toContainText('FINAL RESPONSE PARAGRAPH')
      const pastedText = await page.locator('#rich-paste-check').textContent()
      for (const paragraph of paragraphs) expect(pastedText).toContain(paragraph.trim())
      await expect(
        page.locator('#rich-paste-check a[href="https://arxiv.org/abs/2507.21046"]'),
      ).toHaveCount(1)
    },
  )
}

test('copies a complete long answer when both clipboard APIs are blocked', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await authenticate(page)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async () => {
          throw new Error('Formatted clipboard blocked')
        },
        writeText: async () => {
          throw new Error('Text clipboard blocked')
        },
      },
    })
  })
  const body = 'Complete evidence paragraph. '.repeat(5000) + 'FINAL PARAGRAPH'
  await page.route('**/chat/stream', (route) =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: [
        { type: 'token', data: '# Answer\n\n' + body },
        { type: 'chat_complete', data: {} },
      ]
        .map((event) => 'data: ' + JSON.stringify(event) + '\n\n')
        .join(''),
    }),
  )
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Review evidence')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByRole('button', { name: 'Copy response', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
  await page.evaluate(() => {
    const target = document.createElement('textarea')
    target.id = 'fallback-paste'
    document.body.append(target)
  })
  await page.locator('#fallback-paste').focus()
  await page.keyboard.press('ControlOrMeta+V')
  await expect(page.locator('#fallback-paste')).toHaveValue('Answer\n\n' + body)
})
