import { readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { expect, test } from '@playwright/test'
import { FAKE_AGY_FIELDS, installFakeAgy, launch, makeHome } from './app'

// A free session: no workflow. Two of the fake agy know of each other, do
// what the user tells them in the room, and work on the folder as it is.

test('a free session: the room, a help request the user passes on, the notes, and files the agents change', async () => {
  test.setTimeout(120_000)
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  // The folder holds something: a free session takes it as it is.
  await writeFile(join(project, 'keep.txt'), 'kept')
  const agy = await installFakeAgy(home)
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  const app = await launch(home, project, env)
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await page.getByRole('button', { name: 'Free' }).click()

    // 1. The form asks for agents only: no idea, no secretary, no limits; one agent is enough.
    await expect(page.getByRole('textbox', { name: 'What you want' })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Secretary' })).toHaveCount(0)
    await expect(page.getByText('Add an agent or more.')).toBeVisible()
    const add = page.getByRole('button', { name: 'Add Agent for Antigravity' })
    await add.click()
    await add.click()
    const team = page.getByRole('list', { name: 'Agents of the session' })
    for (const index of [0, 1]) {
      const row = team.getByRole('listitem').nth(index)
      for (const [field, option] of FAKE_AGY_FIELDS) {
        await row.getByRole('combobox', { name: field }).click()
        await page.getByRole('option', { name: option, exact: true }).click()
      }
    }
    await page.getByRole('button', { name: 'Start session' }).click()

    // 2. Each agent is told of the other, and what each wrote shows in the room.
    const room = page.getByRole('log', { name: 'Room' })
    await expect(room.getByText('Hello, I read your goal.')).toHaveCount(2)
    expect(await readFile(join(project, 'keep.txt'), 'utf8')).toBe('kept')

    // 3. A message to every agent: each is told who got it, and each leaves a note.
    const field = page.getByRole('textbox', { name: 'Message to the room' })
    await field.fill('Leave a note.')
    await field.press('Enter')
    await expect(room.getByText('Noted.')).toHaveCount(2)
    expect(
      (await agy.asked()).filter(
        (line) => line === 'prompt [From the user, to every agent of the session]'
      )
    ).toHaveLength(2)
    await page.getByRole('button', { name: 'Whiteboard' }).click()
    const notes = page.getByRole('list', { name: 'Notes' })
    await expect(notes.getByText('I own a.txt')).toHaveCount(2)
    // The user writes a note too, and removes one of an agent.
    await page.getByRole('textbox', { name: 'New note' }).fill('Use pnpm')
    await page.getByRole('button', { name: 'Write note' }).click()
    await expect(notes.getByText('Use pnpm')).toBeVisible()
    // Every agent is told to read the whiteboard again, and does.
    await page.getByRole('button', { name: 'Room' }).click()
    await expect(room.getByText('I read the whiteboard.')).toHaveCount(2)
    expect((await agy.asked()).filter((line) => line === 'board 3 notes')).toHaveLength(2)
    await page.getByRole('button', { name: 'Whiteboard' }).click()
    await page.getByRole('button', { name: 'Remove note 1' }).click()
    await expect(notes.getByText('I own a.txt')).toHaveCount(1)
    await page.getByRole('button', { name: 'Room' }).click()
    await expect(room.getByText('I read the whiteboard.')).toHaveCount(4)
    expect((await agy.asked()).filter((line) => line === 'board 2 notes')).toHaveLength(2)

    // 4. A message that names one agent goes to it alone. It asks the other for help:
    //    nothing goes on until the user passes the request on, and the answer comes back.
    await page.getByRole('button', { name: 'Room' }).click()
    await field.fill('@Antigravity 1 ask for help')
    await field.press('Enter')
    await expect(page.getByText('Antigravity 1 asks Antigravity 2 for help')).toBeVisible()
    expect(await agy.asked()).toContain('prompt [From the user, to you only]')
    expect((await agy.asked()).filter((line) => line.startsWith('prompt [Help request'))).toEqual(
      []
    )
    await page
      .getByRole('button', { name: 'Pass the request of Antigravity 1 on to Antigravity 2' })
      .click()
    await expect(room.getByText('It is fine.')).toBeVisible()
    await expect(room.getByText('Thanks.')).toBeVisible()
    await expect(page.getByText('Antigravity 1 asks Antigravity 2 for help')).toHaveCount(0)
    expect(await agy.asked()).toContain(
      'prompt [Help request of Antigravity 1, passed on by the user]'
    )
    expect(await agy.asked()).toContain('prompt [Answer to your help request to Antigravity 2]')

    // 5. An agent sees what the other is at, without disturbing it.
    await field.fill('@Antigravity 2 what do the others do?')
    await field.press('Enter')
    await expect(room.getByText('I looked.')).toBeVisible()
    expect(await agy.asked()).toContain(
      'look Antigravity 1 is in no turn now: it waits for a message.'
    )

    // 6. The agents change the files of the project; what was there stays.
    if (process.platform === 'darwin' || process.platform === 'linux') {
      await field.fill('@Antigravity 1 make a file')
      await field.press('Enter')
      await expect(room.getByText('I made made.txt.')).toBeVisible()
      expect(await readFile(join(project, 'made.txt'), 'utf8')).toBe('by the agent')
    }

    // 7. Closed and opened again: the room and the notes are there.
    await page.getByRole('button', { name: 'Close session' }).click()
    const kept = page.getByRole('list', { name: 'Sessions of this project' })
    await expect(kept.getByText('Free session')).toBeVisible()
    await kept.getByRole('button', { name: 'Open' }).click()
    await expect(page.getByRole('log', { name: 'Room' }).getByText('Thanks.')).toBeVisible()
    await page.getByRole('button', { name: 'Whiteboard' }).click()
    await expect(page.getByRole('list', { name: 'Notes' }).getByText('Use pnpm')).toBeVisible()
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
