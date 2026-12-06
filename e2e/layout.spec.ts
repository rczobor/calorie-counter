import { expect, test } from '@playwright/test'

test('fitting content stays compact while a short viewport keeps all controls reachable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/')
  await expect(page.getByText('Seeded breakfast')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(
    1000,
  )
  await page.setViewportSize({ width: 1440, height: 400 })
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight),
  ).toBeGreaterThan(400)
  const meal = page.getByRole('button', { name: /Seeded breakfast/ })
  await meal.scrollIntoViewIfNeeded()
  await expect(meal).toBeInViewport()
})

test('a day without meals keeps the meal action without placeholder copy', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByText('Seeded breakfast')).toBeVisible()
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(page.getByText('0 / 2100 kcal logged')).toBeVisible()
  await expect(
    page.getByRole('heading', { name: /Alex’s meals/ }),
  ).toBeVisible()
  await expect(page.getByText(/No meals logged/)).toHaveCount(0)
  await expect(
    page.getByText('Open a meal to see portions and nutrition sources.'),
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: /Seeded breakfast/ }),
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Log meal', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

for (const width of [320, 390, 1440]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${width}px ${colorScheme}: discard dialog buttons contain their labels`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme })
      await page.addInitScript(() => {
        localStorage.setItem(
          'calorie-counter:cooking-drafts:e2e-user:e2e-household',
          '{}',
        )
      })
      await page.goto('/cooking')
      await page.getByRole('button', { name: 'Discard old workspace' }).click()
      const dialog = page.getByRole('alertdialog')
      await expect(dialog).toBeVisible()
      const action = dialog.getByRole('button', { name: 'Discard drafts' })
      await expect(action).toBeVisible()
      expect(
        await action.evaluate(
          (button) => button.scrollWidth <= button.clientWidth,
        ),
      ).toBe(true)
      const dialogBox = await dialog.boundingBox()
      for (const button of [
        action,
        dialog.getByRole('button', { name: 'Cancel', exact: true }),
      ]) {
        const box = await button.boundingBox()
        expect(box).not.toBeNull()
        expect(dialogBox).not.toBeNull()
        expect(box!.x).toBeGreaterThanOrEqual(dialogBox!.x)
        expect(box!.x + box!.width).toBeLessThanOrEqual(
          dialogBox!.x + dialogBox!.width,
        )
      }
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(dialog).toHaveCount(0)
    })
  }
}

for (const width of [1440, 390]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${width}px ${colorScheme}: simplified pages and editors fit without horizontal overflow`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 })
      await page.emulateMedia({ colorScheme })
      for (const route of [
        '/',
        '/history',
        '/settings',
        '/settings/archived-meals',
        '/catalog',
        '/catalog?section=ingredients',
        '/cooking',
        '/people',
        '/household',
        '/settings/integrations',
      ]) {
        await page.goto(route)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        const navigation = page.getByRole('navigation', {
          name: 'Primary navigation',
        })
        await expect(navigation.getByRole('link')).toHaveCount(3)
        await expect(
          navigation.getByRole('link', { name: 'Today', exact: true }),
        ).toBeVisible()
        await expect(
          navigation.getByRole('link', { name: 'History', exact: true }),
        ).toBeVisible()
        await expect(
          navigation.getByRole('link', { name: 'Settings', exact: true }),
        ).toBeVisible()
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width)
      }
      await page.goto('/people')
      await page.getByRole('button', { name: 'New person' }).click()
      await expect(page.getByLabel('Person name')).toBeVisible()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
      await page.goto('/')
      // The shell is prerendered; wait for the client-rendered page before acting.
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      // Phones log from the bottom navigation; wider screens use the inline action.
      await page
        .getByRole('button', {
          name: 'Log meal',
          exact: true,
        })
        .click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expect(page.getByLabel('Search foods')).toBeVisible()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
    })
  }
}

test('a landscape iPhone keeps content clear of the notch', async ({
  page,
}) => {
  // Unlike iOS, Chromium applies these insets without viewport-fit=cover, so
  // this covers the side padding but not the viewport opt-in.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', {
    insets: { left: 47, right: 47 },
  })
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const homeBox = await page
    .getByRole('link', { name: 'Calorie Counter' })
    .boundingBox()
  expect(homeBox).not.toBeNull()
  expect(homeBox!.x).toBeGreaterThanOrEqual(47)
})

test('on a phone, the tab highlight settles under the current tab', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const navigation = page.getByRole('navigation', {
    name: 'Primary navigation',
  })
  const highlight = navigation.locator('span[aria-hidden="true"]')
  for (const name of ['Settings', 'History', 'Today']) {
    const tab = navigation.getByRole('link', { name, exact: true })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    // The highlight glides between tabs, so wait for it to settle.
    await expect
      .poll(async () => {
        const [from, to] = await Promise.all([
          highlight.boundingBox(),
          tab.boundingBox(),
        ])
        return (
          from !== null &&
          to !== null &&
          Math.abs(from.x - to.x) < 1 &&
          Math.abs(from.width - to.width) < 1
        )
      })
      .toBe(true)
  }
})

test('in the Log meal sheet, a food and its remove icon share one centre line', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: /Seeded breakfast/ }).click()
  await page.getByRole('button', { name: 'Edit meal', exact: true }).click()
  // The name's line of text, not its box, which may be taller than the text.
  const text = await page
    .getByRole('button', { name: /^Edit Seeded oatmeal/ })
    .evaluate((row) => {
      const range = document.createRange()
      range.selectNodeContents(row.firstElementChild!)
      const line = range.getBoundingClientRect()
      return line.y + line.height / 2
    })
  const icon = await page
    .getByRole('button', { name: 'Remove Seeded oatmeal' })
    .boundingBox()
  expect(icon).not.toBeNull()
  expect(Math.abs(text - (icon!.y + icon!.height / 2))).toBeLessThan(1)
})

test('on a narrow phone, a long word in an opened meal breaks before the amount', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.goto('/')
  await expect(page.getByText('Seeded breakfast')).toBeVisible()
  await page
    .getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name: 'Log meal' })
    .click()
  await page.getByLabel('Meal name').fill('Late snack')
  await page.getByRole('button', { name: 'New food' }).click()
  await page.getByLabel('Custom ingredient name').fill('Schokoknuspermüsli')
  await page.getByLabel('Custom ingredient kcal per 100').fill('400')
  await page.getByLabel('Custom ingredient grams').fill('150')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Save meal (1 food)' }).click()
  await page.getByRole('button', { name: /Late snack/ }).click()
  // The text itself: a word that does not break overflows its own box.
  const [nameRight, amountLeft] = await page
    .getByRole('button', { name: /^Edit Schokoknuspermüsli/ })
    .evaluate((row) => {
      const [name, amount] = row.parentElement!.querySelectorAll('p')
      const text = (part: Element) => {
        const range = document.createRange()
        range.selectNodeContents(part)
        return range.getBoundingClientRect()
      }
      return [text(name).right, text(amount).left]
    })
  expect(nameRight).toBeLessThanOrEqual(amountLeft)
})
