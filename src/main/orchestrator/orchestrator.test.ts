import { describe, expect, it, vi } from 'vitest'
import type { Session } from '../../shared/api'
import type { AgentRoad, Listener } from '../session/agent'
import { LiveSession, type Opener } from '../session/live'
import { Orchestrator } from './orchestrator'

const SESSION: Session = {
  id: 'session-1',
  project: { name: 'my-site', path: '/work/my-site' },
  goal: 'A shop that sells tea.',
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
  /** What the orchestrator told, in order: "Planner done: <reply>", "all: Planner=<reply> | Critic=<reply>". */
  told: string[]
} {
  const sent: [string, string][] = []
  const turns = new Map<
    string,
    { resolve: (answer: string) => void; reject: (error: Error) => void }
  >()
  const told: string[] = []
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
  const lead = new Orchestrator(live, {
    onAgentTurnEnded: (agent, end, reply) => told.push(`${agent} ${end.outcome}: ${reply}`),
    onEveryAgentTurnEnded: (lastReplies) =>
      told.push(`all: ${[...lastReplies].map(([agent, reply]) => `${agent}=${reply}`).join(' | ')}`)
  })
  const finishTurn = async (agent: string, error?: string): Promise<void> => {
    const turn = turns.get(agent)!
    if (error === undefined) turn.resolve('')
    else turn.reject(new Error(error))
    await settle()
  }
  const write = (agent: string, text: string): void =>
    listeners.get(agent)!.activity({ kind: 'text', text })
  return { lead, live, sent, road, write, finishTurn, told }
}

const GOAL = { goal: 'A shop that sells tea.', agents: [{ name: 'Planner' }, { name: 'Critic' }] }

/** Waits until the promises the session started have moved on. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done))

describe('Orchestrator', () => {
  it('sends nothing before it is told to', async () => {
    const { sent } = running()
    await settle()

    expect(sent).toEqual([])
  })

  it('gives every agent the goal when the session starts, at once', async () => {
    const { lead, live, sent } = running()

    lead.sendGoalToEveryAgent({
      goal: 'A shop that sells tea.',
      agents: [{ name: 'Planner' }, { name: 'Critic' }]
    })
    await settle()

    expect(sent).toEqual([
      ['Planner', 'A shop that sells tea.'],
      ['Critic', 'A shop that sells tea.']
    ])
    expect(live.snapshot().agents.Planner.status).toBe('working')
    expect(live.snapshot().agents.Critic.status).toBe('working')
  })

  it('gives each agent the shared files, and its own context and files only', async () => {
    const { lead, sent } = running()

    lead.sendGoalToEveryAgent({
      goal: 'A shop that sells tea.',
      sharedFiles: ['/data/shared/mockup.png'],
      agents: [
        { name: 'Planner', privateContext: 'You lead.', privateFiles: ['/data/planner/spec.md'] },
        { name: 'Critic' }
      ]
    })
    await settle()

    const [planner, critic] = sent.map(([, text]) => text)
    expect(planner).toContain('A shop that sells tea.')
    expect(planner).toContain('/data/shared/mockup.png')
    expect(planner).toContain('Only for you; the other agents do not see this:\nYou lead.')
    expect(planner).toContain('/data/planner/spec.md')
    expect(critic).toContain('/data/shared/mockup.png')
    expect(critic).not.toContain('You lead.')
    expect(critic).not.toContain('/data/planner/spec.md')
  })

  it('tells when each agent ends its turn, with all the agent wrote in it', async () => {
    const { lead, write, finishTurn, told } = running()
    lead.sendGoalToEveryAgent(GOAL)
    await settle()
    expect(lead.isAnyAgentInTurn()).toBe(true)

    write('Critic', 'I read the goal.')
    write('Critic', 'Who buys the tea?')
    await finishTurn('Critic')

    expect(told).toEqual(['Critic done: I read the goal.\n\nWho buys the tea?'])
    expect(lead.isAnyAgentInTurn()).toBe(true)
  })

  it('tells when every agent has ended, with the last reply of each', async () => {
    const { lead, write, finishTurn, told } = running()
    lead.sendGoalToEveryAgent(GOAL)
    await settle()

    write('Critic', 'Who buys the tea?')
    await finishTurn('Critic')
    write('Planner', 'A plan in three steps.')
    await finishTurn('Planner')

    expect(told).toEqual([
      'Critic done: Who buys the tea?',
      'Planner done: A plan in three steps.',
      'all: Planner=A plan in three steps. | Critic=Who buys the tea?'
    ])
    expect(lead.isAnyAgentInTurn()).toBe(false)
  })

  it('counts a turn that failed or was stopped as ended, and says which', async () => {
    const { lead, write, finishTurn, told } = running()
    lead.sendGoalToEveryAgent(GOAL)
    await settle()

    await finishTurn('Planner', 'The CLI is out of credit.')
    write('Critic', 'I start.')
    await lead.stopAgentTurn('Critic')
    await finishTurn('Critic')

    expect(told).toEqual([
      'Planner failed: ',
      'Critic stopped: I start.',
      'all: Planner= | Critic=I start.'
    ])
  })

  it('tells again after a later turn: the reply of that turn replaces the one before', async () => {
    const { lead, write, finishTurn, told } = running()
    lead.sendGoalToEveryAgent(GOAL)
    await settle()
    write('Planner', 'A plan in three steps.')
    await finishTurn('Planner')
    write('Critic', 'Who buys the tea?')
    await finishTurn('Critic')
    told.length = 0

    lead.sendUserMessage('Critic', 'Shops buy it.')
    await settle()
    write('Critic', 'Then I agree.')
    await finishTurn('Critic')

    expect(told).toEqual([
      'Critic done: Then I agree.',
      'all: Planner=A plan in three steps. | Critic=Then I agree.'
    ])
    expect(lead.readLastReplyOfEveryAgent().get('Critic')).toBe('Then I agree.')
  })

  it('follows no turn when the message could not go', async () => {
    const { lead, told } = running()

    expect(() => lead.sendUserMessage('Nobody', 'Hello')).toThrow()
    expect(lead.isAnyAgentInTurn()).toBe(false)
    await settle()
    expect(told).toEqual([])
  })

  it('tells nothing of the turns a closed session cut short', async () => {
    const { lead, told } = running()
    lead.sendGoalToEveryAgent(GOAL)
    await settle()

    lead.closeSession()
    await settle()

    expect(told).toEqual([])
    expect(lead.isAnyAgentInTurn()).toBe(false)
  })

  it('passes a message of the user on to the agent it is for', async () => {
    const { lead, live, sent } = running()

    lead.sendUserMessage('Critic', 'Hello')
    await settle()

    expect(sent).toEqual([['Critic', 'Hello']])
    expect(live.snapshot().agents.Critic.status).toBe('working')
    expect(live.snapshot().agents.Planner.status).toBe('waiting')
  })

  it('says why a message cannot go', () => {
    const { lead } = running()
    lead.sendUserMessage('Critic', 'One')

    expect(() => lead.sendUserMessage('Critic', 'Two')).toThrow(
      'Critic is still working on its turn.'
    )
    expect(() => lead.sendUserMessage('Nobody', 'Hi')).toThrow(
      'No agent of the session is called Nobody.'
    )
    expect(() => lead.sendUserMessage('Planner', ' ')).toThrow('The message is empty.')
  })

  it('stops the turn of an agent', async () => {
    const { lead, road } = running()
    lead.sendUserMessage('Critic', 'Hello')
    await settle()

    await lead.stopAgentTurn('Critic')

    expect(road.stopTurn).toHaveBeenCalledTimes(1)
  })

  it('ends the session: the CLIs stop, and no message goes any more', async () => {
    const { lead, road } = running()
    lead.sendUserMessage('Critic', 'Hello')
    await settle()

    lead.closeSession()
    await settle()

    expect(road.closeCli).toHaveBeenCalledTimes(1)
    expect(() => lead.sendUserMessage('Planner', 'Hi')).toThrow('The session is closed.')
  })
})
