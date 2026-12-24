import { expect, test } from '@playwright/test'
import { installFakeAgy, launch, makeHome } from './app'

// A round of questions: two agents ask the user the same two questions, and
// the secretary merges them and hands them in with the app's tool. The agents
// and the secretary are the fake agy, which answers from a script.

// The tools of the app reach an agent inside the fence, which the tests have on macOS.
test.skip(process.platform !== 'darwin', 'the fence of the tests is the one of macOS')

test('the secretary starts when the agents have asked, and hands the merged questions in', async () => {
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  const agy = await installFakeAgy(home)
  // Away from the user's own CLIs and accounts.
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  const app = await launch(home, project, env)
  try {
    const page = await app.firstWindow()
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
    const side = page.getByRole('navigation', { name: 'Session views' })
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
  } finally {
    await app.close()
    await home.remove()
  }
})
