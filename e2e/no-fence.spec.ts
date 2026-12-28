import { expect, test } from '@playwright/test'
import { addFakeAgents, installFakeAgy, launch, makeHome } from './app'

// A session the user starts without a fence: the fake agy run as in a
// terminal, are told so, and still have the tools of the app.

test('a session without a fence: the user confirms it, the agents are told, and they keep the tools of the app', async () => {
  test.setTimeout(120_000)
  const home = await makeHome()
  const project = await home.folder('tea-shop')
  const agy = await installFakeAgy(home)
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home.root, SHELL: '/bin/sh' }
  let app = await launch(home, project, env)
  try {
    let page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await addFakeAgents(page)

    // 1. The box alone is not enough: the dialog says what goes with the fence.
    const box = page.getByRole('checkbox', { name: 'Start without the fence' })
    await box.click()
    await page.getByRole('button', { name: 'Keep the fence' }).click()
    await expect(box).not.toBeChecked()
    await box.click()
    await page.getByRole('button', { name: 'Start without it' }).click()
    await expect(box).toBeChecked()
    await page.getByRole('button', { name: 'Start session' }).click()

    // 2. It shows for as long as the session does.
    const room = page.getByRole('log', { name: 'Room' })
    await expect(room.getByText('Hello, I read your brief.')).toHaveCount(2)
    await expect(page.getByText('No fence')).toBeVisible()

    // 3. No sandbox started the CLI: it got no argument that only the fence gives, and was told so.
    const asked = await agy.asked()
    expect(asked).not.toContain('acp --settings {"enableTerminalSandbox":false}')
    expect(asked.join('\n')).toContain('No sandbox of the app holds you in this session')

    // 4. Each agent still has the tools of the app: its note reaches the whiteboard.
    const field = page.getByRole('textbox', { name: 'Message to the room' })
    await field.fill('Leave a note.')
    await field.press('Enter')
    await expect(room.getByText('Noted.')).toHaveCount(2)
    expect((await agy.asked()).filter((line) => line === 'note taken')).toHaveLength(2)

    // 5. Closed and opened again: it is still without a fence.
    await app.close()
    app = await launch(home, project, env)
    page = await app.firstWindow()
    await page.getByRole('button', { name: 'Open tea-shop' }).click()
    const kept = page.getByRole('list', { name: 'Sessions of this project' })
    await kept.getByRole('button', { name: 'Open' }).click()
    await expect(page.getByText('No fence')).toBeVisible()
  } finally {
    await app.close().catch(() => undefined)
    await home.remove()
  }
})
