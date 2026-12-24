import { describe, expect, it, vi } from 'vitest'
import type { Session } from '../../shared/api'
import type { AgentRoad } from '../session/agent'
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

/** A session whose CLIs the test plays: it notes what each agent is sent. */
function running(): {
  lead: Orchestrator
  live: LiveSession
  sent: [agent: string, text: string][]
  road: Record<'stopTurn' | 'closeCli', ReturnType<typeof vi.fn>>
} {
  const sent: [string, string][] = []
  const road = { stopTurn: vi.fn(async () => {}), closeCli: vi.fn() }
  const open: Opener = async (agent) => {
    const opened: AgentRoad = {
      // The turn goes on until the test is over.
      sendMessage: (text) => {
        sent.push([agent.name, text])
        return new Promise(() => {})
      },
      changeSetting: async () => {},
      ...road
    }
    return opened
  }
  const live = new LiveSession(SESSION, () => {}, open)
  return { lead: new Orchestrator(live), live, sent, road }
}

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
