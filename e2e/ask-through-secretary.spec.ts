import { expect, test } from '@playwright/test'
import { installFakeAgy, launch, makeHome } from './app'

// A round of questions: two agents ask the user the same two questions, the
// secretary merges them and hands them in with the app's tool, the user
// answers, and the agents read the answers on the whiteboard. The agents and
// the secretary are the fake agy, which answers from a script.

// The tools of the app reach an agent inside the fence, which the tests have on macOS.
test.skip(process.platform !== 'darwin', 'the fence of the tests is the one of macOS')

test('the agents ask, the secretary merges, the user answers, and the agents read the whiteboard', async () => {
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
    await page
      .getByRole('textbox', { name: 'What you want' })
      .fill('A shop that sells tea, with questions.')
    const add = page.getByRole('button', { name: 'Add Agent for Antigravity' })
    await add.click()
    await add.click()
    const choose = async (
      within: ReturnType<typeof page.getByRole>,
      fields: [string, string][]
    ): Promise<void> => {
      for (const [field, option] of fields) {
        await within.getByRole('combobox', { name: field }).click()
        await page.getByRole('option', { name: option, exact: true }).click()
      }
    }
    const fields: [string, string][] = [
      ['Model', 'Fake Model'],
      ['Effort', 'low'],
      ['Permission mode', 'accept-edits']
    ]
    const team = page.getByRole('list', { name: 'Agents of the session' })
    for (const index of [0, 1]) await choose(team.getByRole('listitem').nth(index), fields)
    // The secretary: a CLI of its own choice, and no part in the discussion.
    const secretary = page.getByRole('region', { name: 'Secretary' })
    await choose(secretary, [['CLI of the secretary', 'Antigravity'], ...fields])
    await page.getByRole('button', { name: 'Start session' }).click()

    // The agents ask; then the secretary comes into sight and does its work.
    let side = page.getByRole('navigation', { name: 'Session views' })
    await side.getByRole('button', { name: 'Secretary', exact: true }).click()
    const log = page.getByRole('log', { name: 'Activity of Secretary' })
    await expect(log.getByText('Done.')).toBeVisible()

    const asked = await agy.asked()
    // Three conversations: the two agents and the secretary.
    expect(asked.filter((line) => /^new /.test(line))).toHaveLength(3)
    // It was given every question with its id.
    for (const id of ['Antigravity 1#1', 'Antigravity 1#2', 'Antigravity 2#1', 'Antigravity 2#2']) {
      expect(asked.some((line) => line.startsWith(`${id}: `))).toBe(true)
    }
    // A list that drops a question is refused; the whole list is taken, merged in two.
    expect(asked.filter((line) => line.startsWith('submit '))).toEqual([
      'submit refused The list is not taken. Fix this and call again:',
      'submit taken Taken: 2 questions for the user. Your work for this round is done.'
    ])

    // The merged questions wait for the user, each with who asked it.
    await side.getByRole('button', { name: 'Questions', exact: true }).click()
    let panel = page.getByRole('form', { name: 'Questions for you' })
    await expect(panel).toContainText('Round 1: 2 questions.')

    // What the user writes and does not send is kept: the session is closed, the app
    // starts again, and the questions wait as they were, with what was written.
    await panel.getByRole('textbox', { name: /Who buys the tea\?/ }).fill('Tea lov')
    await page.getByRole('button', { name: 'Close session' }).click()
    await app.close()
    app = await launch(home, project, env)
    page = await app.firstWindow()
    await page.getByRole('button', { name: 'Open tea-shop' }).click()
    await page
      .getByRole('list', { name: 'Sessions of this project' })
      .getByRole('button', { name: 'Open' })
      .click()
    side = page.getByRole('navigation', { name: 'Session views' })
    panel = page.getByRole('form', { name: 'Questions for you' })
    await expect(panel).toContainText('Round 1: 2 questions.')
    await expect(panel.getByRole('textbox', { name: /Who buys the tea\?/ })).toHaveValue('Tea lov')

    const first = panel
      .getByRole('list', { name: 'Questions of the agents' })
      .getByRole('listitem')
      .filter({ hasText: 'Who buys the tea?' })
    await expect(first.getByRole('list', { name: 'Asked by' })).toHaveText(
      'Antigravity 1Antigravity 2'
    )
    // One is answered in the user's own words; the other with an answer the secretary suggested.
    await panel.getByRole('textbox', { name: /Who buys the tea\?/ }).fill('Tea lovers.')
    await expect(first.getByRole('list', { name: 'Suggested answers' })).toHaveCount(0)
    await panel.getByRole('button', { name: 'No.', exact: true }).click()
    await expect(panel.getByRole('textbox', { name: /Is it sold abroad\?/ })).toHaveValue('No.')
    await panel.getByRole('button', { name: 'Send answers' }).click()

    // Every agent is told, reads the whiteboard with its tool, and has nothing left to ask.
    await expect(side.getByRole('button', { name: 'Questions', exact: true })).toHaveCount(0)
    for (const name of ['Antigravity 1', 'Antigravity 2']) {
      await side.getByRole('button', { name, exact: true }).click()
      await expect(
        page.getByRole('log', { name: `Activity of ${name}` }).getByText('No questions.')
      ).toBeVisible()
    }
    const read = (await agy.asked()).filter((line) => line.startsWith('whiteboard '))
    expect(read).toEqual([
      'whiteboard Answer: Tea lovers.',
      'whiteboard Answer: No.',
      'whiteboard Answer: Tea lovers.',
      'whiteboard Answer: No.'
    ])
    // The user reads the same on the whiteboard of the window.
    await side.getByRole('button', { name: 'Whiteboard', exact: true }).click()
    const answers = page.getByRole('list', { name: 'Answers of round 1' }).getByRole('listitem')
    await expect(answers.filter({ hasText: 'Who buys the tea?' })).toContainText('Tea lovers.')
    await expect(answers.filter({ hasText: 'Is it sold abroad?' })).toContainText('No.')
    // The rounds are over: nothing more waits for the user.
    await expect(side.getByRole('button', { name: 'Questions', exact: true })).toHaveCount(0)

    // The whiteboard is kept with the session: it is there after the app starts again.
    await app.close()
    app = await launch(home, project, env)
    const again = await app.firstWindow()
    await again.getByRole('button', { name: 'Open tea-shop' }).click()
    await again
      .getByRole('list', { name: 'Sessions of this project' })
      .getByRole('button', { name: 'Open' })
      .click()
    await again.getByRole('button', { name: 'Whiteboard', exact: true }).click()
    const keptAnswers = again
      .getByRole('list', { name: 'Answers of round 1' })
      .getByRole('listitem')
    await expect(keptAnswers.filter({ hasText: 'Who buys the tea?' })).toContainText('Tea lovers.')
    await expect(keptAnswers.filter({ hasText: 'Is it sold abroad?' })).toContainText('No.')
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
