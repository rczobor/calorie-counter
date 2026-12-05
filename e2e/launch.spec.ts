import { expect, test } from '@playwright/test'

// `?e2eHold=session` keeps sign-in pending, so anything Today shows comes
// from the device's copy of the last visit. Waiting shows the placeholder.
const waiting = '[data-page-placeholder]'

test('a launch shows the last-seen Today while sign-in starts', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto('/?e2eHold=session')
  // A first launch has no copy to show.
  await expect(page.locator(waiting)).toBeVisible()
  await expect(page.getByText('Seeded breakfast')).toHaveCount(0)

  await page.goto('/')
  await expect(page.getByText('Seeded breakfast')).toBeVisible()
  // The copy is saved when the app is put away or closed.
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))

  await page.goto('/?e2eHold=session')
  await expect(page.getByText('Seeded breakfast')).toBeVisible()
  await expect(page.getByRole('status').getByText('Updating…')).toBeAttached()
  // Other pages read more than the copy keeps, so they wait for sign-in.
  await page.goto('/history?e2eHold=session')
  await expect(page.locator(waiting)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'History' })).toHaveCount(0)

  // Signing out leaves nothing of the account's day on the device.
  await page.evaluate(() => localStorage.setItem('e2e-signed-out', 'true'))
  await page.goto('/')
  await expect(page.getByRole('complementary', { name: 'Demo' })).toBeVisible()
  await page.evaluate(() => localStorage.removeItem('e2e-signed-out'))
  await page.goto('/?e2eHold=session')
  await expect(page.locator(waiting)).toBeVisible()
  await expect(page.getByText('Seeded breakfast')).toHaveCount(0)
  expect(errors).toEqual([])
})
