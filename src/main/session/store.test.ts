import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'fs/promises'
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
    goal: `Goal of ${id.slice(0, 1)}`,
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

  it('keeps what the user answered on the whiteboard with the session', async () => {
    const answeredRounds = [
      [{ question: 'Who buys the tea?', askedBy: ['Planner'], answer: 'Tea lovers.' }]
    ]
    const store = new SessionStore(join(folder, 'sessions'))
    store.saveSession({ ...saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'), answeredRounds })
    store.writePending()

    const read = await new SessionStore(join(folder, 'sessions')).readSession(ID_1)
    expect(read?.answeredRounds).toEqual(answeredRounds)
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

    // A folder for the project, one for the session in it, and the session's file.
    expect(await readdir(dir)).toEqual(['-work-site'])
    expect(await readdir(join(dir, '-work-site'))).toEqual([ID_1])
    expect(await readdir(join(dir, '-work-site', ID_1))).toEqual(['session.json'])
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
      title: 'Goal of 2',
      goal: 'Goal of 2',
      agents: [{ brand: 'claude', name: 'Planner', title: 'Claude Code' }],
      startedAt: '2026-12-19T12:00:00Z',
      updatedAt: '2026-12-19T13:00:00Z'
    })
  })

  it('names a session on one line, keeps the name after a restart, and goes back to its goal when the name is empty', async () => {
    const dir = join(folder, 'sessions')
    const store = new SessionStore(dir)
    const first = saved(ID_1, '/work/site', '2026-12-19T12:00:00Z')
    store.saveSession({
      ...first,
      session: { ...first.session, goal: 'A tea shop.\nIn two languages.' }
    })

    const renamed = await store.renameSession(ID_1, '  Tea\n shop   v2 ')
    expect(renamed).toMatchObject({ id: ID_1, title: 'Tea shop v2' })
    expect(await new SessionStore(dir).listSessions('/work/site')).toMatchObject([
      { title: 'Tea shop v2' }
    ])
    expect((await store.renameSession(ID_1, 'x'.repeat(120))).title).toHaveLength(80)

    const back = await store.renameSession(ID_1, '   ')
    expect(back.title).toBe('A tea shop.')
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

    expect(store.uploadsFolderOf(session, 'shared')).toBe(
      join(dir, '-work-site', ID_1, 'uploads', 'shared')
    )

    await mkdir(store.uploadsFolderOf(session, 'shared'), { recursive: true })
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
})
