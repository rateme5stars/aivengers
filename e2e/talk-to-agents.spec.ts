import { access } from 'fs/promises'
import { join } from 'path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { chooseSecretary, FAKE_AGY_FIELDS, installFakeAgy, launch, makeHome } from './app'

// A whole session with agents that answer: two of the fake agy, which answers
// from a script (fake-agy.js). Everything else is the app, as a user runs it.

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

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false
  )

test('the agents answer, ask permission, stop when told, and go on after a restart', async () => {
  test.setTimeout(120_000)
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  const agy = await installFakeAgy(home)
  // Away from the user's own CLIs and accounts.
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  let app = await launch(home, project, env)
  try {
    let page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await page.getByRole('button', { name: 'Greenfield' }).click()
    await page.getByRole('textbox', { name: 'What you want' }).fill('A shop that sells tea.')
    const add = page.getByRole('button', { name: 'Add Agent for Antigravity' })
    await add.click()
    await add.click()
    // The fields list what the fake agy says it has.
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

    // 1. Each agent answers the goal, in a conversation of its own.
    for (const name of ['Antigravity 1', 'Antigravity 2']) {
      await expect((await chat(page, name)).getByText('Hello, I read your goal.')).toBeVisible()
    }
    const opened = (await agy.asked()).flatMap((line) => /^new (\S+)$/.exec(line)?.[1] ?? [])
    expect(new Set(opened).size).toBe(2)
    // Inside the app's fence, agy's own sandbox is off.
    if (process.platform === 'darwin') {
      expect(await agy.asked()).toContain('acp --settings {"enableTerminalSandbox":false}')
      // Its first message tells it what the fence keeps it from, before the goal.
      const notes = (await agy.asked()).filter(
        (line) => line === 'prompt A note from AIvengers, the app you work in:'
      )
      expect(notes).toHaveLength(2)
      // And it has the app's tools, where it can ask for the rules of its fence.
      expect((await agy.asked()).filter((line) => line === 'mcp aivengers http')).toHaveLength(2)
    }

    // 2. What an agent asks permission for waits for the user: allowed, it runs. Inside the
    // app's fence the project is read-only while the app writes the plans: nothing is made.
    let log = await chat(page, 'Antigravity 1')
    await say(page, 'Antigravity 1', 'Ask my permission to make a file.')
    const asks = page.getByRole('alertdialog', { name: 'Antigravity 1 asks permission' })
    await expect(asks.getByLabel('The command')).toHaveText('touch a.txt')
    await asks.getByRole('button', { name: 'Allow' }).click()
    const fenced = process.platform === 'darwin'
    const allowed = fenced
      ? 'Allowed: the fence kept me from making a.txt.'
      : 'Allowed: I made a.txt.'
    await expect(log.getByText(allowed)).toBeVisible()
    expect(await exists(join(project, 'a.txt'))).toBe(!fenced)

    // 3. Denied, it is not done.
    log = await chat(page, 'Antigravity 2')
    await say(page, 'Antigravity 2', 'Ask my permission to make a file.')
    const asks2 = page.getByRole('alertdialog', { name: 'Antigravity 2 asks permission' })
    await asks2.getByRole('button', { name: 'Deny' }).click()
    await expect(log.getByText('Refused: I made nothing.')).toBeVisible()
    expect(await agy.asked()).toEqual(
      expect.arrayContaining(['answered allow-once', 'answered reject-once'])
    )

    // 4. A turn that goes on stops when the user stops it.
    log = await chat(page, 'Antigravity 1')
    await say(page, 'Antigravity 1', 'Take it slow.')
    await expect(status(page, 'Antigravity 1')).toContainText('working')
    await page.getByRole('button', { name: 'Stop this turn' }).click()
    await expect(log.getByText('You stopped this turn.')).toBeVisible()
    await expect(status(page, 'Antigravity 1')).toContainText('waiting')
    expect(await agy.asked()).toContain('cancel')

    // 5. Closed, and the app started again: the session opens with all that happened in it.
    await page.getByRole('button', { name: 'Close session' }).click()
    await app.close()
    app = await launch(home, project, env)
    page = await app.firstWindow()
    await page.getByRole('button', { name: 'Open tea-shop' }).click()
    const kept = page.getByRole('list', { name: 'Sessions of this project' })
    await kept.getByRole('button', { name: 'Open' }).click()
    log = await chat(page, 'Antigravity 1')
    for (const said of ['Hello, I read your goal.', allowed, 'You stopped this turn.']) {
      await expect(log.getByText(said)).toBeVisible()
    }

    // 6. The agent goes on with the conversation it had, not a new one.
    await say(page, 'Antigravity 1', 'Are you there?')
    await expect(log.getByText('I go on with our conversation.')).toBeVisible()
    const resumed = (await agy.asked()).flatMap((line) => /^resume (\S+)$/.exec(line)?.[1] ?? [])
    expect(resumed).toHaveLength(1)
    expect(opened).toContain(resumed[0])

    // 7. Deleted, the session takes the conversations of its agents with it.
    await page.getByRole('button', { name: 'Close session' }).click()
    await page.getByRole('button', { name: 'Delete the session A shop that sells tea.' }).click()
    await page.getByRole('button', { name: 'Delete session' }).click()
    await expect(kept).toBeHidden()
    await expect
      .poll(async () => (await agy.asked()).filter((line) => line.startsWith('forget ')).sort())
      .toEqual(opened.map((id) => `forget ${id}`).sort())
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
