import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listFolder } from './folders'

let home: string
let project: string

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'aivengers-folders-')))
  project = join(home, 'site')
  await mkdir(join(project, 'src', 'lib'), { recursive: true })
  await writeFile(join(project, 'README.md'), '')
  await writeFile(join(project, '.env'), '')
  await writeFile(join(project, 'src', 'main.ts'), '')
  await mkdir(join(home, 'outside'))
})

afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

describe('listFolder', () => {
  it('lists the project folder: folders first, then files, by name, with the files that hold secrets marked', async () => {
    expect(await listFolder(project, '')).toEqual([
      { name: 'src', path: 'src', dir: true },
      { name: '.env', path: '.env', dir: false, secret: true },
      { name: 'README.md', path: 'README.md', dir: false }
    ])
  })

  it('lists a folder inside, with paths from the project folder', async () => {
    expect(await listFolder(project, 'src')).toEqual([
      { name: 'lib', path: 'src/lib', dir: true },
      { name: 'main.ts', path: 'src/main.ts', dir: false }
    ])
  })

  it('lists an empty folder as empty', async () => {
    expect(await listFolder(project, 'src/lib')).toEqual([])
  })

  it('refuses a path that leads out of the project', async () => {
    await expect(listFolder(project, '../outside')).rejects.toThrow('not in the project')
  })

  it('refuses a link that leads out of the project', async () => {
    await symlink(join(home, 'outside'), join(project, 'away'))

    await expect(listFolder(project, 'away')).rejects.toThrow('not in the project')
  })
})
