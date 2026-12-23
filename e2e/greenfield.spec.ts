import { mkdir, readdir, writeFile } from 'fs/promises'
import { join } from 'path'
import { expect, test } from '@playwright/test'
import { launch, makeHome } from './app'

// A greenfield session starts from an empty folder: one that holds something
// is emptied first, to the Trash, and only once the user agrees.

test('greenfield asks before it empties a folder that holds something, then opens the form', async () => {
  const home = await makeHome()
  const project = await home.folder('old-site')
  await mkdir(join(project, '.git'))
  await mkdir(join(project, 'src'))
  await writeFile(join(project, 'src', 'main.ts'), '')
  await writeFile(join(project, 'README.md'), '')
  const trash = await home.folder('trash')

  const app = await launch(home, project)
  try {
    // The Trash of the test: the user's own is not touched.
    await app.evaluate(({ shell }, to) => {
      const { renameSync } = process.getBuiltinModule('fs')
      const { basename, join } = process.getBuiltinModule('path')
      shell.trashItem = async (path) => renameSync(path, join(to, basename(path)))
    }, trash)
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    const files = page.getByRole('list', { name: 'The files of the project' })
    await expect(files.getByText('README.md')).toBeVisible()

    // 1. The question says what the folder holds. Refused, all stays.
    await page.getByRole('button', { name: 'Greenfield' }).click()
    const question = page.getByRole('alertdialog', { name: 'Empty old-site?' })
    await expect(question).toContainText('holds 3 items: .git, README.md, src.')
    await question.getByRole('button', { name: 'Keep it' }).click()
    await expect(question).toBeHidden()
    expect((await readdir(project)).sort()).toEqual(['.git', 'README.md', 'src'])
    await expect(page.getByRole('textbox', { name: 'What you want' })).toBeHidden()

    // 2. Agreed: all goes to the Trash, hidden folders too, and the form opens.
    await page.getByRole('button', { name: 'Greenfield' }).click()
    await question.getByRole('button', { name: 'Move all to Trash' }).click()
    await expect(page.getByRole('textbox', { name: 'What you want' })).toBeVisible()
    expect(await readdir(project)).toEqual([])
    expect((await readdir(trash)).sort()).toEqual(['.git', 'README.md', 'src'])

    // 3. Back on the project, its files show the folder as it is now, and nothing is asked again.
    await page.getByRole('button', { name: 'Back to the project' }).click()
    await expect(files.getByText('README.md')).toHaveCount(0)
    await page.getByRole('button', { name: 'Greenfield' }).click()
    await expect(page.getByRole('textbox', { name: 'What you want' })).toBeVisible()
    await expect(question).toBeHidden()
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
