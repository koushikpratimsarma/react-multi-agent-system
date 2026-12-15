import { expect, test } from '@playwright/test'
import { authenticate } from './support/savedResearch'

for (const width of [1440, 390]) {
  test(
    'sources expand into a compact horizontal strip at width ' + width,
    async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 })
      await authenticate(page)
      await page.route('**/chat/stream', (route) =>
        route.fulfill({
          contentType: 'text/event-stream',
          body: [
            { type: 'thread_id', data: 'source-strip' },
            {
              type: 'token',
              data: 'A supported study finding [1].\n\nA limitation without a supplied link [9].\n\n## Sources\n\n1. [Primary study](https://example.org/study)\n2. [Methods](https://example.org/methods)\n3. [Reference](https://example.org/reference)\n4. [Data](https://example.org/data)',
            },
            { type: 'chat_complete', data: {} },
          ]
            .map((event) => 'data: ' + JSON.stringify(event) + '\n\n')
            .join(''),
        }),
      )
      await page.goto('/')
      await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Explain the study')
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      const report = page.getByRole('article', { name: 'Assistant response' })
      await report.locator('.report-sources > summary').click()
      const strip = report.locator('.report-source-strip')
      await expect(strip).toBeVisible()
      const layout = await strip.evaluate((element) => {
        const children = Array.from(element.children).map((child) => child.getBoundingClientRect())
        return {
          height: element.getBoundingClientRect().height,
          sameRow: children.every((child) => Math.abs(child.top - children[0].top) < 2),
          within: element.getBoundingClientRect().right <= innerWidth,
        }
      })
      expect(layout.height).toBeLessThan(65)
      expect(layout.sameRow).toBe(true)
      expect(layout.within).toBe(true)
      await expect(report).not.toContainText('Source metadata unavailable')
      await report.getByRole('button', { name: 'Source 1: Primary study' }).click()
      const preview = page.getByRole('dialog', { name: 'Source 1 preview' })
      await expect(preview).toBeVisible()
      await expect(preview.getByRole('link', { name: 'Open original' })).toHaveAttribute(
        'href',
        'https://example.org/study',
      )
      expect((await preview.boundingBox())!.width).toBeLessThanOrEqual(300)
      await page.keyboard.press('Escape')
      await page.screenshot({ path: testInfo.outputPath('horizontal-sources.png'), fullPage: true })
    },
  )
}
