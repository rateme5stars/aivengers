import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { emptyFolder, folderContents, listFolder, neverEmptied } from './folders'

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

describe('folderContents', () => {
  it('names all a folder holds, hidden ones too', async () => {
    expect(await folderContents(project)).toEqual(['.env', 'README.md', 'src'])
  })

  it('takes a folder with only what the system put there as empty', async () => {
    await writeFile(join(project, 'src', 'lib', '.DS_Store'), '')

    expect(await folderContents(join(project, 'src', 'lib'))).toEqual([])
  })
})

describe('neverEmptied', () => {
  const place = { platform: 'darwin' as const, home: '/Users/ann', data: '/Users/ann/.aivengers' }

  it('lets the folder of a project be emptied', () => {
    expect(neverEmptied('/Users/ann/work/shop', place)).toBeUndefined()
    expect(neverEmptied('/Users/ann/Desktop/shop', place)).toBeUndefined()
    expect(neverEmptied('/opt/shop', place)).toBeUndefined()
  })

  it.each([
    ['the home folder', '/Users/ann'],
    ['a folder above the home folder', '/Users'],
    ['the disk', '/'],
    ['a folder at the top of the disk', '/opt'],
    ['a folder of the user’s files', '/Users/ann/Desktop'],
    ['the folder of other disks', '/Volumes'],
    ['the folder of the app’s data', '/Users/ann/.aivengers'],
    ['a folder that holds the app’s data', '/data']
  ])('never empties %s', (_what, folder) => {
    const where = folder === '/data' ? { ...place, data: '/data/aivengers' } : place
    expect(neverEmptied(folder, where)).toContain('does not empty this folder')
  })
})

describe('emptyFolder', () => {
  it('sends all the folder holds to the Trash, and leaves the folder', async () => {
    const trashed: string[] = []

    const problems = await emptyFolder(project, async (path) => {
      trashed.push(path)
      await rm(path, { recursive: true })
    })

    expect(problems).toEqual([])
    expect(trashed).toEqual(['.env', 'README.md', 'src'].map((name) => join(project, name)))
    expect(await readdir(project)).toEqual([])
  })

  it('says what could not go, and goes on with the rest', async () => {
    const problems = await emptyFolder(project, async (path) => {
      if (path.endsWith('README.md')) throw new Error('the file is in use')
      await rm(path, { recursive: true })
    })

    expect(problems).toEqual(['README.md: the file is in use'])
    expect(await readdir(project)).toEqual(['README.md'])
  })
})
