import { readFile } from 'fs/promises'
import { join } from 'path'
import { expect, test } from '@playwright/test'
import { addFakeAgents, installFakeAgy, launch, makeHome } from './app'

// The terminals of a session: real shells of the user in the project folder,
// as many as they open, each in a tab of its own.

test('the terminals of a session: shells in the project folder, each in its tab', async () => {
  test.setTimeout(120_000)
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  await installFakeAgy(home)
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  const app = await launch(home, project, env)
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await addFakeAgents(page)
    await page.getByRole('button', { name: 'Start session' }).click()
    await expect(page.getByRole('log', { name: 'Room' })).toBeVisible()

    // 1. The view opens a first shell, in the project folder: what it writes shows.
    await page.getByRole('button', { name: 'Terminal', exact: true }).click()
    const tabs = page.getByRole('tablist', { name: 'Open terminals' })
    await expect(tabs.getByRole('tab', { name: 'Terminal 1' })).toBeVisible()
    const shown = page.getByRole('region', { name: 'Terminals' }).locator('.xterm-rows')
    const typing = page.getByRole('textbox', { name: 'Terminal input' })
    await typing.pressSequentially('echo first-$((40+2)) > made.txt; echo in-$(basename "$PWD")\n')
    await expect(shown).toContainText('in-tea-shop')
    expect(await readFile(join(project, 'made.txt'), 'utf8')).toBe('first-42\n')

    // 2. A second terminal is a shell of its own, and the first keeps what it wrote.
    await page.getByRole('button', { name: 'New terminal' }).click()
    await expect(tabs.getByRole('tab')).toHaveCount(2)
    await expect(shown).not.toContainText('in-tea-shop')
    await typing.pressSequentially('echo second-$((1+1))\n')
    await expect(shown).toContainText('second-2')
    await tabs.getByRole('tab', { name: 'Terminal 1' }).click()
    await expect(shown).toContainText('in-tea-shop')
    await expect(shown).not.toContainText('second-2')

    // 3. Another view, and back: the terminals are still there.
    await page.getByRole('button', { name: 'Room', exact: true }).click()
    await page
      .getByRole('button', { name: /^Terminal/ })
      .first()
      .click()
    await expect(tabs.getByRole('tab')).toHaveCount(2)
    await expect(shown).toContainText('in-tea-shop')

    // 4. A shell that ends by itself takes its tab; the other is closed with its button.
    await typing.pressSequentially('exit\n')
    await expect(tabs.getByRole('tab')).toHaveCount(1)
    await expect(shown).toContainText('second-2')
    await page.getByRole('button', { name: 'Close Terminal 2' }).click()
    await expect(page.getByText('No terminal is open.')).toBeVisible()
  } finally {
    await app.close()
    await home.remove()
  }
})
