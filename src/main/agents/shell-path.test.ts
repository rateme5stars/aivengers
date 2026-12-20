import { chmod, mkdtemp, realpath, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseShellPath, readShellPath, shellArgs } from './shell-path'

const MARK = '__AIVENGERS_ENV__'

describe('shellArgs', () => {
  it('starts the usual shells as a login shell and an interactive one', () => {
    for (const shell of ['/bin/zsh', '/bin/bash', '/opt/homebrew/bin/fish']) {
      expect(shellArgs(shell).slice(0, 3)).toEqual(['-i', '-l', '-c'])
    }
  })

  it('starts csh and tcsh as they accept it', () => {
    expect(shellArgs('/bin/tcsh')[0]).toBe('-ic')
  })

  it('starts PowerShell with its own options', () => {
    expect(shellArgs('/usr/local/bin/pwsh').slice(0, 2)).toEqual(['-Login', '-Command'])
  })
})

describe('parseShellPath', () => {
  it('takes PATH from between the marks, whatever the startup files print around them', () => {
    const output = `Welcome!\nPATH=/wrong\n${MARK}\nHOME=/home/a\nPATH=/a/bin:/b/bin\n${MARK}\nbye\n`
    expect(parseShellPath(output)).toBe('/a/bin:/b/bin')
  })

  it('finds nothing without both marks', () => {
    expect(parseShellPath(`${MARK}\nPATH=/a/bin\n`)).toBeUndefined()
  })

  it('finds nothing when the environment has no PATH', () => {
    expect(parseShellPath(`${MARK}\nHOME=/home/a\n${MARK}\n`)).toBeUndefined()
  })
})

describe('readShellPath', () => {
  let folder: string

  beforeEach(async () => {
    folder = await realpath(await mkdtemp(join(tmpdir(), 'aivengers-shell-')))
  })

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true })
  })

  /** A shell that runs what the app asks with sh, after its own startup lines. */
  async function fakeShell(startup: string): Promise<string> {
    const shell = join(folder, 'zsh')
    // The app passes -i -l -c and the command: the command is the fourth.
    await writeFile(shell, `#!/bin/sh\n${startup}\nexec /bin/sh -c "$4"\n`)
    await chmod(shell, 0o755)
    return shell
  }

  it("gives the PATH the user's startup files make", async () => {
    const shell = await fakeShell('echo "Last login: today"\nexport PATH="/custom/bin:$PATH"')

    expect(await readShellPath(shell)).toMatch(/^\/custom\/bin:/)
  })

  it('gives up on a shell that does not answer in time', async () => {
    const shell = await fakeShell('sleep 30')
    const started = Date.now()

    expect(await readShellPath(shell, 300)).toBeUndefined()
    expect(Date.now() - started).toBeLessThan(5_000)
  })

  it('gives nothing for a shell that is not there', async () => {
    expect(await readShellPath(join(folder, 'missing'))).toBeUndefined()
  })
})
