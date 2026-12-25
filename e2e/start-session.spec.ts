import { chmod, mkdir, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { expect, test } from '@playwright/test'
import { chooseSecretary, launch, makeHome } from './app'

test('a session starts with the agents the user adds, and says why it cannot', async () => {
  const home = await makeHome()
  const project = await home.folder('my-site')
  // Two CLIs that do nothing, where their installers put them.
  const agy = join(home.root, '.local/bin/agy')
  for (const file of [agy, join(home.root, '.grok/bin/grok')]) {
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, '#!/bin/sh\n')
    await chmod(file, 0o755)
  }
  // Away from the user's own CLIs and accounts.
  const app = await launch(home, project, {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: home.root,
    SHELL: '/bin/sh'
  })
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await page.getByRole('button', { name: 'Greenfield' }).click()

    // 1. Start session waits for the goal, then for two agents or more, and says so.
    const start = page.getByRole('button', { name: 'Start session' })
    await expect(page.getByText('Write what you want.')).toBeVisible()
    await page.getByRole('textbox', { name: 'What you want' }).fill('A shop that sells tea.')
    await expect(page.getByText('Add 2 agents or more.')).toBeVisible()
    await expect(start).toBeDisabled()
    await page.getByRole('button', { name: 'Add Agent for Antigravity' }).click()
    const addGrok = page.getByRole('button', { name: 'Add Agent for Grok' })
    await addGrok.click()
    await addGrok.click()
    // One list for the agents of every CLI, in the order they were added.
    const team = page.getByRole('list', { name: 'Agents of the session' })
    await expect(team.getByRole('textbox', { name: 'Name' })).toHaveCount(3)
    await team.getByRole('textbox', { name: 'Name' }).nth(2).fill('Critic')
    // Every session has a secretary: Start waits for its CLI too.
    await expect(page.getByText('Choose the CLI of the secretary.')).toBeVisible()
    await expect(start).toBeDisabled()
    await chooseSecretary(page, 'Grok')
    await expect(start).toBeEnabled()

    // 2. A CLI gone since the form looked: the dialog names it, and the form stays.
    await rm(agy)
    await start.click()
    const dialog = page.getByRole('alertdialog', { name: 'The session could not start' })
    await expect(dialog).toContainText('Antigravity: the “agy” command is not installed.')
    await dialog.getByRole('button', { name: 'OK' }).click()
    await expect(dialog).toHaveCount(0)

    // 3. Without its agent, the two Grok agents are enough: the goal is the user's first message.
    await page.getByRole('button', { name: 'Remove Antigravity 1' }).click()
    await start.click()
    const discussion = page.getByRole('log', { name: 'Discussion' })
    await expect(discussion.getByText('A shop that sells tea.')).toBeVisible()

    // 4. Close session: back to the project, where the session is kept.
    await page.getByRole('button', { name: 'Close session' }).click()
    await expect(page.getByRole('heading', { name: 'my-site' })).toBeVisible()
    const kept = page.getByRole('list', { name: 'Sessions of this project' })
    await expect(kept.getByText('A shop that sells tea.')).toBeVisible()

    // 5. Open it again: the same session, with what happened in it.
    await kept.getByRole('button', { name: 'Open' }).click()
    await expect(
      page.getByRole('log', { name: 'Discussion' }).getByText('A shop that sells tea.')
    ).toBeVisible()
    await page.getByRole('button', { name: 'Close session' }).click()

    // 6. Rename it: the list shows the new name, kept in the main process.
    await page.getByRole('button', { name: 'Rename the session A shop that sells tea.' }).click()
    await page.getByRole('textbox', { name: 'Name' }).fill('Tea shop')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(kept.getByText('Tea shop', { exact: true })).toBeVisible()

    // 7. Delete it, once confirmed: it is gone from the list.
    await page.getByRole('button', { name: 'Delete the session Tea shop' }).click()
    await page.getByRole('button', { name: 'Delete session' }).click()
    await expect(kept).toBeHidden()
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
