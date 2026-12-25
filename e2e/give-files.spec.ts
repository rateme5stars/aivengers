import { readdir, readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { expect, test } from '@playwright/test'
import { projectFolder } from '../src/main/session/store'
import { chooseSecretary, FAKE_AGY_FIELDS, installFakeAgy, launch, makeHome } from './app'

// The files the user gives every agent with the goal, and those of one agent:
// the session keeps its own copy, each agent reads what it was given from
// inside its fence, and the copy goes with the session.

test('the files given with the goal reach their agents, and go with the session', async () => {
  test.setTimeout(120_000)
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  const mockup = join(await home.folder('downloads'), 'mockup.png')
  await writeFile(mockup, 'a picture')
  const costs = join(home.root, 'downloads', 'costs.xlsx')
  await writeFile(costs, 'numbers')
  const agy = await installFakeAgy(home)
  // Away from the user's own CLIs and accounts.
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  const app = await launch(home, project, env)
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await page.getByRole('button', { name: 'Greenfield' }).click()
    await page.getByRole('textbox', { name: 'What you want' }).fill('A shop that sells tea.')

    // 1. The file, chosen in the dialog of the system, shows by its name.
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, mockup)
    await page.getByRole('button', { name: 'Attach files for every agent…' }).click()
    const attached = page.getByRole('list', { name: 'Files attached for every agent' })
    await expect(attached.getByText('mockup.png')).toBeVisible()

    const add = page.getByRole('button', { name: 'Add Agent for Antigravity' })
    await add.click()
    await add.click()
    const team = page.getByRole('list', { name: 'Agents of the session' })
    for (const index of [0, 1]) {
      const row = team.getByRole('listitem').nth(index)
      for (const [field, option] of [
        ['Model', 'Fake Model'],
        ['Effort', 'low'],
        ['Permission mode', 'accept-edits']
      ]) {
        await row.getByRole('combobox', { name: field }).click()
        await page.getByRole('option', { name: option, exact: true }).click()
      }
    }
    // 2. The first agent alone is told and given more.
    const first = team.getByRole('listitem').nth(0)
    await first.getByRole('textbox', { name: 'Private context' }).fill('Look at the prices.')
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, costs)
    await first.getByRole('button', { name: 'Attach files for Antigravity 1…' }).click()
    await expect(first.getByText('costs.xlsx')).toBeVisible()
    await chooseSecretary(page, 'Antigravity', FAKE_AGY_FIELDS)
    await page.getByRole('button', { name: 'Start session' }).click()

    // 3. The goal shows with its file, and the session keeps a copy of its own.
    const files = page
      .getByRole('log', { name: 'Discussion' })
      .getByRole('list', { name: 'Files with the message' })
    await expect(files.getByText('mockup.png')).toBeVisible()
    const kept = join(home.data, projectFolder(project))
    const [id] = await readdir(kept)
    const copy = join(kept, id, 'uploads', 'shared', 'mockup.png')
    expect(await readFile(copy, 'utf8')).toBe('a picture')

    // 4. Each agent gets the goal with the copy's path, and reads it; the first its own file too.
    await expect
      .poll(async () => (await agy.asked()).filter((line) => line === 'read mockup.png yes'))
      .toHaveLength(2)
    expect(await agy.asked()).toContain(`- ${copy}`)
    const own = join(kept, id, 'uploads', 'antigravity-1', 'costs.xlsx')
    expect(await agy.asked()).toContain(`- ${own}`)
    expect((await agy.asked()).filter((line) => line === 'read costs.xlsx yes')).toHaveLength(1)
    expect((await agy.asked()).filter((line) => line === 'Look at the prices.')).toHaveLength(1)
    // The other agent cannot read it, even knowing where it is.
    if (process.platform === 'darwin') {
      await page.getByRole('button', { name: 'Antigravity 2', exact: true }).click()
      await page
        .getByRole('textbox', { name: 'Private message to Antigravity 2' })
        .fill(`read ${own}`)
      await page.getByRole('button', { name: 'Send' }).click()
      await expect.poll(agy.asked).toContain('read costs.xlsx no')
    }
    // Inside the fence, the rest of the app's data stays closed.
    if (process.platform === 'darwin') {
      expect((await agy.asked()).filter((line) => line === 'read session.json no')).toHaveLength(2)
    }

    // 5. Deleted, the session takes its files with it.
    await page.getByRole('button', { name: 'Close session' }).click()
    await page.getByRole('button', { name: 'Delete the session A shop that sells tea.' }).click()
    await page.getByRole('button', { name: 'Delete session' }).click()
    // The dialog stays while the conversations of the agents go.
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Delete the session A shop that sells tea.' })
    ).toHaveCount(0)
    expect(await readdir(home.data)).not.toContain(projectFolder(project))
  } finally {
    await app.close()
    await home.remove()
  }
})
