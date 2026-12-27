import { chmodSync, existsSync, statSync } from 'fs'
import { dirname, join } from 'path'
import { spawn } from 'node-pty'
import type { PtyOpener } from './terminal'

/** The shell of the user, with what starts it as a login shell: their profile is read. */
export function userShell(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): { file: string; args: string[] } {
  if (platform === 'win32') return { file: env.COMSPEC || 'powershell.exe', args: [] }
  // An app started from the Dock has a short PATH: a login shell reads the user's own.
  return { file: env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash'), args: ['-l'] }
}

let helperChecked = false

/**
 * Makes the helper of node-pty runnable. The package comes with it built, and
 * an install that runs no script of a package leaves it without the right to
 * run: no shell would start.
 */
function makeHelperRunnable(): void {
  if (helperChecked || process.platform === 'win32') return
  helperChecked = true
  const root = dirname(require.resolve('node-pty/package.json'))
  for (const folder of [`prebuilds/${process.platform}-${process.arch}`, 'build/Release']) {
    // In a packaged app the helper is outside the archive, where a file can run.
    const helper = join(root, folder, 'spawn-helper').replace('app.asar', 'app.asar.unpacked')
    if (!existsSync(helper)) continue
    const mode = statSync(helper).mode
    if ((mode & 0o111) === 0) chmodSync(helper, mode | 0o755)
  }
}

/** Starts the shell of the user on a pseudo-terminal of the system. */
export const openUserShell: PtyOpener = ({ cwd, cols, rows }) => {
  makeHelperRunnable()
  const { file, args } = userShell()
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(process.env)) {
    // What makes Electron run as Node is the app's own, and no business of the shell.
    if (value !== undefined && name !== 'ELECTRON_RUN_AS_NODE') env[name] = value
  }
  const pty = spawn(file, args, {
    name: 'xterm-256color',
    cwd,
    cols,
    rows,
    env: { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
  })
  return {
    write: (text) => pty.write(text),
    resize: (columns, lines) => pty.resize(columns, lines),
    kill: () => pty.kill(),
    onData: (listener) => void pty.onData(listener),
    onExit: (listener) => void pty.onExit(() => listener())
  }
}
