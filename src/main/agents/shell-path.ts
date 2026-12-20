import { spawn } from 'child_process'
import { userInfo } from 'os'
import { basename } from 'path'

// An app started from the Dock, the Finder or a desktop menu does not get the
// PATH of the user's terminal: it holds only the folders of the system, and a
// CLI installed anywhere else would not be found. The user's own shell knows
// that PATH: the app starts it as a terminal does and asks it.

const MARK = '__AIVENGERS_ENV__'
const TIMEOUT_MS = 10_000

/**
 * What the shell runs: the environment it ended up with, between two marks.
 * `env` is a program of its own, so every common shell runs this alike, and
 * it prints PATH joined by ":" even in shells that keep it as a list.
 */
const COMMAND = `echo ${MARK}; /usr/bin/env; echo ${MARK}`

/**
 * How to start the shell as a terminal does: as a login shell and an
 * interactive one, so that it reads every one of its startup files.
 */
export function shellArgs(shell: string): string[] {
  const name = basename(shell)
  // csh takes -l only as its one and only option.
  if (name === 'csh' || name === 'tcsh') return ['-ic', COMMAND]
  if (/^pwsh(-preview)?$/.test(name)) return ['-Login', '-Command', COMMAND]
  return ['-i', '-l', '-c', COMMAND]
}

/** Takes the PATH out of what the shell printed: its startup files may print more around it. */
export function parseShellPath(output: string): string | undefined {
  const parts = output.split(MARK)
  if (parts.length < 3) return undefined
  const line = parts[1].split('\n').find((one) => one.startsWith('PATH='))
  const path = line?.slice('PATH='.length).trim()
  return path === undefined || path === '' ? undefined : path
}

/** The shell the user logs in with. */
export function loginShell(env: NodeJS.ProcessEnv = process.env): string {
  return env.SHELL || userInfo().shell || '/bin/sh'
}

/**
 * The PATH of the user's terminal, or undefined when the shell does not
 * answer in time: one that waits for input or starts another program.
 */
export function readShellPath(
  shell = loginShell(),
  timeout = TIMEOUT_MS
): Promise<string | undefined> {
  return new Promise((resolve) => {
    let output = ''
    // A group of its own and no terminal: nothing it starts can take the app's.
    const child = spawn(shell, shellArgs(shell), {
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore']
    })
    const timer = setTimeout(() => {
      // An interactive shell ignores a polite signal, and what it started must stop too.
      try {
        if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL')
      } catch {
        // already gone
      }
      resolve(undefined)
    }, timeout)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => (output += chunk))
    child.on('error', () => {
      clearTimeout(timer)
      resolve(undefined)
    })
    child.on('close', () => {
      clearTimeout(timer)
      resolve(parseShellPath(output))
    })
  })
}
