import { expect, test } from '@playwright/test'

// Christmas on a phone in light mode, where the night sky, lights and tree
// show on Today.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00'))
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/')
  await expect(page.getByText('Seeded breakfast')).toBeVisible()
})

test('a large font keeps the meals heading clear of the tree and presents', async ({
  page,
}) => {
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '28px'
  })
  const gap = await page.evaluate(() => {
    const heading = Array.from(document.querySelectorAll('h2')).find((h2) =>
      h2.textContent?.includes('meals'),
    )
    const tree = Array.from(document.querySelectorAll('.christmas-tree')).find(
      (svg) => svg.getBoundingClientRect().width > 0,
    )
    if (!heading || !tree) throw new Error('heading or tree missing')
    const text = document.createRange()
    text.selectNodeContents(heading)
    // The presents stand outside the tree's box, so take its parts' edges.
    const decoration = Math.min(
      ...Array.from(
        tree.querySelectorAll('rect, path, ellipse'),
        (part) => part.getBoundingClientRect().left,
      ),
    )
    const words = Math.max(
      ...Array.from(text.getClientRects(), (line) => line.right),
    )
    return decoration - words
  })
  expect(gap).toBeGreaterThan(0)
})

test('the printed page has a readable title and no scenery', async ({
  page,
}) => {
  await page.emulateMedia({ media: 'print' })
  const title = page.locator('.sky-ink h1')
  const color = await title.evaluate((h1) => getComputedStyle(h1).color)
  // Not the white it wears on the sky.
  expect(color).not.toMatch(/oklch\(0\.98/)
  for (const scenery of ['.day-sky', '.string-lights', '.christmas-tree'])
    for (const element of await page.locator(scenery).all())
      await expect(element).toBeHidden()
})

test('focus rings stay light on the night sky', async ({ page }) => {
  for (const control of [
    page.locator('.sky-ink h1 button'),
    page.getByRole('button', { name: 'Previous day' }),
  ]) {
    await control.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(control).toBeFocused()
    // The ring is a box shadow that grows in; once it has its full 3px,
    // read its colour back as sRGB.
    const lightness = () =>
      control.evaluate((button) => {
        const ring = /(\S+\([^)]*\)) 0px 0px 0px 3px/.exec(
          getComputedStyle(button).boxShadow,
        )?.[1]
        const canvas = document.createElement('canvas').getContext('2d')
        if (!ring || !canvas) return 0
        canvas.fillStyle = ring
        canvas.fillRect(0, 0, 1, 1)
        const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data
        return (r + g + b) / 3
      })
    // White at the ring's 40%, not the deep cranberry, which vanishes on navy.
    await expect.poll(lightness).toBeGreaterThan(200)
  }
})

test('a ghost button keeps a white label on the sky until it fills', async ({
  page,
}) => {
  // The seed has too few people for Today's "Load more people" button, so add
  // a button with the ghost variant's classes beside the title.
  await page.locator('.sky-ink h1').evaluate((title) => {
    const button = document.createElement('button')
    button.className = 'hover:bg-muted hover:text-foreground'
    button.textContent = 'Load more people'
    title.after(button)
  })
  const button = page.getByRole('button', { name: 'Load more people' })
  const color = () => button.evaluate((b) => getComputedStyle(b).color)
  expect(await color()).toMatch(/^oklch\(0\.99 /)
  await button.hover()
  expect(await color()).toMatch(/^oklch\(0\.17 /)
})

test('with no one to show, the summary ends above the horizon', async ({
  page,
}) => {
  // A remembered person who is gone leaves the summary as its column's only
  // row, as a new household does.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('calorie-counter:person:'))
        localStorage.setItem(key, 'missing-person')
  })
  await page.reload()
  const message = page.getByText('The selected person is unavailable.')
  await expect(message).toBeVisible()
  const text = await message.boundingBox()
  const horizon = await page.locator('.sky-hero .day-sky-horizon').boundingBox()
  if (!text || !horizon) throw new Error('summary or horizon missing')
  expect(text.y + text.height).toBeLessThanOrEqual(horizon.y)
})
