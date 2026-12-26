import { readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { expect, test } from '@playwright/test'
import { addFakeAgents, installFakeAgy, launch, makeHome } from './app'

// A session: no workflow. Two of the fake agy know of each other, do
// what the user tells them in the room, and work on the folder as it is.

test('a session: the room, a question of one agent to another, the notes, and files the agents change', async () => {
  test.setTimeout(120_000)
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  // The folder holds something: a session takes it as it is.
  await writeFile(join(project, 'keep.txt'), 'kept')
  const agy = await installFakeAgy(home)
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  const app = await launch(home, project, env)
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()

    // 1. The form asks for agents only; one is enough.
    await addFakeAgents(page)
    await page.getByRole('button', { name: 'Start session' }).click()

    // 2. Each agent is told of the other, and what each wrote shows in the room.
    const room = page.getByRole('log', { name: 'Room' })
    await expect(room.getByText('Hello, I read your brief.')).toHaveCount(2)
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
    // Every agent is sent the note of the user, and none has to read the whiteboard for it.
    await expect
      .poll(async () =>
        (await agy.asked()).filter((line) => line === 'prompt [Whiteboard changed by the user]')
      )
      .toHaveLength(2)
    await page.getByRole('button', { name: 'Remove note 1' }).click()
    await expect(notes.getByText('I own a.txt')).toHaveCount(1)
    await expect
      .poll(async () =>
        (await agy.asked()).filter((line) => line === 'prompt [Whiteboard changed by the user]')
      )
      .toHaveLength(4)
    // An agent reads the whole whiteboard when the user tells it to.
    await page.getByRole('button', { name: 'Room' }).click()
    await field.fill('@Antigravity 1 look at the whiteboard')
    await field.press('Enter')
    await expect(room.getByText('I read the whiteboard.')).toBeVisible()
    expect(await agy.asked()).toContain('board 2 notes')

    // 4. A message that names one agent goes to it alone. It asks the other a question
    //    while it works: the other answers in a turn of its own, and both show in the room.
    await page.getByRole('button', { name: 'Room' }).click()
    await field.fill('@Antigravity 2 what do the others do?')
    await field.press('Enter')
    await expect.poll(() => agy.asked()).toContain('prompt [From the user, to you only]')
    await expect(room.getByText('I asked.')).toBeVisible()
    await expect(room.getByText('asks Antigravity 1')).toBeVisible()
    await expect(room.getByText('Which file do you change?')).toBeVisible()
    await expect(room.getByText('Only a.txt.')).toBeVisible()
    expect(await agy.asked()).toContain(
      'prompt [Question of Antigravity 2, an agent of the session]'
    )
    expect(await agy.asked()).toContain(
      'asked Antigravity 1 answered: | <reply> | Only a.txt. | </reply>'
    )

    // 5. An agent writes a note: the other agent is sent the note itself when the turn is over.
    await field.fill('@Antigravity 1 leave a note')
    await field.press('Enter')
    await expect
      .poll(() => agy.asked())
      .toContain('prompt [Note added to the whiteboard by Antigravity 1]')
    expect(await agy.asked()).toContain('note taken')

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
    await expect(page.getByRole('log', { name: 'Room' }).getByText('I asked.')).toBeVisible()
    await page.getByRole('button', { name: 'Whiteboard' }).click()
    await expect(page.getByRole('list', { name: 'Notes' }).getByText('Use pnpm')).toBeVisible()
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
