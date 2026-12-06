import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('e2e-signed-out', 'true')
  })
})

test('signed-out visitors try the app on sample data, without AI', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const banner = page.getByRole('complementary', { name: 'Demo' })
  await expect(banner).toContainText('nothing is saved')
  await expect(banner.getByRole('button', { name: 'Sign up' })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Today', level: 1 }),
  ).toBeVisible()
  // The minimal browser-test seed gives way to the demo's sample household.
  await expect(page.getByText('Seeded breakfast')).toHaveCount(0)

  await page.getByRole('button', { name: 'Log meal', exact: true }).click()
  await expect(page.getByLabel('Meal name')).toBeVisible()
  await expect(page.getByRole('button', { name: /Describe/ })).toHaveCount(0)
  await page.getByLabel('Meal name').fill('Demo snack')
  await page.getByRole('button', { name: 'Quick calories' }).click()
  await page.getByLabel('Quick add name').fill('Banana')
  await page.getByLabel('Quick add calories').fill('105')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page
    .getByRole('button', { name: 'Save meal (1 food)', exact: true })
    .click()
  await expect(banner).toContainText('Demo · your meal isn’t saved')
  await expect(page.getByRole('button', { name: /Demo snack/ })).toBeVisible()

  await page.goto('/history')
  await expect(banner).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'History', level: 1 }),
  ).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/settings')
  await expect(page.getByText('Not signed in')).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Delete account/ }),
  ).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a device someone signed in on asks them to sign in again', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('calorie-counter:signed-in-before', 'true')
  })
  await page.goto('/')
  // The demo's sample household would read as someone else's data.
  await expect(page.getByText('You’re signed out')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Sign in to continue' }),
  ).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Demo' })).toHaveCount(0)
})
