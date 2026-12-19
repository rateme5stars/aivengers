import { stat } from 'fs/promises'
import { expect, test } from '@playwright/test'
import { launch, makeHome } from './app'

test('a project can be renamed, and removed from the list without touching its folder', async () => {
  const home = await makeHome()
  const project = await home.folder('my-site')

  let app = await launch(home, project)
  try {
    let page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await page.getByRole('button', { name: 'Back to projects' }).click()

    // 1. Rename: the list shows the new name.
    await page.getByRole('button', { name: 'Rename my-site' }).click()
    await page.getByRole('textbox', { name: 'Name' }).fill('Shop')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('button', { name: 'Open Shop' })).toBeVisible()

    // 2. After a restart the name stays, on the list and on the project's screen.
    await app.close()
    app = await launch(home, project)
    page = await app.firstWindow()
    await page.getByRole('button', { name: 'Open Shop' }).click()
    await expect(page.getByRole('heading', { name: 'Shop' })).toBeVisible()
    await page.getByRole('button', { name: 'Back to projects' }).click()

    // 3. Remove: the user confirms, the project leaves the list, its folder stays.
    await page.getByRole('button', { name: 'Remove Shop' }).click()
    await expect(page.getByText('Remove Shop?')).toBeVisible()
    await page.getByRole('button', { name: 'Remove project' }).click()
    await expect(page.getByText('Recent projects')).toHaveCount(0)
    expect((await stat(project)).isDirectory()).toBe(true)
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
