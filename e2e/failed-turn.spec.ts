import { expect, test, type Locator, type Page } from '@playwright/test'
import { addFakeAgents, installFakeAgy, launch, makeHome } from './app'

// A turn that failed, with the CLI gone or still there: the window says so in
// the tab of the agent, in the side bar and in the room; what the agent asked
// permission for goes with the turn; and the next message starts the CLI
// again, in the conversation the agent had.

/** The chat of one agent, shown. */
async function chat(page: Page, name: string): Promise<Locator> {
  await page.getByRole('button', { name, exact: true }).click()
  return page.getByRole('log', { name: `Activity of ${name}` })
}

/** Sends a message to the agent whose chat is shown. */
async function say(page: Page, name: string, text: string): Promise<void> {
  await page.getByRole('textbox', { name: `Private message to ${name}` }).fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
}

/** The line of an agent in the side bar, with what it is doing. */
const status = (page: Page, name: string): Locator =>
  page.getByRole('button', { name, exact: true }).locator('xpath=ancestor::li[1]')

const GONE = 'The CLI stopped before it answered.'
const USED_UP = 'The plan is used up.'

test('a turn that failed shows where the user looks, and the agent goes on with its next message', async () => {
  test.setTimeout(120_000)
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  const agy = await installFakeAgy(home)
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  const app = await launch(home, project, env)
  const count = async (start: string): Promise<number> =>
    (await agy.asked()).filter((line) => line.startsWith(start)).length
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await addFakeAgents(page)
    await page.getByRole('button', { name: 'Start session' }).click()
    const room = page.getByRole('log', { name: 'Room' })
    await expect(room.getByText('Hello, I read your brief.')).toHaveCount(2)
    const failures = room.getByRole('listitem').filter({ hasText: 'its turn failed' })

    // 1. The CLI is gone in the middle of a turn: the tab, the side bar and the room say so.
    let log = await chat(page, 'Antigravity 1')
    await say(page, 'Antigravity 1', 'Crash now.')
    await expect(log.getByText(GONE)).toHaveCount(1)
    await expect(status(page, 'Antigravity 1')).toContainText('failed')
    await page.getByRole('button', { name: 'Room', exact: true }).click()
    await expect(failures).toHaveCount(1)
    await expect(failures.first()).toContainText('Antigravity 1')
    await expect(failures.first()).toContainText(GONE)

    // 2. The other agent is left as it is.
    const other = await chat(page, 'Antigravity 2')
    await say(page, 'Antigravity 2', 'Are you there?')
    await expect(other.getByText('I read your message.')).toBeVisible()
    await expect(status(page, 'Antigravity 2')).toContainText('waiting')

    // 3. The next message starts the CLI again, in the conversation the agent had.
    log = await chat(page, 'Antigravity 1')
    expect(await count('resume ')).toBe(0)
    await say(page, 'Antigravity 1', 'Are you there?')
    await expect(log.getByText('I go on with our conversation.')).toHaveCount(1)
    await expect(status(page, 'Antigravity 1')).toContainText('waiting')
    expect(await count('resume ')).toBe(1)

    // 4. The turn fails and the CLI is still there: the same happens, and a new CLI starts too.
    await say(page, 'Antigravity 1', 'Use up the plan.')
    await expect(log.getByText(USED_UP)).toHaveCount(1)
    await expect(status(page, 'Antigravity 1')).toContainText('failed')
    await say(page, 'Antigravity 1', 'And now?')
    await expect(log.getByText('I go on with our conversation.')).toHaveCount(2)
    await expect(status(page, 'Antigravity 1')).toContainText('waiting')
    expect(await count('resume ')).toBe(2)

    // 5. The CLI is gone while it asks permission: the question goes with the turn.
    await say(page, 'Antigravity 1', 'Crash while you ask.')
    const asks = page.getByRole('alertdialog', { name: 'Antigravity 1 asks permission' })
    await expect(asks.getByLabel('The command')).toHaveText('touch b.txt')
    await expect(asks).toBeHidden({ timeout: 10_000 })
    await expect(log.getByText(GONE)).toHaveCount(2)
    await expect(status(page, 'Antigravity 1')).toContainText('failed')

    // 6. The room holds each turn that failed, in order, with why.
    await page.getByRole('button', { name: 'Room', exact: true }).click()
    await expect(failures).toHaveCount(3)
    await expect(failures.nth(1)).toContainText(USED_UP)
    await expect(failures.nth(2)).toContainText(GONE)

    // 7. And the agent still answers.
    log = await chat(page, 'Antigravity 1')
    await say(page, 'Antigravity 1', 'One more.')
    await expect(log.getByText('I go on with our conversation.')).toHaveCount(3)
    expect(await count('crash')).toBe(2)
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
