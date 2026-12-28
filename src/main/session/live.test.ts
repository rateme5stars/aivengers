import { describe, expect, it, vi } from 'vitest'
import type { Session, SessionSnapshot } from '../../shared/api'
import { NeedsNewStart, type AgentRoad, type Listener } from './agent'
import type { Fence } from '../fence/rules'
import { fenceNote, pathRuleText } from '../fence/explain'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { AppTools } from '../tools/server'
import {
  fenceTools,
  LiveSession,
  openToolsWithoutFence,
  withFirstNote,
  withGivenFolders,
  type Opener
} from './live'

const SESSION: Session = {
  id: '5b1f0a52-3c4d-4e8f-9a1b-2c3d4e5f6a7b',
  project: { name: 'my-site', path: '/work/my-site' },
  mode: 'free',
  agents: [
    {
      brand: 'claude',
      name: 'Planner',
      title: 'Claude Code',
      model: 'opus',
      effort: 'high',
      mode: 'plan'
    },
    { brand: 'claude', name: 'Critic', title: 'Claude Code', model: '', effort: '', mode: '' }
  ],
  startedAt: '2026-12-19T12:00:00Z'
}

/** A turn the test ends by hand. */
interface Pending {
  text: string
  listen: Listener
  answer: (result: string) => void
  fail: (error: Error) => void
}

/** Agents whose turns the test plays: each message waits until the test ends it. */
function roads(): {
  open: Opener & ReturnType<typeof vi.fn>
  turns: Pending[]
  road: Record<'stopTurn' | 'closeCli' | 'changeSetting', ReturnType<typeof vi.fn>>
} {
  const turns: Pending[] = []
  const road = {
    stopTurn: vi.fn(async () => {}),
    closeCli: vi.fn(),
    changeSetting: vi.fn(async () => {})
  }
  const open = vi.fn(async (_agent, _cwd, listen: Listener) => {
    const opened: AgentRoad = {
      sendMessage: (text) =>
        new Promise((answer, fail) => turns.push({ text, listen, answer, fail })),
      ...road
    }
    return opened
  })
  return { open: open as Opener & typeof open, turns, road }
}

/** Waits until the promises the session started have moved on. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done))

function live(open: Opener): { session: LiveSession; last: () => SessionSnapshot } {
  const published: SessionSnapshot[] = []
  const session = new LiveSession(SESSION, (snapshot) => published.push(snapshot), open)
  return { session, last: () => published.at(-1)! }
}

describe('LiveSession', () => {
  it('starts with every agent waiting with what was chosen for it, and opens no CLI', () => {
    const { open } = roads()
    const { session } = live(open)

    expect(session.snapshot()).toEqual({
      session: SESSION.id,
      version: 0,
      agents: {
        Planner: {
          status: 'waiting',
          activity: [],
          setting: { model: 'opus', effort: 'high', mode: 'plan' }
        },
        Critic: { status: 'waiting', activity: [], setting: { model: '', effort: '', mode: '' } }
      }
    })
    expect(open).not.toHaveBeenCalled()
  })

  it('gives how each turn ended: done, failed with why, or stopped', async () => {
    const { open, turns } = roads()
    const { session } = live(open)

    const done = session.agent('Planner').sendMessage('One')
    await settle()
    turns[0].answer('Done.')
    expect(await done).toEqual({ outcome: 'done' })

    const failed = session.agent('Planner').sendMessage('Two')
    await settle()
    turns[1].fail(new Error('It broke.'))
    expect(await failed).toEqual({ outcome: 'failed', error: 'It broke.' })

    const stopped = session.agent('Critic').sendMessage('Three')
    await settle()
    await session.agent('Critic').stopTurn()
    turns[2].fail(new Error('error_during_execution'))
    expect(await stopped).toEqual({ outcome: 'stopped' })
  })

  it('gives a turn that failed because the CLI could not open', async () => {
    const open = vi.fn().mockRejectedValueOnce(new Error('Claude Code is not installed.'))
    const { session } = live(open)

    expect(await session.agent('Planner').sendMessage('Hello')).toEqual({
      outcome: 'failed',
      error: 'Claude Code is not installed.'
    })
  })

  it('gives a turn that the close of the session ended', async () => {
    const { open, turns } = roads()
    const { session } = live(open)
    const turn = session.agent('Planner').sendMessage('Hello')
    await settle()

    session.stopAllClis()
    turns[0].fail(new Error('The CLI stopped.'))

    expect(await turn).toEqual({
      outcome: 'failed',
      error: 'The session closed during this turn.'
    })
  })

  it('talks to no agent by itself: a session that starts sends nothing', async () => {
    const { open, turns } = roads()
    const { session } = live(open)
    await settle()

    expect(open).not.toHaveBeenCalled()
    expect(turns).toEqual([])
    expect(session.snapshot().agents.Planner.activity).toEqual([])
  })

  it('shows the id the CLI gives the conversation', async () => {
    const { open, turns } = roads()
    const { session, last } = live(open)

    session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].listen.session('abc-123')

    expect(last().agents.Planner.sessionId).toBe('abc-123')
    expect(last().agents.Critic.sessionId).toBeUndefined()
  })

  it('changes the setting of an agent: its CLI takes it, or opens with it', async () => {
    const { open, road } = roads()
    const { session, last } = live(open)
    const change = { model: 'haiku', effort: 'low', mode: 'plan' }

    // Not open yet: it opens with the new setting.
    await session.configureAgent('Critic', change)
    expect(road.changeSetting).not.toHaveBeenCalled()
    session.agent('Critic').sendMessage('Hello')
    await settle()
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Critic', ...change }),
      '/work/my-site',
      expect.anything(),
      undefined
    )

    // Open: its CLI is told.
    await session.configureAgent('Critic', { ...change, effort: 'high' })
    expect(road.changeSetting).toHaveBeenCalledWith({ ...change, effort: 'high' })
    expect(last().agents.Critic.setting).toEqual({ ...change, effort: 'high' })
  })

  it('keeps the setting when the CLI refuses the change', async () => {
    const { open, road } = roads()
    const { session } = live(open)
    session.agent('Planner').sendMessage('Hello')
    await settle()
    road.changeSetting.mockRejectedValueOnce(new Error('No such model.'))

    await expect(
      session.configureAgent('Planner', { model: 'nope', effort: '', mode: '' })
    ).rejects.toThrow('No such model.')
    expect(session.snapshot().agents.Planner.setting.model).toBe('opus')
  })

  it('gathers all an agent wrote in its last turn, and only that turn', async () => {
    const { open, turns } = roads()
    const { session } = live(open)
    expect(session.readLastTurnReply('Planner')).toBe('')

    session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].listen.activity({ kind: 'text', text: 'I look first.' })
    turns[0].listen.activity({ kind: 'tool', tool: 'Read', detail: 'package.json' })
    turns[0].listen.activity({ kind: 'text', text: 'It is a shop.' })
    // While the turn runs: what was written so far.
    expect(session.readLastTurnReply('Planner')).toBe('I look first.\n\nIt is a shop.')
    turns[0].answer('It is a shop.')
    await settle()
    expect(session.readLastTurnReply('Planner')).toBe('I look first.\n\nIt is a shop.')

    session.agent('Planner').sendMessage('And who buys?')
    await settle()
    expect(session.readLastTurnReply('Planner')).toBe('')
    turns[1].listen.activity({ kind: 'text', text: 'Shops.' })
    turns[1].answer('Shops.')
    await settle()

    expect(session.readLastTurnReply('Planner')).toBe('Shops.')
    expect(session.readLastTurnReply('Critic')).toBe('')
    expect(() => session.readLastTurnReply('Nobody')).toThrow('No agent of the session')
  })

  it('opens the agent in the project folder with its first message, and shows the turn', async () => {
    const { open, turns } = roads()
    const { session, last } = live(open)

    session.agent('Planner').sendMessage('Hello')
    expect(last().agents.Planner).toMatchObject({
      status: 'working',
      activity: [{ kind: 'sent', text: 'Hello' }]
    })
    await settle()
    expect(open).toHaveBeenCalledWith(
      SESSION.agents[0],
      '/work/my-site',
      expect.anything(),
      undefined
    )

    turns[0].listen.activity({ kind: 'tool', tool: 'Read', detail: 'package.json' })
    turns[0].listen.activity({ kind: 'text', text: 'Hi.' })
    turns[0].answer('Hi.')
    await settle()

    expect(last().agents.Planner).toMatchObject({
      status: 'waiting',
      activity: [
        { kind: 'sent', text: 'Hello' },
        { kind: 'tool', tool: 'Read', detail: 'package.json' },
        { kind: 'text', text: 'Hi.' },
        { kind: 'turn_end', ms: expect.any(Number) }
      ]
    })
    // The other agent was sent nothing.
    expect(last().agents.Critic.activity).toEqual([])
  })

  it('keeps one CLI per agent, for the whole conversation', async () => {
    const { open, turns } = roads()
    const { session } = live(open)

    session.agent('Planner').sendMessage('One')
    await settle()
    turns[0].answer('ok')
    await settle()
    session.agent('Planner').sendMessage('Two')
    await settle()

    expect(open).toHaveBeenCalledTimes(1)
    expect(turns.map((turn) => turn.text)).toEqual(['One', 'Two'])
  })

  it('takes no message for an agent that is working', async () => {
    const { open } = roads()
    const { session } = live(open)
    session.agent('Planner').sendMessage('One')

    expect(() => session.agent('Planner').sendMessage('Two')).toThrow(
      'Planner is still working on its turn.'
    )
    expect(() => session.agent('Nobody').sendMessage('Hi')).toThrow(
      'No agent of the session is called Nobody.'
    )
    expect(() => session.agent('Critic').sendMessage('  ')).toThrow('The message is empty.')
  })

  it('shows why a turn failed, and says the agent failed until its next turn', async () => {
    const { open, turns } = roads()
    const { session, last } = live(open)

    session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].fail(new Error('It broke.'))
    await settle()

    expect(last().agents.Planner).toMatchObject({
      status: 'failed',
      activity: [
        { kind: 'sent', text: 'Hello' },
        { kind: 'error', text: 'It broke.' },
        { kind: 'turn_end', ms: expect.any(Number), failed: true }
      ]
    })
    // It takes its next message as any agent that waits.
    const next = session.agent('Planner').sendMessage('Again')
    await settle()
    expect(last().agents.Planner.status).toBe('working')
    turns[1].answer('Done.')
    expect(await next).toEqual({ outcome: 'done' })
    expect(last().agents.Planner.status).toBe('waiting')
  })

  it('ends the CLI of a turn that failed, whatever failed: the next message starts a new one, in the same conversation', async () => {
    const { open, turns, road } = roads()
    const { session } = live(open)

    const failed = session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].listen.session('abc-123')
    turns[0].fail(new Error('Usage limit reached.'))
    await failed
    await settle()

    expect(road.closeCli).toHaveBeenCalledTimes(1)
    // No CLI starts before a message comes.
    expect(open).toHaveBeenCalledTimes(1)

    const next = session.agent('Planner').sendMessage('Again')
    await settle()
    expect(open).toHaveBeenCalledTimes(2)
    expect(open).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Planner' }),
      '/work/my-site',
      expect.anything(),
      'abc-123'
    )
    expect(turns[1].text).toBe('Again')
    turns[1].answer('Done.')
    expect(await next).toEqual({ outcome: 'done' })
  })

  it('keeps the CLI of a turn that is done or was stopped', async () => {
    const { open, turns, road } = roads()
    const { session } = live(open)

    const done = session.agent('Planner').sendMessage('One')
    await settle()
    turns[0].answer('Done.')
    await done
    const stopped = session.agent('Planner').sendMessage('Two')
    await settle()
    await session.agent('Planner').stopTurn()
    turns[1].fail(new Error('error_during_execution'))
    expect(await stopped).toEqual({ outcome: 'stopped' })
    const again = session.agent('Planner').sendMessage('Three')
    await settle()
    turns[2].answer('Done.')
    await again

    expect(open).toHaveBeenCalledTimes(1)
    expect(road.closeCli).not.toHaveBeenCalled()
  })

  it('leaves the CLI of the other agents when the turn of one failed', async () => {
    const { open, turns, road } = roads()
    const { session, last } = live(open)
    const planner = session.agent('Planner').sendMessage('One')
    const critic = session.agent('Critic').sendMessage('Two')
    await settle()

    turns[0].fail(new Error('It broke.'))
    await planner
    await settle()

    expect(road.closeCli).toHaveBeenCalledTimes(1)
    expect(last().agents.Critic.status).toBe('working')
    turns[1].answer('Done.')
    expect(await critic).toEqual({ outcome: 'done' })
    expect(last().agents).toMatchObject({
      Planner: { status: 'failed' },
      Critic: { status: 'waiting' }
    })
  })

  it('takes a new setting after a turn that failed without telling the CLI that is gone, and starts the next with it', async () => {
    const { open, turns, road } = roads()
    const { session, last } = live(open)
    const failed = session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].fail(new Error('It broke.'))
    await failed

    const change = { model: 'haiku', effort: '', mode: 'plan' }
    await session.configureAgent('Planner', change)

    expect(road.changeSetting).not.toHaveBeenCalled()
    expect(last().agents.Planner.setting).toEqual(change)
    session.agent('Planner').sendMessage('Again')
    await settle()
    expect(open).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Planner', ...change }),
      '/work/my-site',
      expect.anything(),
      undefined
    )
  })

  it('takes back what an agent asked permission for when its turn ends, however it ends', async () => {
    const { open, turns } = roads()
    const { session, last } = live(open)

    // Failed: the CLI went while it asked.
    const failed = session.agent('Planner').sendMessage('Run it.')
    await settle()
    const asked = turns[0].listen.ask({ tool: 'shell', detail: 'npm test' })
    await settle()
    const id = last().agents.Planner.permissions![0].id
    turns[0].fail(new Error('The CLI stopped before it answered.'))
    await failed
    expect(await asked).toBeUndefined()
    expect(last().agents.Planner.permissions).toBeUndefined()
    expect(() => session.answerPermission('Planner', id, true)).toThrow(
      'does not wait for this permission any more'
    )

    // Done: the CLI ended its turn and left a question behind.
    const done = session.agent('Critic').sendMessage('Run it.')
    await settle()
    const left = turns[1].listen.ask({ tool: 'shell', detail: 'ls' })
    await settle()
    turns[1].answer('Done.')
    await done
    expect(await left).toBeUndefined()
    expect(last().agents.Critic.permissions).toBeUndefined()
  })

  it('shows why the CLI could not open, and tries again with the next message', async () => {
    const open = vi.fn().mockRejectedValueOnce(new Error('Claude Code is not installed.'))
    const { session, last } = live(open)

    session.agent('Planner').sendMessage('Hello')
    await settle()
    expect(last().agents.Planner.activity).toContainEqual({
      kind: 'error',
      text: 'Claude Code is not installed.'
    })

    session.agent('Planner').sendMessage('Again')
    await settle()
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('stops a turn, and says the user stopped it', async () => {
    const { open, turns, road } = roads()
    const { session, last } = live(open)
    session.agent('Planner').sendMessage('Hello')
    await settle()

    await session.agent('Planner').stopTurn()
    expect(road.stopTurn).toHaveBeenCalled()
    // The CLI ends the stopped turn in its own way.
    turns[0].fail(new Error('error_during_execution'))
    await settle()

    expect(last().agents.Planner.activity.slice(1)).toEqual([
      { kind: 'error', text: 'You stopped this turn.' },
      { kind: 'turn_end', ms: expect.any(Number) }
    ])
  })

  it('puts what an agent asks permission for to the user, and gives the CLI the answer', async () => {
    const { open, turns } = roads()
    const { session, last } = live(open)
    session.agent('Planner').sendMessage('Hello')
    await settle()

    const shell = turns[0].listen.ask({ tool: 'shell', detail: 'npm test', command: 'npm test' })
    const edit = turns[0].listen.ask({ tool: 'edit', detail: 'app.ts', paths: ['src/app.ts'] })
    // Both wait, the first asked first.
    expect(last().agents.Planner.permissions).toEqual([
      { id: '1', tool: 'shell', detail: 'npm test', command: 'npm test' },
      { id: '2', tool: 'edit', detail: 'app.ts', paths: ['src/app.ts'] }
    ])

    session.answerPermission('Planner', '1', true)
    session.answerPermission('Planner', '2', false)
    expect(await shell).toBe(true)
    expect(await edit).toBe(false)
    expect(last().agents.Planner.permissions).toBeUndefined()
    // An answer goes once.
    expect(() => session.answerPermission('Planner', '1', true)).toThrow(
      'Planner does not wait for this permission any more.'
    )
  })

  it('takes back what was asked when the turn stops, when the CLI takes it back, and when the session closes', async () => {
    const { open, turns } = roads()
    const { session, last } = live(open)
    session.agent('Planner').sendMessage('Hello')
    session.agent('Critic').sendMessage('Hello')
    await settle()

    const stopped = turns[0].listen.ask({ tool: 'shell', detail: 'ls' })
    await session.agent('Planner').stopTurn()
    expect(await stopped).toBeUndefined()

    const cli = new AbortController()
    const withdrawn = turns[1].listen.ask({ tool: 'shell', detail: 'ls' }, cli.signal)
    expect(last().agents.Critic.permissions).toHaveLength(1)
    cli.abort()
    expect(await withdrawn).toBeUndefined()
    expect(last().agents.Critic.permissions).toBeUndefined()

    const closing = turns[1].listen.ask({ tool: 'shell', detail: 'ls' })
    session.stopAllClis()
    expect(await closing).toBeUndefined()
    // Nobody can answer a closed session.
    expect(await turns[1].listen.ask({ tool: 'shell', detail: 'ls' })).toBeUndefined()
  })

  it('opens again without what was asked: the CLI that asked is gone', () => {
    const kept = {
      Planner: {
        status: 'working' as const,
        activity: [],
        setting: { model: '', effort: '', mode: '' },
        permissions: [{ id: '1', tool: 'shell', detail: 'ls' }]
      }
    }
    const session = new LiveSession(SESSION, () => {}, roads().open, kept)

    expect(session.snapshot().agents.Planner.permissions).toBeUndefined()
  })

  it('opens again with what each agent did, and goes on with its conversation', async () => {
    const { open } = roads()
    const kept = {
      Planner: {
        status: 'working' as const,
        activity: [{ kind: 'sent' as const, text: 'Hello' }, { kind: 'turn_end' as const }],
        setting: { model: 'haiku', effort: '', mode: 'plan' },
        sessionId: 'abc-123'
      }
    }
    const session = new LiveSession(SESSION, () => {}, open, kept)

    expect(session.snapshot().agents.Planner).toEqual({ ...kept.Planner, status: 'waiting' })
    // A turn that failed is still the last of the agent when the session opens again.
    const failed = new LiveSession(SESSION, () => {}, open, {
      Planner: { ...kept.Planner, status: 'failed' }
    })
    expect(failed.snapshot().agents.Planner.status).toBe('failed')
    session.agent('Planner').sendMessage('Again')
    await settle()
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Planner', model: 'haiku' }),
      '/work/my-site',
      expect.anything(),
      'abc-123'
    )
  })

  it('ends a turn that runs when it closes, and says so', async () => {
    const { open } = roads()
    const { session, last } = live(open)
    session.agent('Planner').sendMessage('Hello')
    await settle()

    session.stopAllClis()

    expect(last().agents.Planner).toMatchObject({
      status: 'waiting',
      activity: [
        { kind: 'sent', text: 'Hello' },
        { kind: 'error', text: 'The session closed during this turn.' },
        { kind: 'turn_end', ms: expect.any(Number) }
      ]
    })
  })

  it('closes the CLI of every agent it opened, and takes no more messages', async () => {
    const { open, road } = roads()
    const { session } = live(open)
    session.agent('Planner').sendMessage('Hello')
    await settle()

    session.stopAllClis()
    await settle()

    expect(road.closeCli).toHaveBeenCalledTimes(1)
    expect(() => session.agent('Critic').sendMessage('Hi')).toThrow('The session is closed.')
  })
})

describe('LiveSession: a change the CLI takes only when it starts', () => {
  const change = { model: 'm', effort: '', mode: 'read-only' }

  it('ends the CLI, and the next message opens it with the change', async () => {
    const { open, turns, road } = roads()
    const { session, last } = live(open)
    const first = session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].answer('Hi.')
    await first

    road.changeSetting.mockRejectedValueOnce(new NeedsNewStart('Only in a new session.'))
    await session.configureAgent('Planner', change)
    await settle()
    expect(road.closeCli).toHaveBeenCalledTimes(1)
    expect(last().agents.Planner.setting).toEqual(change)

    const next = session.agent('Planner').sendMessage('Again')
    await settle()
    expect(open).toHaveBeenCalledTimes(2)
    expect(open.mock.calls.at(-1)![0]).toMatchObject({ name: 'Planner', ...change })
    turns[1].answer('Hi.')
    await next
  })

  it('waits for the end of the turn the agent is in, and changes nothing', async () => {
    const { open, turns, road } = roads()
    const { session, last } = live(open)
    const turn = session.agent('Planner').sendMessage('Hello')
    await settle()
    const before = last().agents.Planner.setting

    road.changeSetting.mockRejectedValueOnce(new NeedsNewStart('Only in a new session.'))
    await expect(session.configureAgent('Planner', change)).rejects.toThrow(
      'Planner takes this change only when its CLI starts again: make it once its turn has ended.'
    )
    expect(road.closeCli).not.toHaveBeenCalled()
    expect(last().agents.Planner.setting).toEqual(before)
    turns[0].answer('Hi.')
    await turn
  })

  it('takes during a turn a change the CLI takes at once', async () => {
    const { open, turns, road } = roads()
    const { session, last } = live(open)
    const turn = session.agent('Planner').sendMessage('Hello')
    await settle()

    await session.configureAgent('Planner', change)
    expect(road.changeSetting).toHaveBeenCalledWith(change)
    expect(last().agents.Planner.setting).toEqual(change)
    expect(last().agents.Planner.status).toBe('working')
    turns[0].answer('Hi.')
    await turn
  })
})

describe('LiveSession: what the CLI says it runs with', () => {
  it('shows the mode the CLI says it is in, and opens it again with that mode', async () => {
    const { open, turns } = roads()
    const { session, last } = live(open)

    const turn = session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].listen.setting({ mode: 'manual' })
    expect(last().agents.Planner.setting.mode).toBe('manual')
    turns[0].fail(new Error('It died.'))
    await turn

    // The road was dropped with the failure: the next one opens as the agent now is.
    const next = session.agent('Planner').sendMessage('Again')
    await settle()
    expect(open.mock.calls.at(-1)![0]).toMatchObject({ name: 'Planner', mode: 'manual' })
    turns[1].answer('Hi.')
    await next
  })
})

describe('LiveSession: what a turn used', () => {
  it('keeps with the end of a turn how long it ran and the tokens its CLI counted, part by part', async () => {
    const { open, turns } = roads()
    const { session } = live(open)

    const turn = session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].listen.usage({ input: 10, output: 1, cacheRead: 100, cacheWrite: 0 })
    turns[0].listen.usage({ input: 5, output: 2, cacheRead: 50, cacheWrite: 7, costUsd: 0.01 })
    turns[0].answer('Hi.')
    await turn

    expect(session.snapshot().agents.Planner.activity.at(-1)).toEqual({
      kind: 'turn_end',
      ms: expect.any(Number),
      usage: { input: 15, output: 3, cacheRead: 150, cacheWrite: 7, costUsd: 0.01 }
    })

    // The next turn starts from nothing; a CLI that counts nothing leaves no count.
    const next = session.agent('Planner').sendMessage('Again')
    await settle()
    turns[1].answer('Hi.')
    await next
    expect(session.snapshot().agents.Planner.activity.at(-1)).toEqual({
      kind: 'turn_end',
      ms: expect.any(Number)
    })
  })

  it('keeps what was counted before a turn failed', async () => {
    const { open, turns } = roads()
    const { session } = live(open)

    const turn = session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].listen.usage({ input: 10, output: 1, cacheRead: 0, cacheWrite: 0 })
    turns[0].fail(new Error('It died.'))
    await turn

    expect(session.snapshot().agents.Planner.activity.at(-1)).toMatchObject({
      kind: 'turn_end',
      usage: { input: 10, output: 1 },
      failed: true
    })
  })
})

describe('LiveSession: agents that come and go', () => {
  /** A session of its own: the test adds agents to it. */
  function grows(open: Opener): { session: LiveSession; listed: Session } {
    const listed: Session = { ...SESSION, agents: [...SESSION.agents] }
    return { session: new LiveSession(listed, () => {}, open), listed }
  }

  it('takes in an agent the session lists, and opens its CLI with its first message', async () => {
    const { open, turns } = roads()
    const { session, listed } = grows(open)
    expect(() => session.addAgent('Helper')).toThrow()
    listed.agents.push({
      brand: 'agy',
      name: 'Helper',
      title: 'Antigravity',
      model: 'fast',
      effort: '',
      mode: 'auto'
    })

    session.addAgent('Helper')

    expect(session.snapshot().agents.Helper).toEqual({
      status: 'waiting',
      activity: [],
      setting: { model: 'fast', effort: '', mode: 'auto' }
    })
    expect(() => session.addAgent('Helper')).toThrow('in the session already')
    const turn = session.agent('Helper').sendMessage('Hello')
    await settle()
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Helper', brand: 'agy' }),
      '/work/my-site',
      expect.anything(),
      undefined
    )
    turns[0].answer('Hi.')
    expect(await turn).toEqual({ outcome: 'done' })
  })

  it('ends the CLI of an agent that rests and keeps its conversation for the next message', async () => {
    const { open, turns, road } = roads()
    const { session } = live(open)
    const first = session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].listen.session('abc-123')
    // In a turn, its CLI is not ended.
    expect(() => session.closeAgentCli('Planner')).toThrow('still working')
    turns[0].answer('Hi.')
    await first

    session.closeAgentCli('Planner')
    await settle()

    expect(road.closeCli).toHaveBeenCalledTimes(1)
    expect(session.readAgentWork('Planner').hasConversation).toBe(true)
    const next = session.agent('Planner').sendMessage('Back?')
    await settle()
    expect(open).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Planner' }),
      '/work/my-site',
      expect.anything(),
      'abc-123'
    )
    turns[1].answer('Back.')
    await next
  })

  it('forgets the conversation of an agent, and gives the id it had', async () => {
    const { open, turns } = roads()
    const { session } = live(open)
    expect(session.forgetAgentConversation('Planner')).toBeUndefined()
    const first = session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].listen.session('abc-123')
    turns[0].answer('Hi.')
    await first

    expect(session.forgetAgentConversation('Planner')).toBe('abc-123')

    expect(session.readAgentWork('Planner').hasConversation).toBe(false)
    expect(session.snapshot().agents.Planner.sessionId).toBeUndefined()
  })

  it('says when the CLI started a new conversation in place of the one the agent had', async () => {
    const { open, turns } = roads()
    const { session } = live(open)
    const first = session.agent('Planner').sendMessage('Hello')
    await settle()
    turns[0].listen.session('abc-123')
    turns[0].answer('Hi.')
    // The first conversation of an agent is no new one.
    expect(await first).toEqual({ outcome: 'done' })
    session.closeAgentCli('Planner')

    const next = session.agent('Planner').sendMessage('Back?')
    await settle()
    turns[1].listen.session('other-456')
    turns[1].answer('Who are you?')

    expect(await next).toEqual({ outcome: 'done', newConversation: true })
  })
})

describe('the note of the fence', () => {
  const fence: Fence = {
    project: '/Users/ann/shop',
    closed: [],
    open: [],
    roots: ['/Users'],
    temp: [],
    sockets: [],
    keychain: false
  }

  it('tells the agent what the fence keeps it from, and why a write fails', () => {
    const note = fenceNote()
    expect(note).toContain('.env files and keys')
    expect(note).toContain('only your own files and temporary folders can be written')
  })

  it('goes with the first message only, before the words of the user', async () => {
    const sent: string[] = []
    const road: AgentRoad = {
      sendMessage: async (text) => {
        sent.push(text)
        return ''
      },
      stopTurn: vi.fn(async () => {}),
      changeSetting: vi.fn(async () => {}),
      closeCli: vi.fn()
    }
    const noted = withFirstNote(road, 'A note.')
    await noted.sendMessage('Build a shop.')
    await noted.sendMessage('Go on.')
    expect(sent).toEqual(["A note.\n\nThe user's message:\nBuild a shop.", 'Go on.'])
    await noted.stopTurn()
    noted.closeCli()
    expect(road.stopTurn).toHaveBeenCalled()
    expect(road.closeCli).toHaveBeenCalled()

    // Without a note the words go as they are; what goes with the road closes with it.
    const closing = vi.fn()
    const plain = withFirstNote(road, undefined, closing)
    await plain.sendMessage('Build a shop.')
    expect(sent.at(-1)).toBe('Build a shop.')
    plain.closeCli()
    expect(closing).toHaveBeenCalled()
  })

  it('opens to read the folders of the files the user gave the agent, as the system names them', () => {
    const real = (path: string): string => path.replace('/home/ann', '/Users/ann')
    const given = withGivenFolders(fence, ['/home/ann/.aivengers/p/s/uploads/shared'], real)

    expect(given.open).toEqual([
      { path: '/Users/ann/.aivengers/p/s/uploads/shared', write: false, given: true }
    ])
    expect(pathRuleText(given, '/Users/ann/.aivengers/p/s/uploads/shared/mockup.png')).toBe(
      '/Users/ann/.aivengers/p/s/uploads/shared/mockup.png: you can read, not write it. Files the user gave you: they are read, not changed.'
    )
    // The rest of the app's data stays closed.
    expect(pathRuleText(given, '/Users/ann/.aivengers/p/s/session.json')).toContain(
      'you can neither read nor write it'
    )
    expect(withGivenFolders(fence, [])).toBe(fence)
  })

  it('gives an agent inside the fence the rules of its own fence, for a path from the project too', async () => {
    const tools = new AppTools()
    const endpoint = await fenceTools(
      { ...fence, closed: [{ path: '/Users/ann/shop/.env', dir: false }] },
      tools
    )
    const client = new Client({ name: 'a-cli', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(endpoint.url)))
    const said = async (args: Record<string, string>): Promise<string> => {
      const answer = await client.callTool({ name: 'rules', arguments: args })
      return (answer.content as { text: string }[])[0].text
    }
    expect(await said({})).toContain('# The rules of AIvengers')
    expect(await said({ path: '.env' })).toBe(
      '/Users/ann/shop/.env: you can neither read nor write it. Closed: it holds secrets by its name.'
    )
    await client.close()
    endpoint.closeEndpoint()
    tools.closeServer()
  })

  it('gives an agent without a fence the tools only it has, and rules that say nothing holds it', async () => {
    const tools = new AppTools()
    const endpoint = await openToolsWithoutFence('/Users/ann/shop', [{ path: 'keys' }], tools, [
      {
        name: 'read_room',
        title: 'Read the room',
        description: 'Reads the room.',
        inputSchema: { type: 'object' },
        call: async () => ({ text: 'The room is quiet.' })
      }
    ])
    expect(endpoint.tools).toEqual(['rules', 'read_room'])
    const client = new Client({ name: 'a-cli', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(endpoint.url)))
    const said = async (name: string, args: Record<string, string>): Promise<string> => {
      const answer = await client.callTool({ name, arguments: args })
      return (answer.content as { text: string }[])[0].text
    }
    expect(await said('rules', {})).toContain('runs you without a sandbox')
    expect(await said('rules', { path: 'keys' })).toContain('to the agents: keys.')
    expect(await said('read_room', {})).toBe('The room is quiet.')
    await client.close()
    endpoint.closeEndpoint()
    tools.closeServer()
  })
})
