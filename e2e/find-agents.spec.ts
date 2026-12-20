import { chmod, mkdir, writeFile } from 'fs/promises'
import { join } from 'path'
import { expect, test } from '@playwright/test'
import { launch, makeHome, type Home } from './app'

/** Puts a CLI that does nothing in a folder of the test. */
async function install(home: Home, folder: string, name: string): Promise<void> {
  await mkdir(join(home.root, folder), { recursive: true })
  await writeFile(join(home.root, folder, name), '#!/bin/sh\n')
  await chmod(join(home.root, folder, name), 0o755)
}

test('finds the CLIs of an app started from the Dock', async () => {
  const home = await makeHome()
  const project = await home.folder('my-site')
  // Antigravity: in a folder that only the startup files of the user's shell add to PATH.
  await install(home, 'custom/bin', 'agy')
  // Grok: in the folder of its installer, which no PATH has.
  await install(home, '.grok/bin', 'grok')
  const shell = join(home.root, 'zsh')
  await writeFile(
    shell,
    `#!/bin/sh\nexport PATH="${join(home.root, 'custom/bin')}:$PATH"\nexec /bin/sh -c "$4"\n`
  )
  await chmod(shell, 0o755)

  const app = await launch(home, project, {
    // What an app started from the Dock gets: the folders of the system only.
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: home.root,
    SHELL: shell
  })
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Choose folder…' }).click()
    await page.getByRole('button', { name: 'New session' }).click()

    // Found and read: each can take agents.
    await expect(page.getByRole('button', { name: 'Add Agent for Antigravity' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add Agent for Grok' })).toBeVisible()
  } finally {
    await app.close()
    await home.remove()
  }
})
