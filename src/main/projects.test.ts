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
    expect(await recent.listProjects()).toEqual([])
  })

  it('names a project after its folder', async () => {
    const site = await folder('my-site')

    expect(await recent.addProject(site)).toEqual({ name: 'my-site', path: site })
    expect(await recent.listProjects()).toEqual([{ name: 'my-site', path: site }])
  })

  it('puts a project opened again at the top, once', async () => {
    const a = await folder('a')
    const b = await folder('b')
    await recent.addProject(a)
    await recent.addProject(b)
    await recent.addProject(a)

    expect((await recent.listProjects()).map((p) => p.name)).toEqual(['a', 'b'])
  })

  it(`keeps the ${MAX_RECENT} most recent projects`, async () => {
    for (let i = 0; i <= MAX_RECENT; i++) await recent.addProject(await folder(`p${i}`))

    const names = (await recent.listProjects()).map((p) => p.name)
    expect(names).toHaveLength(MAX_RECENT)
    expect(names[0]).toBe(`p${MAX_RECENT}`)
    expect(names).not.toContain('p0')
  })

  it('leaves out a project whose folder was deleted', async () => {
    const kept = await folder('kept')
    const gone = await folder('gone')
    await recent.addProject(kept)
    await recent.addProject(gone)
    await rm(gone, { recursive: true })

    expect(await recent.listProjects()).toEqual([{ name: 'kept', path: kept }])
  })

  it('remembers across instances, through the file', async () => {
    const site = await folder('site')
    await recent.addProject(site)

    const again = new RecentProjects(join(home, 'data', 'projects.json'))
    expect(await again.listProjects()).toEqual([{ name: 'site', path: site }])
  })

  it('reads a broken file as no project', async () => {
    await mkdir(join(home, 'data'))
    await writeFile(join(home, 'data', 'projects.json'), '{ not json')

    expect(await recent.listProjects()).toEqual([])
  })

  describe('rename', () => {
    it('gives a project a name of its own, kept through the file', async () => {
      const site = await folder('my-site')
      await recent.addProject(site)

      expect(await recent.renameProject(site, '  Shop  ')).toEqual({ name: 'Shop', path: site })
      const again = new RecentProjects(join(home, 'data', 'projects.json'))
      expect(await again.listProjects()).toEqual([{ name: 'Shop', path: site }])
    })

    it('keeps the name when the project is opened again', async () => {
      const site = await folder('my-site')
      await recent.addProject(site)
      await recent.renameProject(site, 'Shop')

      expect(await recent.addProject(site)).toEqual({ name: 'Shop', path: site })
      expect(await recent.reopenProject(site)).toEqual({ name: 'Shop', path: site })
    })

    it('goes back to the name of the folder when the name is empty', async () => {
      const site = await folder('my-site')
      await recent.addProject(site)
      await recent.renameProject(site, 'Shop')

      expect(await recent.renameProject(site, '   ')).toEqual({ name: 'my-site', path: site })
    })

    it(`cuts a name to ${MAX_NAME} characters`, async () => {
      const site = await folder('my-site')
      await recent.addProject(site)

      const renamed = await recent.renameProject(site, 'x'.repeat(MAX_NAME + 5))
      expect(renamed?.name).toHaveLength(MAX_NAME)
    })

    it('refuses a path that is not in the list', async () => {
      expect(await recent.renameProject(await folder('other'), 'Other')).toBeNull()
      expect(await recent.listProjects()).toEqual([])
    })
  })

  describe('remove', () => {
    it('takes a project off the list and leaves its folder', async () => {
      const a = await folder('a')
      const b = await folder('b')
      await recent.addProject(a)
      await recent.addProject(b)

      expect((await recent.removeProject(a)).map((p) => p.name)).toEqual(['b'])
      expect(await recent.reopenProject(a)).toBeNull()
      expect((await stat(a)).isDirectory()).toBe(true)
    })

    it('forgets the name it was given', async () => {
      const site = await folder('my-site')
      await recent.addProject(site)
      await recent.renameProject(site, 'Shop')
      await recent.removeProject(site)

      expect(await recent.addProject(site)).toEqual({ name: 'my-site', path: site })
    })
  })

  describe('reopen', () => {
    it('opens a listed project and puts it at the top', async () => {
      const a = await folder('a')
      const b = await folder('b')
      await recent.addProject(a)
      await recent.addProject(b)

      expect(await recent.reopenProject(a)).toEqual({ name: 'a', path: a })
      expect((await recent.listProjects()).map((p) => p.name)).toEqual(['a', 'b'])
    })

    it('refuses a path that is not in the list', async () => {
      const other = await folder('other')

      expect(await recent.reopenProject(other)).toBeNull()
      expect(await recent.listProjects()).toEqual([])
    })

    it('refuses a project whose folder was deleted', async () => {
      const gone = await folder('gone')
      await recent.addProject(gone)
      await rm(gone, { recursive: true })

      expect(await recent.reopenProject(gone)).toBeNull()
    })
  })

  describe('closed paths', () => {
    it('keeps the paths closed to the agents, with their reasons, through the file', async () => {
      const shop = await folder('shop')
      await recent.addProject(shop)
      expect(await recent.closedPaths(shop)).toEqual([])

      const kept = await recent.setClosedPaths(shop, [
        { path: '.env', why: '  the keys of the shop  ' },
        { path: 'app\\keys/' },
        { path: './notes.md', why: ' ' }
      ])
      expect(kept).toEqual([
        { path: '.env', why: 'the keys of the shop' },
        { path: 'app/keys' },
        { path: 'notes.md' }
      ])
      expect(
        await new RecentProjects(join(home, 'data', 'projects.json')).closedPaths(shop)
      ).toEqual(kept)
      // Opened again, the project keeps them.
      await recent.addProject(shop)
      expect(await recent.closedPaths(shop)).toEqual(kept)
    })

    it('keeps each path once, and none inside a folder closed already', async () => {
      const shop = await folder('shop')
      await recent.addProject(shop)
      expect(
        await recent.setClosedPaths(shop, [
          { path: 'app/keys/a.pem' },
          { path: 'app' },
          { path: 'app', why: 'old' },
          { path: 'application' }
        ])
      ).toEqual([{ path: 'app', why: 'old' }, { path: 'application' }])
    })

    it('refuses a path outside the project, and a project not in the list', async () => {
      const shop = await folder('shop')
      await recent.addProject(shop)
      await expect(recent.setClosedPaths(shop, [{ path: '../other' }])).rejects.toThrow(
        'is not a path inside the project'
      )
      await expect(recent.setClosedPaths(shop, [{ path: '.' }])).rejects.toThrow()
      expect(await recent.setClosedPaths(await folder('other'), [{ path: 'a' }])).toBeNull()
    })

    it('opens everything again with an empty list', async () => {
      const shop = await folder('shop')
      await recent.addProject(shop)
      await recent.setClosedPaths(shop, [{ path: '.env' }])
      expect(await recent.setClosedPaths(shop, [])).toEqual([])
      expect(await recent.closedPaths(shop)).toEqual([])
    })
  })
})
