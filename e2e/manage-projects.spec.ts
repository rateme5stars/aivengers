import { readdir, stat } from 'fs/promises'
import { expect, test } from '@playwright/test'
import { projectFolder } from '../src/main/session/store'
import { chooseSecretary, FAKE_AGY_FIELDS, installFakeAgy, launch, makeHome } from './app'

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

test('a project removed from the list takes its sessions and their conversations with it', async () => {
  test.setTimeout(120_000)
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  const agy = await installFakeAgy(home)
  // Away from the user's own CLIs and accounts.
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  const app = await launch(home, project, env)
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()

    // 1. A session with two agents: each has a conversation in agy.
    await page.getByRole('button', { name: 'Greenfield' }).click()
    await page.getByRole('textbox', { name: 'What you want' }).fill('A shop that sells tea.')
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
    await chooseSecretary(page, 'Antigravity', FAKE_AGY_FIELDS)
    await page.getByRole('button', { name: 'Start session' }).click()
    const opened = async (): Promise<string[]> =>
      (await agy.asked()).flatMap((line) => /^new (\S+)$/.exec(line)?.[1] ?? [])
    await expect.poll(async () => (await opened()).length).toBe(2)

    // The session is written a moment after it starts.
    await expect.poll(() => readdir(home.data)).toContain(projectFolder(project))

    // 2. Removed while its session is kept: the session and both conversations go.
    await page.getByRole('button', { name: 'Close session' }).click()
    await page.getByRole('button', { name: 'Back to projects' }).click()
    await page.getByRole('button', { name: 'Remove tea-shop' }).click()
    await page.getByRole('button', { name: 'Remove project' }).click()
    await expect(page.getByText('Recent projects')).toHaveCount(0)
    expect((await agy.asked()).filter((line) => line.startsWith('forget ')).sort()).toEqual(
      (await opened()).map((id) => `forget ${id}`).sort()
    )
    // Nothing of the project is left in the app's data, and its folder stays.
    expect(await readdir(home.data)).not.toContain(projectFolder(project))
    expect((await stat(project)).isDirectory()).toBe(true)

    // 3. Opened again, the project has no session.
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await expect(page.getByRole('list', { name: 'Sessions of this project' })).toHaveCount(0)
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
