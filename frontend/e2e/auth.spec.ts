import { expect, test } from '@playwright/test'

for (const path of ['/', '/?view=chat', '/?view=research']) {
  test('authentication is required at ' + path, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'New here? Create an account' })).toBeVisible()
    await expect(page.locator('.research-shell')).toHaveCount(0)
  })
}

test('an invalid session cannot enter the workspace', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('access_token', 'expired-token'))
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 401,
      json: { detail: 'Invalid authentication credentials' },
    }),
  )
  await page.goto('/')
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
      await page.goto('/')
      if (register) await page.getByRole('button', { name: 'New here? Create an account' }).click()
      await page.getByLabel('Username', { exact: true }).fill(user.username)
      await page.getByLabel('Password', { exact: true }).fill('StrongTestPassword123')
      await page
        .getByRole('button', { name: register ? 'Create account' : 'Sign in', exact: true })
        .click()
      await expect(page.locator('.research-shell')).toBeVisible()
      await expect(page.locator('.account-row')).toContainText(user.username)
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
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Find evidence')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page.locator('.research-shell')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBeNull()
})

for (const scenario of [
  { path: '/?mock=1', clean: '/', signedIn: false },
  {
    path: '/?mock=1&view=research&speed=30#research-main',
    clean: '/?view=research#research-main',
    signedIn: false,
  },
  {
    path: '/?mock=1&view=research&speed=30#research-main',
    clean: '/?view=research#research-main',
    signedIn: true,
  },
]) {
  test(
    'cleans obsolete URL parameters for ' +
      (scenario.signedIn ? 'a signed-in user' : 'a visitor') +
      ' at ' +
      scenario.path,
    async ({ page }) => {
      if (scenario.signedIn) {
        await page.addInitScript(() =>
          localStorage.setItem('access_token', 'navigation-test-token'),
        )
        await page.route('**/api/auth/me', (route) =>
          route.fulfill({ json: { id: 707, username: 'Researcher' } }),
        )
        await page.route('**/conversations', (route) => route.fulfill({ json: [] }))
      }
      await page.goto(scenario.path)
      await expect(page).toHaveURL(new URL(scenario.clean, page.url()).href)
      if (scenario.signedIn) {
        await expect(page.locator('.research-shell')).toBeVisible()
        await expect(page.getByLabel('Research question', { exact: true })).toBeVisible()
      } else {
        await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
        await expect(page.locator('.research-shell')).toHaveCount(0)
      }
    },
  )
}
