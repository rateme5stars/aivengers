import { expect, test, type Page } from '@playwright/test'
import { chooseSecretary, FAKE_AGY_FIELDS, installFakeAgy, launch, makeHome } from './app'

// Two projects at once, each in a tab of its own with a session that runs:
// the session behind goes on, and a project opens in one tab only.

/** Starts a session of the project on screen, with two fake agy agents. */
async function start(page: Page, goal: string): Promise<void> {
  await page.getByRole('button', { name: 'Greenfield' }).click()
  await page.getByRole('textbox', { name: 'What you want' }).fill(goal)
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
}

test('two projects run a session each, at once, in tabs of their own', async () => {
  test.setTimeout(120_000)
  const home = await makeHome()
  const shop = await home.folder('tea-shop')
  const blog = await home.folder('blog')
  const agy = await installFakeAgy(home)
  // Away from the user's own CLIs and accounts.
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  const app = await launch(home, shop, env)
  try {
    const page = await app.firstWindow()
    const tabs = page.getByRole('navigation', { name: 'Tabs' })
    const discussion = page.getByRole('log', { name: 'Discussion' })

    // 1. The first project, in the first tab.
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await start(page, 'A shop that sells tea.')
    await expect(discussion.getByText('A shop that sells tea.')).toBeVisible()

    // 2. The second project, in a new tab, while the first session runs.
    await page.getByRole('button', { name: 'New tab' }).click()
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, blog)
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await start(page, 'A blog about tea.')
    await expect(discussion.getByText('A blog about tea.')).toBeVisible()

    // 3. Each agent of both sessions got its goal: four conversations of agy.
    await expect
      .poll(async () => (await agy.asked()).filter((line) => /^new \S+$/.test(line)).length)
      .toBe(4)
    for (const goal of ['A shop that sells tea.', 'A blog about tea.']) {
      expect((await agy.asked()).filter((line) => line === goal)).toHaveLength(2)
    }

    // 4. Back to the first tab: its session went on, and its agent still answers.
    await tabs.getByRole('button', { name: /^tea-shop/ }).click()
    await expect(discussion.getByText('A shop that sells tea.')).toBeVisible()
    await page.getByRole('button', { name: 'Antigravity 1', exact: true }).click()
    const log = page.getByRole('log', { name: 'Activity of Antigravity 1' })
    await expect(log.getByText('Hello, I read your goal.')).toBeVisible()

    // 5. A project already open goes to its tab, rather than open twice.
    await page.getByRole('button', { name: 'New tab' }).click()
    await page.getByRole('button', { name: 'Open blog' }).click()
    await expect(tabs.getByRole('button', { name: /^Close the tab/ })).toHaveCount(2)
    await expect(discussion.getByText('A blog about tea.')).toBeVisible()

    // 6. Closing a tab closes its session; the other one is as the user left it.
    await tabs.getByRole('button', { name: 'Close the tab blog' }).click()
    await expect(tabs.getByRole('button', { name: /^Close the tab/ })).toHaveCount(1)
    await expect(log.getByText('Hello, I read your goal.')).toBeVisible()
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
