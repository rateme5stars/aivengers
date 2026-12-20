import { execFile } from 'child_process'
import { tmpdir } from 'os'
import type { Located } from './agents'

/** How to start a CLI's file: on Windows a .cmd or .bat file, as npm makes, runs only through cmd.exe. */
export function commandOf(file: string): { file: string; shell: boolean } {
  return process.platform === 'win32' && /\.(cmd|bat)$/i.test(file)
    ? { file: `"${file}"`, shell: true }
    : { file, shell: false }
}

/** The first line of a text that says something. */
export function firstLine(text: string): string | undefined {
  return text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '')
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
export function run(located: Located, args: string[], timeout = 30_000): Promise<string> {
  const { file, shell } = commandOf(located.file)
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { env: located.env, cwd: tmpdir(), timeout, shell, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) =>
        error
          ? reject(new Error(firstLine(stderr) ?? firstLine(stdout) ?? error.message))
          : resolve(stdout)
    )
  })
}
