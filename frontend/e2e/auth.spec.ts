import { expect, test } from '@playwright/test'

for (const path of ['/', '/?mock=1', '/?mock=1&view=research&speed=30']) {
  test('authentication is required at ' + path, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'New here? Create an account' })).toBeVisible()
    await expect(page.getByRole('link', { name: /mock|replay/i })).toHaveCount(0)
    await expect(page.locator('.research-shell')).toHaveCount(0)
  })
}

test('an invalid session cannot enter through the former replay URL', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('access_token', 'expired-token'))
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 401,
      json: { detail: 'Invalid authentication credentials' },
    }),
  )
  await page.goto('/?mock=1')
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBeNull()
  await expect(page.locator('.research-shell')).toHaveCount(0)
})

for (const register of [false, true]) {
  test(
    (register ? 'registration' : 'login') + ' opens the workspace and sign out closes it',
    async ({ page }) => {
      const token = 'authenticated-test-token'
      const user = { id: 55, username: 'RegisteredUser' }
      await page.route('**/api/auth/me', (route) => {
        expect(route.request().headers().authorization).toBe('Bearer ' + token)
        return route.fulfill({ json: user })
      })
      await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
      await page.route('**/api/auth/' + (register ? 'register' : 'login'), (route) => {
        if (register)
          expect(route.request().postDataJSON()).toEqual({
            username: user.username,
            password: 'StrongTestPassword123',
          })
        else
          expect(new URLSearchParams(route.request().postData()!).get('username')).toBe(
            user.username,
          )
        return route.fulfill({ json: { access_token: token, token_type: 'bearer', user } })
      })
      await page.goto('/?mock=1')
      if (register) await page.getByRole('button', { name: 'New here? Create an account' }).click()
      await page.getByLabel('Username', { exact: true }).fill(user.username)
      await page.getByLabel('Password', { exact: true }).fill('StrongTestPassword123')
      await page
        .getByRole('button', { name: register ? 'Create account' : 'Sign in', exact: true })
        .click()
      await expect(page.locator('.research-shell')).toBeVisible()
      await expect(page.locator('.account-row')).toContainText(user.username)
      await expect(page.getByText('Mock replay', { exact: true })).toHaveCount(0)
      expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBe(token)
      await page.getByRole('button', { name: 'Sign out', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
      expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBeNull()
      await expect(page.locator('.research-shell')).toHaveCount(0)
    },
  )
}

test('a protected API rejection returns an authenticated user to login', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('access_token', 'formerly-valid-token'))
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { id: 56, username: 'Researcher' } }),
  )
  await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
  await page.route('**/chat/stream', (route) =>
    route.fulfill({
      status: 401,
      json: { detail: 'Token expired' },
    }),
  )
  await page.goto('/?mock=1')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Find evidence')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page.locator('.research-shell')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBeNull()
})
