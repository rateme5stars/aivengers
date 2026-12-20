import { writeFile } from 'fs/promises'
import { join } from 'path'
import { expect, test } from '@playwright/test'
import { launch, makeHome } from './app'

test('a project opened once is remembered after a restart, with the paths closed in it', async () => {
  const home = await makeHome()
  const project = await home.folder('my-site')
  await writeFile(join(project, 'README.md'), '# my-site\n')

  let app = await launch(home, project)
  try {
    let page = await app.firstWindow()

    // 1. The first run: no recent project yet.
    await expect(page.getByText('Open a project')).toBeVisible()
    await expect(page.getByText('Recent projects')).toHaveCount(0)

    // 2 and 3. Open project: the user picks a folder; its screen opens, with its files.
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await expect(page.getByRole('heading', { name: 'my-site' })).toBeVisible()
    await expect(page.getByText(project)).toBeVisible()
    const files = page.getByRole('list', { name: 'The files of the project' })
    await expect(files.getByText('README.md')).toBeVisible()

    // A path closed to the agents, with why.
    await page.getByRole('checkbox', { name: 'Close README.md to the agents' }).click()
    const why = page.getByRole('textbox', { name: 'Why README.md is closed (optional)' })
    await why.fill('notes for me only')
    await why.press('Enter')
    await expect(page.getByText('1 closed')).toBeVisible()

    // 4. Back: the project is in the list of recent projects.
    await page.getByRole('button', { name: 'Back to projects' }).click()
    await expect(page.getByRole('button', { name: 'Open my-site' })).toBeVisible()

    // 5. After a restart the project is still there, and opens from the list.
    await app.close()
    app = await launch(home, project)
    page = await app.firstWindow()
    await page.getByRole('button', { name: 'Open my-site' }).click()
    await expect(page.getByRole('heading', { name: 'my-site' })).toBeVisible()
    await expect(
      page.getByRole('checkbox', { name: 'Close README.md to the agents' })
    ).toBeChecked()
    await expect(
      page.getByRole('textbox', { name: 'Why README.md is closed (optional)' })
    ).toHaveValue('notes for me only')
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
