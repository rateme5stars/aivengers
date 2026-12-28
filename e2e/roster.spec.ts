import { expect, test, type Locator, type Page } from '@playwright/test'
import { addFakeAgents, installFakeAgy, launch, makeHome } from './app'

// The agents of a session change while it runs: one takes a break and is
// called back, one is added, the work of one whose turn failed is handed
// over, one is swapped for a new one, and one is removed. Each is told what
// it must know, the others are told who came and left, and the session opens
// again as it stood.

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

/** Sends a message in the room. */
async function tell(page: Page, text: string): Promise<void> {
  await page.getByRole('button', { name: 'Room', exact: true }).click()
  await page.getByRole('textbox', { name: 'Message to the room' }).fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
}

/** The line of an agent in the side bar, with where it stands. */
const line = (page: Page, name: string): Locator =>
  page.getByRole('button', { name, exact: true }).locator('xpath=ancestor::li[1]')

/** Chooses something in the menu of an agent, in the side bar. */
async function manage(page: Page, name: string, item: string): Promise<void> {
  await page.getByRole('button', { name: `Manage ${name}` }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

/** Fills the form of an agent that comes: its CLI, and every field the fake agy leaves to choose. */
async function fillAgent(form: Locator, page: Page): Promise<void> {
  await form.getByRole('combobox', { name: 'CLI' }).click()
  await page.getByRole('option', { name: 'Antigravity', exact: true }).click()
  for (const [field, option] of [
    ['Model', 'Fake Model'],
    ['Effort', 'low'],
    ['Permission mode', 'accept-edits']
  ]) {
    await form.getByRole('combobox', { name: field }).click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
}

test('agents take a break, come, hand work over, are swapped and removed while the session runs', async () => {
  test.setTimeout(180_000)
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  const agy = await installFakeAgy(home)
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  let app = await launch(home, project, env)
  const told = async (text: string): Promise<number> =>
    (await agy.asked()).filter((one) => one.includes(text)).length
  try {
    let page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await addFakeAgents(page)
    await page.getByRole('button', { name: 'Start session' }).click()
    let room = page.getByRole('log', { name: 'Room' })
    await expect(room.getByText('Hello, I read your brief.')).toHaveCount(2)

    // 1. A break: the side bar and the room say so, and the other agent is told.
    await manage(page, 'Antigravity 2', 'Take a break')
    await expect(line(page, 'Antigravity 2')).toContainText('on a break')
    await expect(room.getByText('Antigravity 2 is on a break.')).toBeVisible()
    await expect(room.getByText('I read the news.')).toHaveCount(1)
    expect(await told('- Antigravity 2 is on a break')).toBe(1)

    // 2. A message for everyone leaves the agent on a break out.
    await tell(page, 'Sort the teas.')
    await expect(room.getByText('I read your message.')).toHaveCount(1)
    expect(await told('prompt Sort the teas.')).toBe(0)
    expect(await told('[From the user, to every agent of the session]')).toBe(1)

    // 3. Named, it comes back, and reads what it missed first.
    await tell(page, '@Antigravity 2 are you rested?')
    await expect(line(page, 'Antigravity 2')).toContainText('waiting')
    await expect(room.getByText('Antigravity 2 is back from its break.')).toBeVisible()
    expect(await told('back [You are back from a break]')).toBe(1)
    expect(await told('- The user told every agent: <message>Sort the teas.</message>')).toBe(1)
    await expect.poll(() => told('- Antigravity 2 is back from its break.')).toBe(1)

    // 4. An agent is added: a name of the session cannot be used again.
    await page.getByRole('button', { name: 'Add agent' }).click()
    let form = page.getByRole('dialog', { name: 'Add an agent' })
    await fillAgent(form, page)
    await expect(form.getByRole('textbox', { name: 'Name' })).toHaveValue('Antigravity 3')
    await form.getByRole('textbox', { name: 'Name' }).fill('antigravity 1')
    await expect(form.getByText('This name was used in this session')).toBeVisible()
    await expect(form.getByRole('button', { name: 'Add agent' })).toBeDisabled()
    await form.getByRole('textbox', { name: 'Name' }).fill('Antigravity 3')
    await form.getByRole('textbox', { name: 'Private context' }).fill('You keep the price list.')
    await form.getByRole('button', { name: 'Add agent' }).click()
    await expect(form).toBeHidden()
    await expect(line(page, 'Antigravity 3')).toContainText('waiting')
    await expect(room.getByText('Antigravity 3 joined the session.')).toBeVisible()
    await expect(room.getByText('Hello, I read your brief.')).toHaveCount(3)
    expect(await told('[You join a session that is already running]')).toBe(1)
    expect(await told('You keep the price list.')).toBe(1)
    await expect.poll(() => told('- Antigravity 3 (Antigravity) joined the session.')).toBe(2)

    // 5. A turn fails: the others are told, and the work is handed over from the room.
    let log = await chat(page, 'Antigravity 1')
    await say(page, 'Antigravity 1', 'Crash now.')
    await expect(line(page, 'Antigravity 1')).toContainText('failed')
    await expect.poll(() => told('- Antigravity 1 is away: its last turn failed.')).toBe(2)
    await page.getByRole('button', { name: 'Room', exact: true }).click()
    await expect(line(page, 'Antigravity 2')).toContainText('waiting')
    await page.getByRole('button', { name: 'Hand its work over to…' }).click()
    await page.getByRole('menuitem', { name: 'Antigravity 2' }).click()
    await expect(
      room.getByText('The work of Antigravity 1 was handed over to Antigravity 2.')
    ).toBeVisible()
    await expect(room.getByText('Its work was handed over to Antigravity 2.')).toBeVisible()
    await expect(room.getByText('I take the work over.')).toHaveCount(1)
    expect(await told('[Work handed over from Antigravity 1]')).toBe(1)

    // 6. It comes back with its next message, and is told where its work went.
    log = await chat(page, 'Antigravity 1')
    await say(page, 'Antigravity 1', 'Are you there?')
    await expect(log.getByText('I go on with our conversation.')).toHaveCount(1)
    await expect(line(page, 'Antigravity 1')).toContainText('waiting')
    expect(await told('back [You are back after a failed turn]')).toBe(1)
    expect(await told('The work of your failed turn was handed over to Antigravity 2')).toBe(1)
    await expect.poll(() => told('- Antigravity 1 is back.')).toBe(2)

    // 7. A swap with the work: the old one writes the handover, the new one gets it, the old one leaves.
    await expect(line(page, 'Antigravity 2')).toContainText('waiting')
    await manage(page, 'Antigravity 2', 'Swap…')
    form = page.getByRole('dialog', { name: 'Swap Antigravity 2' })
    await fillAgent(form, page)
    await expect(form.getByRole('textbox', { name: 'Name' })).toHaveValue('Antigravity 4')
    await expect(form.getByRole('checkbox')).toBeChecked()
    await form.getByRole('button', { name: 'Swap' }).click()
    await expect(form).toBeHidden()
    await page.getByRole('button', { name: 'Room', exact: true }).click()
    await expect(
      room.getByText('Antigravity 4 took the place of Antigravity 2, which left the session.')
    ).toBeVisible()
    await expect(room.getByText('My handover: the tea list is half done.')).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Antigravity 2', exact: true })).toHaveCount(0)
    await expect(line(page, 'Antigravity 4')).toContainText('waiting')
    expect(await told('[You take the place of Antigravity 2]')).toBe(1)
    expect(await told('My handover: the tea list is half done.')).toBe(1)
    // The conversation of the one that left is deleted in its CLI.
    await expect.poll(() => told('forget ')).toBe(1)
    // It is out of the side bar: the history keeps what happened and all it did, and it takes no message.
    await page.getByRole('button', { name: 'History', exact: true }).click()
    await expect(
      page.getByRole('log', { name: 'Events' }).getByText('Antigravity 2 is on a break.')
    ).toBeVisible()
    await page.getByRole('tab', { name: 'Antigravity 2' }).click()
    await expect(
      page
        .getByRole('log', { name: 'Activity of Antigravity 2' })
        .getByText('My handover: the tea list is half done.')
    ).toBeVisible()
    await expect(
      page.getByText('Antigravity 2 left the session: it takes no message.')
    ).toBeVisible()

    // 8. A swap whose new agent cannot start: the old one stays.
    await expect(line(page, 'Antigravity 3')).toContainText('waiting')
    await manage(page, 'Antigravity 3', 'Swap…')
    form = page.getByRole('dialog', { name: 'Swap Antigravity 3' })
    await fillAgent(form, page)
    await expect(form.getByRole('textbox', { name: 'Name' })).toHaveValue('Antigravity 5')
    await form.getByRole('textbox', { name: 'Private context' }).fill('Crash now.')
    await form.getByRole('checkbox').click()
    await form.getByRole('button', { name: 'Swap' }).click()
    await expect(form).toBeHidden()
    await page.getByRole('button', { name: 'Room', exact: true }).click()
    await expect(
      room.getByText(
        /Antigravity 5 could not take the place of Antigravity 3 .*: Antigravity 3 stays\./
      )
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Antigravity 5', exact: true })).toHaveCount(0)
    await expect(line(page, 'Antigravity 3')).toContainText('waiting')

    // 9. An agent is removed, and its work goes to another.
    await manage(page, 'Antigravity 3', 'Remove…')
    const asks = page.getByRole('dialog', { name: 'Remove Antigravity 3' })
    await asks.getByRole('combobox', { name: 'Hand its work over to' }).click()
    await page.getByRole('option', { name: 'Antigravity 4', exact: true }).click()
    await asks.getByRole('button', { name: 'Remove' }).click()
    await expect(
      room.getByText('Antigravity 3 left the session. Its work went to Antigravity 4.')
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Antigravity 3', exact: true })).toHaveCount(0)
    await expect(room.getByText('I take the work over.')).toHaveCount(2)
    expect(await told('[Work handed over from Antigravity 3]')).toBe(1)
    await expect
      .poll(() =>
        told('- Antigravity 3 left the session for good. Its work went to Antigravity 4.')
      )
      .toBe(1)

    // The usage counts every agent, also those that left, and each of their turns.
    await page.getByRole('button', { name: 'Dashboard', exact: true }).click()
    const usage = page.getByRole('table', { name: 'Usage' })
    const used = usage.locator('tr[data-agent="Antigravity 2"]')
    await expect(used).toContainText('left')
    // Two turns of it in step 3, then the news, the handover it got and the one it wrote.
    const turns = Number(await used.getByRole('cell').nth(1).textContent())
    expect(turns).toBeGreaterThan(3)
    // The total of its tokens, after its name, its turns, those that failed, its time, its context and the four counts.
    await expect(used.getByRole('cell').nth(9)).toHaveText((turns * 3120).toLocaleString('en-US'))
    await usage.getByRole('button', { name: 'Turns of Antigravity 2' }).click()
    await expect(usage.getByText(/^\d+\. \[You leave the session\]/)).toBeVisible()
    await expect(usage.getByRole('row').last()).toContainText('All agents')

    // 10. The session opens again as it stood: who left is still out, and who is in still answers.
    await expect(line(page, 'Antigravity 1')).toContainText('waiting')
    await expect(line(page, 'Antigravity 4')).toContainText('waiting')
    await manage(page, 'Antigravity 1', 'Take a break')
    await expect(line(page, 'Antigravity 1')).toContainText('on a break')
    await expect(line(page, 'Antigravity 4')).toContainText('waiting')
    await page.getByRole('button', { name: 'Close session' }).click()
    await app.close()
    app = await launch(home, project, env)
    page = await app.firstWindow()
    await page.getByRole('button', { name: 'Open tea-shop' }).click()
    await page.getByRole('button', { name: 'Open', exact: true }).first().click()
    room = page.getByRole('log', { name: 'Room' })
    await expect(line(page, 'Antigravity 1')).toContainText('on a break')
    await expect(page.getByRole('button', { name: 'Antigravity 2', exact: true })).toHaveCount(0)
    await expect(line(page, 'History')).toContainText('3')
    await expect(line(page, 'Antigravity 4')).toContainText('waiting')
    await expect(room.getByText('Antigravity 3 joined the session.')).toBeVisible()
    log = await chat(page, 'Antigravity 4')
    await say(page, 'Antigravity 4', 'Are you there?')
    await expect(log.getByText('I go on with our conversation.')).toHaveCount(1)
    // Alone with an agent on a break, it is told it got the message alone.
    expect(await told('[From the user, to you only]')).toBeGreaterThan(0)
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
