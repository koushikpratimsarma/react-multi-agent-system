import { expect, test } from '@playwright/test'
import { openSavedResearch } from './support/savedResearch'

for (const width of [1440, 390]) {
  test(
    'progress stays in compact expandable rows at width ' + width,
    async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 })
      await openSavedResearch(page)
      await page.locator('.thinking-disclosure > summary').click()
      const row = page.locator('[data-tool-id="search-1"]')
      const other = page.locator('[data-tool-id="search-2"]')
      await expect(row.locator('.tool-expanded')).not.toBeVisible()
      await expect(row.locator('.tool-result-count')).not.toBeVisible()
      const layout = await row.evaluate((element) => {
        const summary = element.querySelector('summary')!
        const rect = element.getBoundingClientRect()
        return {
          height: rect.height,
          withinViewport: rect.right <= innerWidth - 16,
          summaryHeight: summary.getBoundingClientRect().height,
          border: getComputedStyle(element).borderWidth,
          wraps: getComputedStyle(summary).flexWrap,
          overflows: element.scrollWidth > element.clientWidth,
        }
      })
      expect(layout.height).toBeLessThanOrEqual(40)
      expect(layout.summaryHeight).toBeLessThanOrEqual(40)
      expect(layout.border).toBe('0px')
      expect(layout.wraps).toBe('nowrap')
      expect(layout.overflows).toBe(false)
      expect(layout.withinViewport).toBe(true)
      await expect(other.locator('.tool-expanded')).not.toBeVisible()
      await row.locator('summary').focus()
      await page.keyboard.press('Enter')
      await expect(row.locator('.tool-result-count')).toHaveText('5 results')
      await expect(row.locator('.output-preview')).toBeVisible()
      await expect(other.locator('.tool-expanded')).not.toBeVisible()
      await row.locator('summary').focus()
      await page.keyboard.press('Enter')
      await expect(row.locator('.tool-expanded')).not.toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('compact-progress.png'), fullPage: true })
    },
  )
}
