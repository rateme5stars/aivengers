import { expect, test, type Page } from '@playwright/test'
import { addFakeAgents, installFakeAgy, launch, makeHome } from './app'

// Two projects at once, each in a tab of its own with a session that runs:
// the session behind goes on, and a project opens in one tab only.

/** Starts a session of the project on screen, with two fake agy agents, and says something in its room. */
async function start(page: Page, said: string): Promise<void> {
  await addFakeAgents(page)
  await page.getByRole('button', { name: 'Start session' }).click()
  const room = page.getByRole('log', { name: 'Room' })
  await expect(room.getByText('Hello, I read your brief.')).toHaveCount(2)
  const field = page.getByRole('textbox', { name: 'Message to the room' })
  await field.fill(said)
  await field.press('Enter')
  await expect(room.getByText('I read your message.')).toHaveCount(2)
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
    const room = page.getByRole('log', { name: 'Room' })

    // 1. The first project, in the first tab.
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await start(page, 'A shop that sells tea.')
    await expect(room.getByText('A shop that sells tea.')).toBeVisible()

    // 2. The second project, in a new tab, while the first session runs.
    await page.getByRole('button', { name: 'New tab' }).click()
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, blog)
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await start(page, 'A blog about tea.')
    await expect(room.getByText('A blog about tea.')).toBeVisible()

    // 3. Each agent of both sessions got what was said in its room: four conversations of agy.
    await expect
      .poll(async () => (await agy.asked()).filter((line) => /^new \S+$/.test(line)).length)
      .toBe(4)
    for (const said of ['A shop that sells tea.', 'A blog about tea.']) {
      expect((await agy.asked()).filter((line) => line === said)).toHaveLength(2)
    }

    // 4. Back to the first tab: its session went on, with what its agent wrote.
    await tabs.getByRole('button', { name: /^tea-shop/ }).click()
    await expect(room.getByText('A shop that sells tea.')).toBeVisible()
    await page.getByRole('button', { name: 'Antigravity 1', exact: true }).click()
    const log = page.getByRole('log', { name: 'Activity of Antigravity 1' })
    await expect(log.getByText('Hello, I read your brief.')).toBeVisible()

    // 5. A project already open goes to its tab, rather than open twice.
    await page.getByRole('button', { name: 'New tab' }).click()
    await page.getByRole('button', { name: 'Open blog' }).click()
    await expect(tabs.getByRole('button', { name: /^Close the tab/ })).toHaveCount(2)
    await expect(room.getByText('A blog about tea.')).toBeVisible()

    // 6. Closing a tab closes its session; the other one is as the user left it.
    await tabs.getByRole('button', { name: 'Close the tab blog' }).click()
    await expect(tabs.getByRole('button', { name: /^Close the tab/ })).toHaveCount(1)
    await expect(log.getByText('Hello, I read your brief.')).toBeVisible()
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
