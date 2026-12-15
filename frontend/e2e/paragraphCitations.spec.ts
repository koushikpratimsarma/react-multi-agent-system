import { expect, test } from '@playwright/test'
import { authenticate } from './support/savedResearch'

for (const width of [1440, 390]) {
  test('paragraph citations select their own evidence at width ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await authenticate(page)
    await page.route('**/chat/stream', (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: [
          { type: 'thread_id', data: 'paragraph-sources' },
          {
            type: 'sources',
            data: {
              source: {
                title: 'Cooling evidence',
                url: 'https://example.org/cooling',
                snippet: 'A cooling result.',
              },
            },
          },
          {
            type: 'sources',
            data: {
              source: {
                title: 'Cost evidence',
                url: 'https://example.org/costs',
                snippet: 'A cost result.',
              },
            },
          },
          {
            type: 'token',
            data: 'The first paragraph explains cooling. [Cooling evidence](https://example.org/cooling)\n\nThe second paragraph explains costs. [Cost evidence](https://example.org/costs)',
          },
          { type: 'chat_complete', data: {} },
        ]
          .map((event) => 'data: ' + JSON.stringify(event) + '\n\n')
          .join(''),
      }),
    )
    await page.goto('/')
    await page
      .getByRole('textbox', { name: 'Message', exact: true })
      .fill('Compare cooling and costs')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const paragraphs = page.locator('.report-content > p')
    await expect(paragraphs).toHaveCount(2)
    for (const [index, title] of ['Cooling evidence', 'Cost evidence'].entries()) {
      const chip = paragraphs
        .nth(index)
        .getByRole('button', { name: new RegExp('Citation .*' + title) })
      await expect(chip).toBeVisible()
      await chip.click()
      const inspector =
        width === 390
          ? page.getByRole('dialog', { name: 'Sources & activity' })
          : page.locator('.inspector-pane')
      await expect(inspector.locator('.source-card.selected')).toContainText(title)
      await expect(
        inspector.locator('.source-card.selected').getByRole('link', { name: 'Open original' }),
      ).toHaveAttribute('href', 'https://example.org/' + (index === 0 ? 'cooling' : 'costs'))
      if (width === 390) await page.keyboard.press('Escape')
    }
  })
}
