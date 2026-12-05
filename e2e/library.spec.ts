import { expect, test } from '@playwright/test'

test('a library editor with unsaved edits asks before the page is left', async ({
  page,
}) => {
  const dialogs: string[] = []
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type())
    void dialog.accept()
  })
  const ingredients = page.locator('main a[href*="section=ingredients"]')
  const editBeans = page.getByRole('button', { name: /^Edit Beans\b/ })
  const name = page.getByLabel('Ingredient name')
  const leave = page.getByRole('alertdialog')

  await page.goto('/catalog')
  await ingredients.click()
  await editBeans.click()
  await name.fill('Black beans')
  await page.goBack()
  await expect(leave).toContainText('Leave without saving?')
  await leave.getByRole('button', { name: 'Cancel' }).click()
  await expect(name).toHaveValue('Black beans')
  await expect(page).toHaveURL(/section=ingredients/)

  await page.goBack()
  await leave.getByRole('button', { name: 'Leave page' }).click()
  await expect(ingredients).toBeVisible()
  await expect(name).toHaveCount(0)

  // Reload asks through the browser's own prompt, but only while edits remain.
  await ingredients.click()
  await editBeans.click()
  await name.fill('Black beans')
  await page.reload()
  expect(dialogs).toEqual(['beforeunload'])
  await editBeans.click()
  await expect(name).toHaveValue('Beans')
  await page.reload()
  await expect(editBeans).toBeVisible()
  expect(dialogs).toEqual(['beforeunload'])
})
