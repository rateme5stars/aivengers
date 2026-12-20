import { mkdtemp, readdir, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '../../shared/api'
import { SessionStore, type Saved } from './store'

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
    store.save(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.flush()

    expect(await new SessionStore(join(folder, 'sessions')).read(ID_1)).toEqual(
      saved(ID_1, '/work/site', '2026-12-19T12:00:00Z')
    )
  })

  it('writes the changes that come together once, a moment later', async () => {
    vi.useFakeTimers()
    const dir = join(folder, 'sessions')
    const store = new SessionStore(dir)
    store.save(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.save(saved(ID_1, '/work/site', '2026-12-19T12:00:05Z'))
    // What waits is read as it is.
    expect((await store.read(ID_1))?.updatedAt).toBe('2026-12-19T12:00:05Z')

    vi.advanceTimersByTime(300)

    expect(await readdir(dir)).toEqual([`${ID_1}.json`])
    expect((await new SessionStore(dir).read(ID_1))?.updatedAt).toBe('2026-12-19T12:00:05Z')
  })

  it('lists the sessions of a project, the most recent first', async () => {
    const store = new SessionStore(join(folder, 'sessions'))
    store.save(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.save(saved(ID_2, '/work/site', '2026-12-19T13:00:00Z'))
    store.save(saved('33333333-3333-4333-8333-333333333333', '/work/other', '2026-12-19T14:00:00Z'))

    const list = await store.list('/work/site')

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
    store.save({ ...first, session: { ...first.session, goal: 'A tea shop.\nIn two languages.' } })

    const renamed = await store.rename(ID_1, '  Tea\n shop   v2 ')
    expect(renamed).toMatchObject({ id: ID_1, title: 'Tea shop v2' })
    expect(await new SessionStore(dir).list('/work/site')).toMatchObject([{ title: 'Tea shop v2' }])
    expect((await store.rename(ID_1, 'x'.repeat(120))).title).toHaveLength(80)

    const back = await store.rename(ID_1, '   ')
    expect(back.title).toBe('A tea shop.')
    expect((await new SessionStore(dir).read(ID_1))?.session).not.toHaveProperty('title')
    // The time it was last used stays: a name is not something that happened in it.
    expect(back.updatedAt).toBe('2026-12-19T12:00:00Z')
  })

  it('lists nothing before the first session', async () => {
    expect(await new SessionStore(join(folder, 'none')).list('/work/site')).toEqual([])
  })

  it('deletes a session, even one not written yet', async () => {
    const store = new SessionStore(join(folder, 'sessions'))
    store.save(saved(ID_1, '/work/site', '2026-12-19T12:00:00Z'))
    store.flush()
    store.save(saved(ID_2, '/work/site', '2026-12-19T12:00:00Z'))

    await store.remove(ID_1)
    await store.remove(ID_2)
    store.flush()

    expect(await store.list('/work/site')).toEqual([])
  })

  it('takes no id it did not make: an id is never a path', async () => {
    const store = new SessionStore(join(folder, 'sessions'))
    await expect(store.read('../projects')).rejects.toThrow('There is no session ../projects.')
    await expect(store.remove('../../x')).rejects.toThrow()
  })
})
