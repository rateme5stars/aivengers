import { describe, expect, it, vi } from 'vitest'
import type { Session } from '../../shared/api'
import type { AgentRoad, Listener } from '../session/agent'
import { LiveSession, type Opener } from '../session/live'
import type { AgentMessage, Mode, SessionBrief } from '../modes/mode'
import { MAX_REMINDERS, Orchestrator } from './orchestrator'

const SESSION: Session = {
  id: 'session-1',
  project: { name: 'my-site', path: '/work/my-site' },
  mode: 'free',
  agents: [
    { brand: 'claude', name: 'Planner', title: 'Claude Code', model: '', effort: '', mode: '' },
    { brand: 'agy', name: 'Critic', title: 'Antigravity', model: '', effort: '', mode: '' }
  ],
  startedAt: '2026-12-24T12:00:00Z'
}

/**
 * A session whose CLIs the test plays: it notes what each agent is sent, and
 * what the orchestrator tells of the turns that end. A turn goes on until the
 * test ends it with `finishTurn`.
 */
function running(): {
  lead: Orchestrator
  live: LiveSession
  sent: [agent: string, text: string][]
  road: Record<'stopTurn' | 'closeCli', ReturnType<typeof vi.fn>>
  /** Ends the turn an agent is in: well, or with the error of its CLI. */
  finishTurn: (agent: string, error?: string) => Promise<void>
  /** An agent writes a piece of its answer, during its turn. */
  write: (agent: string, text: string) => void
  /** What the mode answers the next time it is asked; taken once. */
  next: { afterAgentTurn: AgentMessage[] }
  /** How often the orchestrator passed on that the mode changed, and how the mode says so. */
  changed: { count: number; tell: () => void; send: (messages: AgentMessage[]) => void }
  /** What the mode was told of the turns that ended, in order: "Planner done: <reply>". */
  told: string[]
} {
  const sent: [string, string][] = []
  const turns = new Map<
    string,
    { resolve: (answer: string) => void; reject: (error: Error) => void }
  >()
  const told: string[] = []
  const next = { afterAgentTurn: [] as AgentMessage[] }
  const changed = {
    count: 0,
    tell: (): void => {},
    send: (() => {}) as (messages: AgentMessage[]) => void
  }
  const road = { stopTurn: vi.fn(async () => {}), closeCli: vi.fn() }
  const listeners = new Map<string, Listener>()
  const open: Opener = async (agent, _cwd, listen) => {
    listeners.set(agent.name, listen)
    const opened: AgentRoad = {
      sendMessage: (text) => {
        sent.push([agent.name, text])
        return new Promise<string>((resolve, reject) => turns.set(agent.name, { resolve, reject }))
      },
      changeSetting: async () => {},
      ...road
    }
    return opened
  }
  const live = new LiveSession(SESSION, () => {}, open)
  // A mode the test plays: at the start every agent is greeted by its name; it notes
  // what it is told, and answers with the messages the test put in `next`.
  const mode: Mode = {
    toolsFor: () => [],
    messagesAtStart: (brief) =>
      brief.agents.map((agent) => ({ agent: agent.name, text: `Hello, ${agent.name}.` })),
    messagesAfterAgentTurn: (agent, end, reply) => {
      told.push(`${agent} ${end.outcome}: ${reply}`)
      return next.afterAgentTurn.splice(0)
    },
    listenToChanges: (listener) => (changed.tell = listener),
    listenToMessages: (listener) => (changed.send = listener)
  }
  const lead = new Orchestrator(live, mode, () => (changed.count += 1))
  const finishTurn = async (agent: string, error?: string): Promise<void> => {
    const turn = turns.get(agent)!
    if (error === undefined) turn.resolve('')
    else turn.reject(new Error(error))
    await settle()
  }
  const write = (agent: string, text: string): void =>
    listeners.get(agent)!.activity({ kind: 'text', text })
  return { lead, live, sent, road, write, finishTurn, told, next, changed }
}

const BRIEF: SessionBrief = {
  agents: [
    { name: 'Planner', cli: 'Claude Code' },
    { name: 'Critic', cli: 'Antigravity' }
  ]
}

/** Waits until the promises the session started have moved on. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done))

describe('Orchestrator', () => {
  it('sends nothing before it is told to', async () => {
    const { sent } = running()
    await settle()

    expect(sent).toEqual([])
  })

  it('sends the messages the mode starts with, to all at once', async () => {
    const { lead, live, sent } = running()

    lead.sendStartMessages(BRIEF)
    await settle()

    expect(sent).toEqual([
      ['Planner', 'Hello, Planner.'],
      ['Critic', 'Hello, Critic.']
    ])
    expect(live.snapshot().agents.Planner.status).toBe('working')
    expect(live.snapshot().agents.Critic.status).toBe('working')
  })

  it('sends messages the mode made for something the user did, and names the agents in a turn', async () => {
    const { lead, live, sent, finishTurn } = running()

    lead.sendModeMessages([{ agent: 'Critic', text: 'Review the shop.' }])
    await settle()

    expect(sent).toEqual([['Critic', 'Review the shop.']])
    expect(lead.listAgentsInTurn()).toEqual(['Critic'])
    // What the side of the CLIs knows of the agent, for a mode that shows it to another agent.
    expect(live.readAgentWork('Critic')).toEqual({
      working: true,
      lastMessage: 'Review the shop.',
      lastReply: '',
      hasConversation: false
    })
    expect(live.readAgentWork('Planner')).toEqual({
      working: false,
      lastMessage: '',
      lastReply: '',
      hasConversation: false
    })
    await finishTurn('Critic')
    expect(lead.listAgentsInTurn()).toEqual([])
  })

  it('sends what the mode answers when an agent ends its turn', async () => {
    const { lead, write, finishTurn, sent, told, next } = running()
    lead.sendStartMessages(BRIEF)
    await settle()
    sent.length = 0

    write('Planner', 'A plan in three steps.')
    next.afterAgentTurn.push({ agent: 'Planner', text: 'Say more about step two.' })
    await finishTurn('Planner')

    expect(sent).toEqual([['Planner', 'Say more about step two.']])
    expect(told).toEqual(['Planner done: A plan in three steps.'])
    expect(lead.listAgentsInTurn()).toEqual(['Critic', 'Planner'])
  })

  it('tells when each agent ends its turn, with all the agent wrote in it', async () => {
    const { lead, write, finishTurn, told } = running()
    lead.sendStartMessages(BRIEF)
    await settle()

    write('Critic', 'I read the brief.')
    write('Critic', 'Who buys the tea?')
    await finishTurn('Critic')

    expect(told).toEqual(['Critic done: I read the brief.\n\nWho buys the tea?'])
    expect(lead.listAgentsInTurn()).toEqual(['Planner'])
  })

  it('counts a turn that failed or was stopped as ended, and says which', async () => {
    const { lead, write, finishTurn, told } = running()
    lead.sendStartMessages(BRIEF)
    await settle()

    await finishTurn('Planner', 'The CLI is out of credit.')
    write('Critic', 'I start.')
    await lead.stopAgentTurn('Critic')
    await finishTurn('Critic')

    expect(told).toEqual(['Planner failed: ', 'Critic stopped: I start.'])
  })

  it('tells again after a later turn, with the reply of that turn alone', async () => {
    const { lead, write, finishTurn, told } = running()
    lead.sendStartMessages(BRIEF)
    await settle()
    write('Critic', 'Who buys the tea?')
    await finishTurn('Critic')
    told.length = 0

    lead.sendModeMessages([{ agent: 'Critic', text: 'Shops buy it.' }])
    await settle()
    write('Critic', 'Then I agree.')
    await finishTurn('Critic')

    expect(told).toEqual(['Critic done: Then I agree.'])
  })

  it('tells nothing of the turns a closed session cut short', async () => {
    const { lead, told } = running()
    lead.sendStartMessages(BRIEF)
    await settle()

    lead.closeSession()
    await settle()

    expect(told).toEqual([])
    expect(lead.listAgentsInTurn()).toEqual([])
  })

  it('tells the mode of a message that could not go, as a turn that failed, and sends the others', async () => {
    const { lead, sent, told, finishTurn } = running()
    lead.sendStartMessages(BRIEF)
    await settle()
    // Planner still works: a message to it cannot go; the one to Critic does.
    await finishTurn('Critic')
    told.length = 0

    lead.sendModeMessages([
      { agent: 'Planner', text: 'To Planner.' },
      { agent: 'Nobody', text: 'To nobody.' },
      { agent: 'Critic', text: 'To Critic.' }
    ])
    await settle()

    expect(told).toEqual(['Planner failed: ', 'Nobody failed: '])
    expect(sent).not.toContainEqual(['Planner', 'To Planner.'])
    expect(sent.at(-1)).toEqual(['Critic', 'To Critic.'])
    expect(lead.listAgentsInTurn()).toEqual(['Planner', 'Critic'])
  })

  /** A session where Planner is in a turn whose message expects an answer. */
  async function expecting(): Promise<ReturnType<typeof running> & { answered: { now: boolean } }> {
    const session = running()
    const answered = { now: false }
    session.lead.sendModeMessages([
      {
        agent: 'Planner',
        text: 'Hand it in.',
        expects: { isMet: () => answered.now, reminder: 'You handed in nothing.' }
      }
    ])
    await settle()
    return { ...session, answered }
  }

  it('reminds an agent when its turn ends well without what its message expected, three times at most', async () => {
    const { lead, sent, told, finishTurn } = await expecting()
    const reminders = (): number =>
      sent.filter(([, text]) => text === 'You handed in nothing.').length

    await finishTurn('Planner')

    // The agent gets a turn more, and the mode is not told of the one that ended.
    expect(sent.at(-1)).toEqual(['Planner', 'You handed in nothing.'])
    expect(told).toEqual([])
    expect(lead.listAgentsInTurn()).toEqual(['Planner'])

    // Still nothing: it is reminded again, up to three times in all.
    await finishTurn('Planner')
    expect(reminders()).toBe(2)
    await finishTurn('Planner')
    expect(reminders()).toBe(MAX_REMINDERS)
    expect(told).toEqual([])

    // Still nothing after the last reminder: the mode is told, and nobody is reminded again.
    await finishTurn('Planner')
    expect(reminders()).toBe(3)
    expect(told[0]).toBe('Planner done: ')
    expect(lead.listAgentsInTurn()).toEqual([])
  })

  it('reminds nobody that did what its message expected, also after the reminder', async () => {
    const first = await expecting()
    first.answered.now = true
    await first.finishTurn('Planner')
    expect(first.sent.at(-1)).toEqual(['Planner', 'Hand it in.'])
    expect(first.told[0]).toBe('Planner done: ')

    const second = await expecting()
    await second.finishTurn('Planner')
    second.answered.now = true
    await second.finishTurn('Planner')
    expect(second.told[0]).toBe('Planner done: ')
  })

  it('does not remind an agent whose turn failed or was stopped', async () => {
    const { sent, told, finishTurn } = await expecting()

    await finishTurn('Planner', 'Not signed in.')

    expect(sent.at(-1)).toEqual(['Planner', 'Hand it in.'])
    expect(told[0]).toBe('Planner failed: ')
  })

  it('does not remind an agent after a later message that expects nothing', async () => {
    const { lead, sent, told, finishTurn, answered } = await expecting()
    answered.now = true
    await finishTurn('Planner')
    answered.now = false
    told.length = 0

    lead.sendModeMessages([{ agent: 'Planner', text: 'Hello' }])
    await settle()
    await finishTurn('Planner')

    expect(sent.at(-1)).toEqual(['Planner', 'Hello'])
    expect(told[0]).toBe('Planner done: ')
  })

  it('passes on that the mode changed, until the session is closed', () => {
    const { lead, changed } = running()

    changed.tell()
    expect(changed.count).toBe(1)

    lead.closeSession()
    changed.tell()
    expect(changed.count).toBe(1)
  })

  it('sends the messages the mode hands it between two moments, and tells one that cannot go as a turn that failed', async () => {
    const { lead, sent, told, changed, finishTurn } = running()
    lead.sendModeMessages([{ agent: 'Planner', text: 'Work' }])
    await settle()

    // The mode hands a message over while an agent works, such as a question of that agent.
    changed.send([{ agent: 'Critic', text: 'A question' }])
    await settle()
    expect(sent.at(-1)).toEqual(['Critic', 'A question'])
    await finishTurn('Critic')
    expect(told.at(-1)).toBe('Critic done: ')

    // One for an agent that is in a turn cannot go: the mode is told at once.
    changed.send([{ agent: 'Planner', text: 'Another' }])
    expect(told.at(-1)).toMatch(/^Planner failed: /)

    lead.closeSession()
    changed.send([{ agent: 'Critic', text: 'Too late' }])
    await settle()
    expect(sent.at(-1)).toEqual(['Critic', 'A question'])
  })

  it('stops the turn of an agent', async () => {
    const { lead, road } = running()
    lead.sendModeMessages([{ agent: 'Critic', text: 'Hello' }])
    await settle()

    await lead.stopAgentTurn('Critic')

    expect(road.stopTurn).toHaveBeenCalledTimes(1)
  })

  it('ends the session: the CLIs stop, and no message goes any more', async () => {
    const { lead, road, sent } = running()
    lead.sendModeMessages([{ agent: 'Critic', text: 'Hello' }])
    await settle()

    lead.closeSession()
    await settle()

    expect(road.closeCli).toHaveBeenCalledTimes(1)
    lead.sendModeMessages([{ agent: 'Planner', text: 'Hi' }])
    await settle()
    expect(sent).toEqual([['Critic', 'Hello']])
  })
})
