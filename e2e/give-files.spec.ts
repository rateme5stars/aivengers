import { readdir, readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { expect, test } from '@playwright/test'
import { projectFolder } from '../src/main/session/store'
import { addFakeAgents, installFakeAgy, launch, makeHome } from './app'

// What the user gives one agent alone when the session starts: the session
// keeps its own copy of the files, the agent reads them from inside its
// fence, no other agent can, and the copy goes with the session.

test('what one agent alone is told and given reaches it, and goes with the session', async () => {
  test.setTimeout(120_000)
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  const costs = join(await home.folder('downloads'), 'costs.xlsx')
  await writeFile(costs, 'numbers')
  const agy = await installFakeAgy(home)
  // Away from the user's own CLIs and accounts.
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  const app = await launch(home, project, env)
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await addFakeAgents(page)

    // 1. The first agent alone is told and given more: the file, chosen in the dialog of
    // the system, shows by its name.
    const team = page.getByRole('list', { name: 'Agents of the session' })
    const first = team.getByRole('listitem').nth(0)
    await first.getByRole('textbox', { name: 'Private context' }).fill('Look at the prices.')
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, costs)
    await first.getByRole('button', { name: 'Attach files for Antigravity 1…' }).click()
    await expect(first.getByText('costs.xlsx')).toBeVisible()
    await page.getByRole('button', { name: 'Start session' }).click()
    const room = page.getByRole('log', { name: 'Room' })
    await expect(room.getByText('Hello, I read your brief.')).toHaveCount(2)

    // 2. The session keeps a copy of its own; the agent gets the copy's path, and reads it.
    const kept = join(home.data, projectFolder(project))
    const [id] = await readdir(kept)
    const own = join(kept, id, 'uploads', 'antigravity-1', 'costs.xlsx')
    expect(await readFile(own, 'utf8')).toBe('numbers')
    expect(await agy.asked()).toContain(`- ${own}`)
    expect((await agy.asked()).filter((line) => line === 'read costs.xlsx yes')).toHaveLength(1)
    expect((await agy.asked()).filter((line) => line === 'Look at the prices.')).toHaveLength(1)

    if (process.platform === 'darwin') {
      // 3. The other agent cannot read it, even knowing where it is.
      const field = page.getByRole('textbox', { name: 'Message to the room' })
      await field.fill(`@Antigravity 2 \nread ${own}`)
      await field.press('Enter')
      await expect.poll(agy.asked).toContain('read costs.xlsx no')
      await expect(room.getByText('I tried to read it.')).toBeVisible()
      // Inside the fence, the rest of the app's data stays closed.
      expect((await agy.asked()).filter((line) => line === 'read session.json no')).toHaveLength(1)
    }

    // 4. Deleted, the session takes its files with it.
    await page.getByRole('button', { name: 'Close session' }).click()
    await page.getByRole('button', { name: 'Delete the session Free session' }).click()
    await page.getByRole('button', { name: 'Delete session' }).click()
    // The dialog stays while the conversations of the agents go.
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Delete the session Free session' })).toHaveCount(
      0
    )
    expect(await readdir(home.data)).not.toContain(projectFolder(project))
  } finally {
    await app.close()
    await home.remove()
  }
})
