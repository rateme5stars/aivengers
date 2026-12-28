import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '../../shared/api'
import { projectFolder, SessionStore, type Saved } from './store'

let folder: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'aivengers-store-'))
})

afterEach(async () => {
  vi.useRealTimers()
  await rm(folder, { recursive: true, force: true })
})

const ID_1 = '11111111-1111-4111-8111-111111111111'
const ID_2 = '22222222-2222-4222-8222-222222222222'

function saved(id: string, project: string, updatedAt: string): Saved {
  const session: Session = {
    id,
    project: { name: 'site', path: project },
    mode: 'free',
    agents: [
      { brand: 'claude', name: 'Planner', title: 'Claude Code', model: '', effort: '', mode: '' }
    ],
    startedAt: '2026-12-19T12:00:00Z'
  }
  return {
    session,
    agents: {
      Planner: { status: 'waiting', activity: [], setting: { model: '', effort: '', mode: '' } }
    },
    updatedAt
  }
}

describe('SessionStore', () => {
  it('keeps a session, and reads it back after a restart', async () => {
    const store = new SessionStore(join(folder, 'sessions'))
    store.saveSession(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.writePending()

    expect(await new SessionStore(join(folder, 'sessions')).readSession(ID_1)).toEqual(
      saved(ID_1, '/work/site', '2026-12-19T12:00:00Z')
    )
  })

  it('writes the changes that come together once, a moment later', async () => {
    vi.useFakeTimers()
    const dir = join(folder, 'sessions')
    const store = new SessionStore(dir)
    store.saveSession(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.saveSession(saved(ID_1, '/work/site', '2026-12-19T12:00:05Z'))
    // What waits is read as it is.
    expect((await store.readSession(ID_1))?.updatedAt).toBe('2026-12-19T12:00:05Z')

    vi.advanceTimersByTime(300)

    // A folder for the project, one for the session in it, and the files of the session.
    expect(await readdir(dir)).toEqual(['-work-site'])
    expect(await readdir(join(dir, '-work-site'))).toEqual([ID_1])
    expect(await readdir(join(dir, '-work-site', ID_1))).toEqual([
      'agents',
      'room.jsonl',
      'session.json',
      'whiteboard.json'
    ])
    expect((await new SessionStore(dir).readSession(ID_1))?.updatedAt).toBe('2026-12-19T12:00:05Z')
  })

  it('lists the sessions of a project, the most recent first', async () => {
    const store = new SessionStore(join(folder, 'sessions'))
    store.saveSession(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.saveSession(saved(ID_2, '/work/site', '2026-12-19T13:00:00Z'))
    store.saveSession(
      saved('33333333-3333-4333-8333-333333333333', '/work/other', '2026-12-19T14:00:00Z')
    )

    const list = await store.listSessions('/work/site')

    expect(list.map((info) => info.id)).toEqual([ID_2, ID_1])
    expect(list[0]).toEqual({
      id: ID_2,
      title: 'Free session',
      agents: [{ brand: 'claude', name: 'Planner', title: 'Claude Code' }],
      startedAt: '2026-12-19T12:00:00Z',
      updatedAt: '2026-12-19T13:00:00Z'
    })
  })

  it('names a session on one line, keeps the name after a restart, and goes back to the one it started with when the name is empty', async () => {
    const dir = join(folder, 'sessions')
    const store = new SessionStore(dir)
    const first = saved(ID_1, '/work/site', '2026-12-19T12:00:00Z')
    store.saveSession(first)

    const renamed = await store.renameSession(ID_1, '  Tea\n shop   v2 ')
    expect(renamed).toMatchObject({ id: ID_1, title: 'Tea shop v2' })
    expect(await new SessionStore(dir).listSessions('/work/site')).toMatchObject([
      { title: 'Tea shop v2' }
    ])
    expect((await store.renameSession(ID_1, 'x'.repeat(120))).title).toHaveLength(80)

    const back = await store.renameSession(ID_1, '   ')
    expect(back.title).toBe('Free session')
    expect((await new SessionStore(dir).readSession(ID_1))?.session).not.toHaveProperty('title')
    // The time it was last used stays: a name is not something that happened in it.
    expect(back.updatedAt).toBe('2026-12-19T12:00:00Z')
  })

  it('names the folder of a project after its path, as Claude Code does', () => {
    expect(projectFolder('/Users/ann/tea-shop')).toBe('-Users-ann-tea-shop')
    expect(projectFolder('C:\\Users\\ann\\Dự án')).toBe('C--Users-ann-D---n')
    // A very long path is cut, and a hash of the whole keeps two such paths apart.
    const long = projectFolder(`/work/${'a'.repeat(300)}/one`)
    expect(long).toHaveLength(200)
    expect(long).not.toBe(projectFolder(`/work/${'a'.repeat(300)}/two`))
  })

  it('keeps the data where only the user can open it', async () => {
    const dir = join(folder, 'data')
    const store = new SessionStore(dir)
    store.saveSession(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.writePending()

    for (const one of [dir, join(dir, '-work-site'), join(dir, '-work-site', ID_1)]) {
      expect((await stat(one)).mode & 0o777).toBe(0o700)
    }
  })

  it('does not list a kept session of a way to work the app does not have', async () => {
    const store = new SessionStore(join(folder, 'sessions'))
    const old = saved(ID_1, '/work/site', '2026-12-19T12:00:00Z')
    store.saveSession({ ...old, session: { ...old.session, mode: 'greenfield' as 'free' } })
    store.saveSession(saved(ID_2, '/work/site', '2026-12-19T13:00:00Z'))

    expect((await store.listSessions('/work/site')).map((info) => info.id)).toEqual([ID_2])
  })

  it('lists only the sessions of the project, when another path gives the same folder', async () => {
    const store = new SessionStore(join(folder, 'sessions'))
    store.saveSession(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.saveSession(saved(ID_2, '/work-site', '2026-12-19T13:00:00Z'))

    expect((await store.listSessions('/work/site')).map((info) => info.id)).toEqual([ID_1])
    expect((await store.listSessions('/work-site')).map((info) => info.id)).toEqual([ID_2])
  })

  it('lists nothing before the first session', async () => {
    expect(await new SessionStore(join(folder, 'none')).listSessions('/work/site')).toEqual([])
  })

  it('deletes a session, even one not written yet', async () => {
    const store = new SessionStore(join(folder, 'sessions'))
    store.saveSession(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.writePending()
    store.saveSession(saved(ID_2, '/work/site', '2026-12-19T12:00:00Z'))

    await store.removeSession(ID_1)
    await store.removeSession(ID_2)
    store.writePending()

    expect(await store.listSessions('/work/site')).toEqual([])
  })

  it('deletes the folder of a session with all it holds, and the project folder with its last session', async () => {
    const dir = join(folder, 'sessions')
    const store = new SessionStore(dir)
    store.saveSession(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.saveSession(saved(ID_2, '/work/site', '2026-12-19T12:00:00Z'))
    store.writePending()
    await mkdir(join(dir, '-work-site', ID_1, 'uploads'))
    await writeFile(join(dir, '-work-site', ID_1, 'uploads', 'mockup.png'), 'png')

    await store.removeSession(ID_1)
    expect(await readdir(join(dir, '-work-site'))).toEqual([ID_2])

    await store.removeSession(ID_2)
    expect(await readdir(dir)).toEqual([])
  })

  it('keeps the files of a session in its folder, and takes away what a session that never started left', async () => {
    const dir = join(folder, 'data')
    const store = new SessionStore(dir)
    const { session } = saved(ID_1, '/work/site', '2026-12-19T12:00:00Z')

    expect(store.uploadsFolderOf(session, 'planner')).toBe(
      join(dir, '-work-site', ID_1, 'uploads', 'planner')
    )

    await mkdir(store.uploadsFolderOf(session, 'planner'), { recursive: true })
    await store.discardSession(session)
    expect(await readdir(dir)).toEqual([])
  })

  it('takes no id it did not make: an id is never a path', async () => {
    const store = new SessionStore(join(folder, 'sessions'))
    await expect(store.readSession('../projects')).rejects.toThrow(
      'There is no session ../projects.'
    )
    await expect(store.removeSession('../../x')).rejects.toThrow()
  })

  describe('the files of a session', () => {
    /** A session in which the agent did `did` things, and `said` things were said in the room. */
    function grown(did: number, said: number, notes: string[] = []): Saved {
      const one = saved(ID_1, '/work/site', `2026-12-19T12:00:${String(did).padStart(2, '0')}Z`)
      one.agents.Planner.activity = Array.from({ length: did }, (_, n) => ({
        kind: 'text' as const,
        text: `step ${n + 1}`
      }))
      one.room = {
        entries: Array.from({ length: said }, (_, n) => ({
          kind: 'agent' as const,
          by: 'Planner',
          text: `line ${n + 1}`,
          time: '2026-12-19T12:00:00Z'
        }))
      }
      if (notes.length > 0) {
        one.notes = notes.map((text, n) => ({ number: n + 1, by: 'user', text }))
      }
      return one
    }
    const dir = (): string => join(folder, 'sessions')
    const file = (name: string): Promise<string> =>
      readFile(join(dir(), '-work-site', ID_1, name), 'utf8')
    const lines = async (name: string): Promise<unknown[]> =>
      (await file(name))
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line))

    it('keeps the session small, and what was said and done as a line for each entry', async () => {
      const store = new SessionStore(dir())
      store.saveSession(grown(2, 1, ['Use pnpm']))
      store.writePending()

      // The session holds each agent as it is now, and nothing of what it did.
      expect(JSON.parse(await file('session.json'))).toEqual({
        session: grown(2, 1).session,
        agents: { Planner: { status: 'waiting', setting: { model: '', effort: '', mode: '' } } },
        updatedAt: '2026-12-19T12:00:02Z'
      })
      expect(await lines('agents/planner.jsonl')).toEqual([
        { kind: 'text', text: 'step 1' },
        { kind: 'text', text: 'step 2' }
      ])
      expect(await lines('room.jsonl')).toHaveLength(1)
      expect(JSON.parse(await file('whiteboard.json'))).toEqual([
        { number: 1, by: 'user', text: 'Use pnpm' }
      ])
      // Read back, it is the session that was kept.
      expect(await new SessionStore(dir()).readSession(ID_1)).toEqual(grown(2, 1, ['Use pnpm']))
    })

    it('adds only the new lines to what grew, and leaves the lines before as they are', async () => {
      const store = new SessionStore(dir())
      store.saveSession(grown(2, 1))
      store.writePending()
      // A mark at the end of the first line of each file: a file written whole would lose it.
      const marked = async (name: string): Promise<void> => {
        const [first, ...rest] = (await file(name)).split('\n')
        await writeFile(join(dir(), '-work-site', ID_1, name), [`${first} `, ...rest].join('\n'))
      }
      await marked('agents/planner.jsonl')
      await marked('room.jsonl')

      store.saveSession(grown(3, 2))
      store.writePending()

      expect((await file('agents/planner.jsonl')).split('\n')[0].endsWith('} ')).toBe(true)
      expect((await file('room.jsonl')).split('\n')[0].endsWith('} ')).toBe(true)
      expect(await lines('agents/planner.jsonl')).toHaveLength(3)
      expect(await lines('room.jsonl')).toHaveLength(2)
      expect(await new SessionStore(dir()).readSession(ID_1)).toEqual(grown(3, 2))
    })

    it('goes on adding lines to a session read after a restart', async () => {
      const first = new SessionStore(dir())
      first.saveSession(grown(2, 1))
      first.writePending()

      const second = new SessionStore(dir())
      const kept = await second.readSession(ID_1)
      expect(kept).toEqual(grown(2, 1))
      second.saveSession(grown(4, 1))
      second.writePending()

      expect(await lines('agents/planner.jsonl')).toHaveLength(4)
      expect(await lines('room.jsonl')).toHaveLength(1)
      expect(await new SessionStore(dir()).readSession(ID_1)).toEqual(grown(4, 1))
    })

    it('keeps the roster with the session, and gives it back', async () => {
      const store = new SessionStore(dir())
      const one = grown(1, 1)
      one.roster = {
        members: { Planner: { presence: 'break', since: 't', missed: ['a line'] } },
        handovers: [
          { id: 1, from: 'Planner', to: 'Critic', reason: 'away', body: 'w', received: false }
        ],
        leaves: []
      }
      store.saveSession(one)
      store.writePending()

      expect((await new SessionStore(dir()).readSession(ID_1))?.roster).toEqual(one.roster)
    })

    it('writes the notes again only when they change', async () => {
      const store = new SessionStore(dir())
      store.saveSession(grown(1, 0, ['Use pnpm']))
      store.writePending()
      const before = (await stat(join(dir(), '-work-site', ID_1, 'whiteboard.json'))).ino

      store.saveSession(grown(2, 0, ['Use pnpm']))
      store.writePending()
      expect((await stat(join(dir(), '-work-site', ID_1, 'whiteboard.json'))).ino).toBe(before)

      // A note removed: the file holds the notes as they are now.
      store.saveSession(grown(3, 0))
      store.writePending()
      expect(JSON.parse(await file('whiteboard.json'))).toEqual([])
      expect((await new SessionStore(dir()).readSession(ID_1))?.notes).toBeUndefined()
    })

    it('leaves out a line cut short, and writes the file whole the next time', async () => {
      const first = new SessionStore(dir())
      first.saveSession(grown(2, 1))
      first.writePending()
      // The app was cut off while it wrote a line.
      await appendFile(join(dir(), '-work-site', ID_1, 'agents/planner.jsonl'), '{"kind":"te')

      const second = new SessionStore(dir())
      expect(await second.readSession(ID_1)).toEqual(grown(2, 1))
      second.saveSession(grown(3, 1))
      second.writePending()

      expect(await lines('agents/planner.jsonl')).toEqual(grown(3, 1).agents.Planner.activity)
    })

    it('reads a session kept before in one file, and writes it in the files of now', async () => {
      const old = grown(2, 1, ['Use pnpm'])
      await mkdir(join(dir(), '-work-site', ID_1), { recursive: true })
      await writeFile(join(dir(), '-work-site', ID_1, 'session.json'), JSON.stringify(old))

      const store = new SessionStore(dir())
      expect(await store.readSession(ID_1)).toEqual(old)
      expect(await store.listSessions('/work/site')).toHaveLength(1)
      store.saveSession(grown(3, 1, ['Use pnpm']))
      store.writePending()

      expect(JSON.parse(await file('session.json'))).not.toHaveProperty('room')
      expect(await lines('agents/planner.jsonl')).toHaveLength(3)
      expect(await new SessionStore(dir()).readSession(ID_1)).toEqual(grown(3, 1, ['Use pnpm']))
    })

    it('lists the sessions without reading what was said and done in them', async () => {
      const store = new SessionStore(dir())
      store.saveSession(grown(2, 1))
      store.writePending()
      // Files of lines that cannot be read: the list does not need them.
      await writeFile(join(dir(), '-work-site', ID_1, 'room.jsonl'), 'not json')
      await rm(join(dir(), '-work-site', ID_1, 'agents'), { recursive: true })

      expect(
        (await new SessionStore(dir()).listSessions('/work/site')).map((info) => info.id)
      ).toEqual([ID_1])
    })
  })
})
