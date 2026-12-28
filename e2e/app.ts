import { constants } from 'fs'
import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'fs/promises'
import { homedir, tmpdir } from 'os'
import { basename, join, resolve } from 'path'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { personalRoots, isInside } from '../src/main/fence/rules'

const BUILT = resolve('.tmp/e2e/main/index.js')

/** A folder of the test's own: the app's data and the project folders go in it. */
export interface Home {
  /** The test's folder itself. */
  root: string
  data: string
  /** Makes a folder for a project and returns its path. */
  folder(name: string): Promise<string>
  remove(): Promise<void>
}

export async function makeHome(): Promise<Home> {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'aivengers-e2e-')))
  return {
    root: home,
    data: join(home, 'data'),
    folder: async (name) => {
      const path = join(home, name)
      await mkdir(path, { recursive: true })
      return path
    },
    remove: () => rm(home, { recursive: true, force: true })
  }
}

/** The fake agy of the tests (fake-agy.ts), installed in the test's folder. */
export interface FakeAgy {
  /** What the app asked of it so far, one line each, as "prompt Hello". */
  asked(): Promise<string[]>
}

/**
 * Installs the fake agy where agy's installer puts it, `~/.local/bin/agy`,
 * in the test's folder as the home folder. It runs inside the app's fence,
 * which closes the user's folders: a node installed in them is copied out.
 */
export async function installFakeAgy(home: Home): Promise<FakeAgy> {
  let node = await realpath(process.execPath)
  if (personalRoots(process.platform, homedir()).some((root) => isInside(root, node))) {
    const copy = join(home.root, 'node', basename(node))
    await mkdir(join(copy, '..'), { recursive: true })
    await copyFile(node, copy, constants.COPYFILE_FICLONE)
    node = copy
  }
  // The launcher is agy; node runs the TypeScript of the fake as it is.
  const bin = join(home.root, '.local/bin')
  await mkdir(bin, { recursive: true })
  await copyFile(resolve('e2e/fake-agy.ts'), join(bin, 'fake-agy.ts'))
  const quoted = `'${node.replaceAll("'", "'\\''")}'`
  await writeFile(
    join(bin, 'agy'),
    `#!/bin/sh\nexec ${quoted} "$(dirname "$0")/fake-agy.ts" "$@"\n`
  )
  await chmod(join(bin, 'agy'), 0o755)
  // Where agy keeps its files, and the fake what it was asked.
  const own = join(home.root, '.gemini')
  await mkdir(own, { recursive: true })
  return {
    asked: () =>
      readFile(join(own, 'fake-agy.log'), 'utf8').then(
        (text) => text.split('\n').filter((line) => line !== ''),
        () => []
      )
  }
}

/**
 * Starts the built app with the data folder of the test, so the test never
 * touches the data of the user. Playwright cannot click the folder dialog of
 * the system, so the dialog answers with the given folder. `env` sets more of
 * the app's environment.
 */
export async function launch(
  home: Home,
  folder: string,
  env: Record<string, string> = {}
): Promise<ElectronApplication> {
  const app = await electron.launch({
    args: [BUILT],
    // The app stays behind the windows the user works in while the tests run.
    env: { ...process.env, AIVENGERS_DATA: home.data, AIVENGERS_BACKGROUND: '1', ...env }
  })
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, folder)
  return app
}

/** The fields the fake agy leaves for the user to choose. */
const FAKE_AGY_FIELDS: [string, string][] = [
  ['Model', 'Fake Model'],
  ['Effort', 'low'],
  ['Permission mode', 'accept-edits']
]

/**
 * Opens the form of a new session on the screen of a project and adds agents
 * of the fake agy, every field chosen: "Antigravity 1", "Antigravity 2"…
 * The session is not started: the test may set more before it does.
 */
export async function addFakeAgents(page: Page, count = 2): Promise<void> {
  await page.getByRole('button', { name: 'Free' }).click()
  const add = page.getByRole('button', { name: 'Add Agent for Antigravity' })
  for (let index = 0; index < count; index++) await add.click()
  const team = page.getByRole('list', { name: 'Agents of the session' })
  for (let index = 0; index < count; index++) {
    const row = team.getByRole('listitem').nth(index)
    for (const [field, option] of FAKE_AGY_FIELDS) {
      await row.getByRole('combobox', { name: field }).click()
      await page.getByRole('option', { name: option, exact: true }).click()
    }
  }
}
