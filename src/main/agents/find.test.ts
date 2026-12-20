import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findCommand, knownFolders, searchFolders, type Place } from './find'

let home: string
let mac: Place

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'aivengers-find-')))
  mac = { platform: 'darwin', home, env: {} }
})

afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

/** Puts a file in a folder of the test home, runnable or not. */
async function put(folder: string, name: string, runs = true): Promise<string> {
  await mkdir(join(home, folder), { recursive: true })
  const file = join(home, folder, name)
  await writeFile(file, '#!/bin/sh\n')
  await chmod(file, runs ? 0o755 : 0o644)
  return file
}

describe('knownFolders', () => {
  it('has the folders of the official installers on macOS and Linux', async () => {
    const folders = await knownFolders(mac)

    expect(folders).toContain(join(home, '.local', 'bin'))
    expect(folders).toContain(join(home, '.grok', 'bin'))
    expect(folders).toContain('/opt/homebrew/bin')
  })

  it('has the bin folder of every version of Node.js that nvm installed', async () => {
    await mkdir(join(home, '.nvm', 'versions', 'node', 'v22.1.0', 'bin'), { recursive: true })
    await mkdir(join(home, '.nvm', 'versions', 'node', 'v24.0.0', 'bin'), { recursive: true })

    const folders = await knownFolders(mac)

    expect(folders).toContain(join(home, '.nvm', 'versions', 'node', 'v22.1.0', 'bin'))
    expect(folders).toContain(join(home, '.nvm', 'versions', 'node', 'v24.0.0', 'bin'))
  })

  it('has the folders of the official installers and of npm on Windows', async () => {
    const folders = await knownFolders({
      platform: 'win32',
      home: 'C:\\Users\\a',
      env: {
        USERPROFILE: 'C:\\Users\\a',
        LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local',
        APPDATA: 'C:\\Users\\a\\AppData\\Roaming'
      }
    })

    expect(folders).toEqual(
      expect.arrayContaining([
        'C:\\Users\\a\\.local\\bin',
        'C:\\Users\\a\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin',
        'C:\\Users\\a\\AppData\\Local\\agy\\bin',
        'C:\\Users\\a\\.grok\\bin',
        'C:\\Users\\a\\AppData\\Roaming\\npm',
        'C:\\Users\\a\\AppData\\Local\\Microsoft\\WinGet\\Links'
      ])
    )
  })
})

describe('searchFolders', () => {
  it('puts the folders of the PATH first, in their order, and each folder once', async () => {
    const folders = await searchFolders(`/x/bin::${join(home, '.local', 'bin')}:/y/bin`, mac)

    expect(folders.slice(0, 3)).toEqual(['/x/bin', join(home, '.local', 'bin'), '/y/bin'])
    expect(folders.filter((one) => one === join(home, '.local', 'bin'))).toHaveLength(1)
  })
})

describe('findCommand', () => {
  it('finds a command that can run', async () => {
    const file = await put('bin', 'agy')

    expect(await findCommand('agy', [join(home, 'bin')], mac)).toBe(file)
  })

  it('takes it from the first folder that has it, as a terminal does', async () => {
    const first = await put('one', 'codex')
    await put('two', 'codex')

    expect(await findCommand('codex', [join(home, 'one'), join(home, 'two')], mac)).toBe(first)
  })

  it('finds nothing when no folder has it', async () => {
    expect(await findCommand('grok', [join(home, 'bin'), '/nowhere'], mac)).toBeUndefined()
  })

  it('passes over a file that cannot run, and a folder with its name', async () => {
    await put('one', 'claude', false)
    await mkdir(join(home, 'two', 'claude'), { recursive: true })

    const folders = [join(home, 'one'), join(home, 'two')]
    expect(await findCommand('claude', folders, mac)).toBeUndefined()
  })

  it('follows a link to the file, as the installers make, and passes over a broken one', async () => {
    const real = await put('versions', 'claude-2.1.0')
    await mkdir(join(home, 'bin'))
    await symlink(real, join(home, 'bin', 'claude'))
    await symlink(join(home, 'gone'), join(home, 'bin', 'codex'))

    expect(await findCommand('claude', [join(home, 'bin')], mac)).toBe(join(home, 'bin', 'claude'))
    expect(await findCommand('codex', [join(home, 'bin')], mac)).toBeUndefined()
  })

  it('on Windows, finds a command by the endings of PATHEXT', async () => {
    const file = await put('npm', 'codex.cmd', false)
    const windows: Place = { platform: 'win32', home, env: { PATHEXT: '.COM;.EXE;.CMD' } }

    expect(await findCommand('codex', [join(home, 'npm')], windows)).toBe(file)
  })
})
