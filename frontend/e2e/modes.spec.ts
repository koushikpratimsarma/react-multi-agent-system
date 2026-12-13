import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
for (const viewport of [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test(
    'normal chat remains the default and switches with its draft on ' + viewport.name,
    async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.addInitScript(() => localStorage.setItem('access_token', 'mode-switch-test'))
      await page.route('**/api/auth/me', (route) =>
        route.fulfill({ json: { id: 73, username: 'Researcher' } }),
      )
      await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
      let chatRequests = 0
      await page.route('**/chat/stream', async (route) => {
        const body = route.request().postDataJSON()
        expect(body.mode).toBe('chat')
        chatRequests++
        await route.fulfill({
          contentType: 'text/event-stream',
          body: [
            { type: 'thread_id', data: 'normal-chat-thread' },
            { type: 'token', data: 'This is a normal chat response.' },
          ]
            .map((event) => 'data: ' + JSON.stringify(event) + '\n\n')
            .join(''),
        })
      })
      await page.goto('/')
      const modes = page.getByRole('navigation', { name: 'Conversation mode' })
      await expect(modes.getByRole('link', { name: 'Chat', exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      )
      await page
        .getByRole('textbox', { name: 'Message', exact: true })
        .fill('Hello, answer in normal chat.')
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await expect(page.getByText('This is a normal chat response.')).toBeVisible()
      expect(chatRequests).toBe(1)
      const question = 'Now investigate this question in depth.'
      await page.getByRole('textbox', { name: 'Message', exact: true }).fill(question)
      await mkdir('artifacts/screenshots', { recursive: true })
      await page.screenshot({
        path: 'artifacts/screenshots/normal-chat-' + viewport.name + '.png',
        fullPage: true,
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      await modes.getByRole('link', { name: 'Deep research', exact: true }).click()
      await expect(page).toHaveURL(/view=research/)
      await expect(page.getByLabel('Research question', { exact: true })).toHaveValue(question)
      await expect(
        page
          .getByRole('navigation', { name: 'Conversation mode' })
          .getByRole('link', { name: 'Deep research', exact: true }),
      ).toHaveAttribute('aria-current', 'page')
      await page
        .getByRole('navigation', { name: 'Conversation mode' })
        .getByRole('link', { name: 'Chat', exact: true })
        .click()
      await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue(
        question,
      )
      await page.getByRole('button', { name: 'Deep Research', exact: true }).click()
      await expect(page.getByLabel('Research question', { exact: true })).toHaveValue(question)
    },
  )
}
