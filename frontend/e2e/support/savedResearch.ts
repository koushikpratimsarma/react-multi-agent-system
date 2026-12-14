import { expect, type Page } from '@playwright/test'
import { mockEvents } from '../../src/features/research/fixtures'

export const checkpointKey = 'research-events:v1:live:101'
export const savedTitle = 'How are cities adapting to extreme heat?'

export async function authenticate(page: Page) {
  await page.addInitScript(() => localStorage.setItem('access_token', 'saved-research-test'))
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { id: 101, username: 'Researcher' } }),
  )
  await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
}

export async function selectSavedResearch(page: Page, title = savedTitle) {
  const session = page.getByRole('button', { name: title, exact: true })
  if (!(await session.isVisible()))
    await page.getByRole('button', { name: 'Open sessions' }).click()
  await session.click()
}

export async function openSavedResearch(
  page: Page,
  { cancel = false, title = savedTitle, select = true } = {},
) {
  await authenticate(page)
  const id = 'saved-research'
  const events = mockEvents(id, cancel).map((event) =>
    event.type === 'run_started' ? { ...event, query: title } : event,
  )
  const value = JSON.stringify([
    {
      session: {
        id,
        title,
        loaded: true,
        conversationMode: 'research',
        createdAt: new Date().toISOString(),
      },
      events,
    },
  ])
  await page.addInitScript(
    ({ key, value }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, value)
    },
    { key: checkpointKey, value },
  )
  await page.goto('/?view=research')
  await expect(page.getByLabel('Research question', { exact: true })).toBeVisible()
  if (select) {
    await selectSavedResearch(page, title)
    await expect(
      page.locator('[data-run-status="' + (cancel ? 'cancelled' : 'completed') + '"]'),
    ).toBeVisible()
  }
}
