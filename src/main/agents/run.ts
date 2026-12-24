import { execFile } from 'child_process'
import { tmpdir } from 'os'
import { parse } from 'path'
import type { Located } from './agents'

/** How to start a CLI's file: on Windows a .cmd or .bat file, as npm makes, runs only through cmd.exe. */
export function commandOf(file: string): { file: string; shell: boolean } {
  return process.platform === 'win32' && /\.(cmd|bat)$/i.test(file)
    ? { file: `"${file}"`, shell: true }
    : { file, shell: false }
}

/**
 * The line of what a CLI printed that says why it failed: the last one that
 * names an error, or else its last line. A CLI often says first what it is
 * doing, as agy's "Fetching available models...", and its error after.
 */
export function failureLine(text: string): string | undefined {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
  return lines.findLast((line) => /\b(error|failed)\b/i.test(line)) ?? lines.at(-1)
}

/**
 * The help of a CLI. Some print it on standard error, as Go's flags do, and
 * some end with an error code after it: what it printed is the help.
 */
export function readHelp(located: Located, timeout = 30_000): Promise<string> {
  const { file, shell } = commandOf(located.file)
  return new Promise((resolve, reject) => {
    execFile(
      file,
      ['--help'],
      { env: located.env, cwd: tmpdir(), timeout, shell, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const help = `${stdout}\n${stderr}`
        if (help.trim() !== '') resolve(help)
        else reject(error ?? new Error('The CLI printed no help.'))
      }
    )
  })
}

/**
 * Runs a CLI and gives what it printed. When it fails, the error carries
 * what the CLI said: its words are the clearest reason.
 */
export function runCli(located: Located, args: string[], timeout = 30_000): Promise<string> {
  const { file, shell } = commandOf(located.file)
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { env: located.env, cwd: tmpdir(), timeout, shell, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error === null) return resolve(stdout)
        // Stopped by the app when its time was up: what it printed so far is not why.
        if (error.killed) {
          const command = [parse(located.file).name, ...args].join(' ')
          return reject(new Error(`“${command}” did not finish within ${timeout / 1000} s.`))
        }
        reject(new Error(failureLine(stderr) ?? failureLine(stdout) ?? error.message))
      }
    )
  })
}
