import { expect, test } from '@playwright/test'
import { authenticate } from './support/savedResearch'

for (const width of [1440, 390]) {
  test(
    'footnote markers and return arrows are removed while source links remain at width ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 })
      await authenticate(page)
      await page.route('**/chat/stream', (route) =>
        route.fulfill({
          contentType: 'text/event-stream',
          body: [
            {
              type: 'token',
              data: 'A supported claim[^1]. A related claim[^1].\n\n[^1]: [Original evidence](https://example.org/paper)',
            },
            { type: 'chat_complete', data: {} },
          ]
            .map((event) => 'data: ' + JSON.stringify(event) + '\n\n')
            .join(''),
        }),
      )
      await page.goto('/?view=chat')
      await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Find evidence')
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      const report = page.getByRole('article', { name: 'Assistant response' })
      await expect(report.getByRole('link', { name: 'Original evidence' })).toHaveCount(2)
      await expect(report.locator('sup, [data-footnotes], a[data-footnote-backref]')).toHaveCount(0)
      await expect(report.getByText('Footnotes', { exact: true })).toHaveCount(0)
      for (const link of await report.getByRole('link', { name: 'Original evidence' }).all())
        await expect(link).toHaveAttribute('href', 'https://example.org/paper')
    },
  )
}
