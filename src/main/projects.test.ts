import { mkdir, mkdtemp, rm, stat, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_NAME, MAX_RECENT, RecentProjects } from './projects'

let home: string
let recent: RecentProjects

/** Makes a folder in the test's own folder and returns its path. */
async function folder(name: string): Promise<string> {
  const path = join(home, name)
  await mkdir(path, { recursive: true })
  return path
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'aivengers-projects-'))
  recent = new RecentProjects(join(home, 'data', 'projects.json'))
})

afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

describe('RecentProjects', () => {
  it('starts empty', async () => {
    expect(await recent.list()).toEqual([])
  })

  it('names a project after its folder', async () => {
    const site = await folder('my-site')

    expect(await recent.add(site)).toEqual({ name: 'my-site', path: site })
    expect(await recent.list()).toEqual([{ name: 'my-site', path: site }])
  })

  it('puts a project opened again at the top, once', async () => {
    const a = await folder('a')
    const b = await folder('b')
    await recent.add(a)
    await recent.add(b)
    await recent.add(a)

    expect((await recent.list()).map((p) => p.name)).toEqual(['a', 'b'])
  })

  it(`keeps the ${MAX_RECENT} most recent projects`, async () => {
    for (let i = 0; i <= MAX_RECENT; i++) await recent.add(await folder(`p${i}`))

    const names = (await recent.list()).map((p) => p.name)
    expect(names).toHaveLength(MAX_RECENT)
    expect(names[0]).toBe(`p${MAX_RECENT}`)
    expect(names).not.toContain('p0')
  })

  it('leaves out a project whose folder was deleted', async () => {
    const kept = await folder('kept')
    const gone = await folder('gone')
    await recent.add(kept)
    await recent.add(gone)
    await rm(gone, { recursive: true })

    expect(await recent.list()).toEqual([{ name: 'kept', path: kept }])
  })

  it('remembers across instances, through the file', async () => {
    const site = await folder('site')
    await recent.add(site)

    const again = new RecentProjects(join(home, 'data', 'projects.json'))
    expect(await again.list()).toEqual([{ name: 'site', path: site }])
  })

  it('reads a broken file as no project', async () => {
    await mkdir(join(home, 'data'))
    await writeFile(join(home, 'data', 'projects.json'), '{ not json')

    expect(await recent.list()).toEqual([])
  })

  describe('rename', () => {
    it('gives a project a name of its own, kept through the file', async () => {
      const site = await folder('my-site')
      await recent.add(site)

      expect(await recent.rename(site, '  Shop  ')).toEqual({ name: 'Shop', path: site })
      const again = new RecentProjects(join(home, 'data', 'projects.json'))
      expect(await again.list()).toEqual([{ name: 'Shop', path: site }])
    })

    it('keeps the name when the project is opened again', async () => {
      const site = await folder('my-site')
      await recent.add(site)
      await recent.rename(site, 'Shop')

      expect(await recent.add(site)).toEqual({ name: 'Shop', path: site })
      expect(await recent.reopen(site)).toEqual({ name: 'Shop', path: site })
    })

    it('goes back to the name of the folder when the name is empty', async () => {
      const site = await folder('my-site')
      await recent.add(site)
      await recent.rename(site, 'Shop')

      expect(await recent.rename(site, '   ')).toEqual({ name: 'my-site', path: site })
    })

    it(`cuts a name to ${MAX_NAME} characters`, async () => {
      const site = await folder('my-site')
      await recent.add(site)

      const renamed = await recent.rename(site, 'x'.repeat(MAX_NAME + 5))
      expect(renamed?.name).toHaveLength(MAX_NAME)
    })

    it('refuses a path that is not in the list', async () => {
      expect(await recent.rename(await folder('other'), 'Other')).toBeNull()
      expect(await recent.list()).toEqual([])
    })
  })

  describe('remove', () => {
    it('takes a project off the list and leaves its folder', async () => {
      const a = await folder('a')
      const b = await folder('b')
      await recent.add(a)
      await recent.add(b)

      expect((await recent.remove(a)).map((p) => p.name)).toEqual(['b'])
      expect(await recent.reopen(a)).toBeNull()
      expect((await stat(a)).isDirectory()).toBe(true)
    })

    it('forgets the name it was given', async () => {
      const site = await folder('my-site')
      await recent.add(site)
      await recent.rename(site, 'Shop')
      await recent.remove(site)

      expect(await recent.add(site)).toEqual({ name: 'my-site', path: site })
    })
  })

  describe('reopen', () => {
    it('opens a listed project and puts it at the top', async () => {
      const a = await folder('a')
      const b = await folder('b')
      await recent.add(a)
      await recent.add(b)

      expect(await recent.reopen(a)).toEqual({ name: 'a', path: a })
      expect((await recent.list()).map((p) => p.name)).toEqual(['a', 'b'])
    })

    it('refuses a path that is not in the list', async () => {
      const other = await folder('other')

      expect(await recent.reopen(other)).toBeNull()
      expect(await recent.list()).toEqual([])
    })

    it('refuses a project whose folder was deleted', async () => {
      const gone = await folder('gone')
      await recent.add(gone)
      await rm(gone, { recursive: true })

      expect(await recent.reopen(gone)).toBeNull()
    })
  })

  describe('closed paths', () => {
    it('keeps the paths closed to the agents, with their reasons, through the file', async () => {
      const shop = await folder('shop')
      await recent.add(shop)
      expect(await recent.closed(shop)).toEqual([])

      const kept = await recent.setClosed(shop, [
        { path: '.env', why: '  the keys of the shop  ' },
        { path: 'app\\keys/' },
        { path: './notes.md', why: ' ' }
      ])
      expect(kept).toEqual([
        { path: '.env', why: 'the keys of the shop' },
        { path: 'app/keys' },
        { path: 'notes.md' }
      ])
      expect(await new RecentProjects(join(home, 'data', 'projects.json')).closed(shop)).toEqual(
        kept
      )
      // Opened again, the project keeps them.
      await recent.add(shop)
      expect(await recent.closed(shop)).toEqual(kept)
    })

    it('keeps each path once, and none inside a folder closed already', async () => {
      const shop = await folder('shop')
      await recent.add(shop)
      expect(
        await recent.setClosed(shop, [
          { path: 'app/keys/a.pem' },
          { path: 'app' },
          { path: 'app', why: 'old' },
          { path: 'application' }
        ])
      ).toEqual([{ path: 'app', why: 'old' }, { path: 'application' }])
    })

    it('refuses a path outside the project, and a project not in the list', async () => {
      const shop = await folder('shop')
      await recent.add(shop)
      await expect(recent.setClosed(shop, [{ path: '../other' }])).rejects.toThrow(
        'is not a path inside the project'
      )
      await expect(recent.setClosed(shop, [{ path: '.' }])).rejects.toThrow()
      expect(await recent.setClosed(await folder('other'), [{ path: 'a' }])).toBeNull()
    })

    it('opens everything again with an empty list', async () => {
      const shop = await folder('shop')
      await recent.add(shop)
      await recent.setClosed(shop, [{ path: '.env' }])
      expect(await recent.setClosed(shop, [])).toEqual([])
      expect(await recent.closed(shop)).toEqual([])
    })
  })
})
