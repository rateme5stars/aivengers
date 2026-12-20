import { mkdir, mkdtemp, realpath, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { _electron as electron, type ElectronApplication } from '@playwright/test'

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
    env: { ...process.env, AIVENGERS_DATA: home.data, ...env }
  })
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, folder)
  return app
}
