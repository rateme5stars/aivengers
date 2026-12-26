import { describe, expect, it, vi } from 'vitest'
import type { Session } from '../../shared/api'
import type { AgentRoad, Listener } from '../session/agent'
import { LiveSession, type Opener } from '../session/live'
import type { AgentMessage, QnaMode, SessionBrief } from '../modes/mode'
import { Orchestrator } from './orchestrator'

const SESSION: Session = {
  id: 'session-1',
  project: { name: 'my-site', path: '/work/my-site' },
  goal: 'A shop that sells tea.',
  agents: [
    { brand: 'claude', name: 'Planner', title: 'Claude Code', model: '', effort: '', mode: '' },
    { brand: 'agy', name: 'Critic', title: 'Antigravity', model: '', effort: '', mode: '' }
  ],
  secretary: {
    brand: 'grok',
    name: 'Secretary',
    title: 'Grok',
    model: '',
    effort: '',
    mode: ''
  },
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
  next: {
    afterAgentTurn: AgentMessage[]
    afterEveryAgentTurn: AgentMessage[]
    afterMergeRequest: AgentMessage[]
    /** How often the mode was told to drop the changes that wait. */
    dropped: number
  }
  /** How often the orchestrator passed on that the mode changed, and how the mode says so. */
  changed: { count: number; tell: () => void }
  /** What the mode was asked, in order: "Planner done: <reply>", "all: Planner=<reply> | Critic=<reply>". */
  told: string[]
} {
  const sent: [string, string][] = []
  const turns = new Map<
    string,
    { resolve: (answer: string) => void; reject: (error: Error) => void }
  >()
  const told: string[] = []
  const next = {
    afterAgentTurn: [] as AgentMessage[],
    afterEveryAgentTurn: [] as AgentMessage[],
    afterMergeRequest: [] as AgentMessage[],
    dropped: 0
  }
  const changed = { count: 0, tell: (): void => {} }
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
  // A mode the test plays: at the start every agent gets the bare goal; it notes
  // what it is asked, and answers with the messages the test put in `next`.
  const mode: QnaMode = {
    fence: { projectAccess: 'read-only' },
    toolsFor: () => [],
    messagesAtStart: (brief) =>
      brief.agents.map((agent) => ({ agent: agent.name, text: brief.goal })),
    messagesAfterAgentTurn: (agent, end, reply) => {
      told.push(`${agent} ${end.outcome}: ${reply}`)
      return next.afterAgentTurn.splice(0)
    },
    messagesAfterEveryAgentTurn: (lastReplies) => {
      told.push(`all: ${[...lastReplies].map(([agent, reply]) => `${agent}=${reply}`).join(' | ')}`)
      return next.afterEveryAgentTurn.splice(0)
    },
    listenToChanges: (listener) => (changed.tell = listener),
    qnaState: () => ({ round: 1, signals: {}, readBy: [], merging: false }),
    messagesAfterMergeRequest: () => next.afterMergeRequest.splice(0),
    messagesAfterChangeRequest: (changes) => [
      { agent: 'Critic', text: `check ${changes.map((one) => one.answer).join(', ')}` }
    ],
    messagesAfterSaveRequest: () =>
      SESSION.agents.map((agent) => ({ agent: agent.name, text: 'changed' })),
    dropAnswerChanges: () => {
      next.dropped += 1
    },
    messagesAfterDecideRequest: (questions) => [
      { agent: 'Secretary', text: `decide: ${questions.join(', ')}` }
    ],
    keepDraftAnswers: () => {},
    // To every agent: what the user answered, on one line.
    messagesAfterUserAnswers: (answers) =>
      SESSION.agents.map((agent) => ({ agent: agent.name, text: `answers: ${answers.join(', ')}` }))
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

const GOAL: SessionBrief = {
  goal: 'A shop that sells tea.',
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

    lead.sendStartMessages(GOAL)
    await settle()

    expect(sent).toEqual([
      ['Planner', 'A shop that sells tea.'],
      ['Critic', 'A shop that sells tea.']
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
      lastReply: ''
    })
    expect(live.readAgentWork('Planner')).toEqual({
      working: false,
      lastMessage: '',
      lastReply: ''
    })
    await finishTurn('Critic')
    expect(lead.listAgentsInTurn()).toEqual([])
  })

  it('refuses what is of the rounds of questions in a mode that has none', () => {
    const { live } = running()
    const lead = new Orchestrator(live, {
      fence: { projectAccess: 'read-write' },
      toolsFor: () => [],
      messagesAtStart: () => [],
      messagesAfterAgentTurn: () => [],
      messagesAfterEveryAgentTurn: () => [],
      listenToChanges: () => {}
    })

    expect(() => lead.sendMergeRequest()).toThrow('This session has no rounds of questions.')
    expect(() => lead.sendUserAnswers(['Yes'])).toThrow('This session has no rounds of questions.')
  })

  it('sends what the mode answers when an agent ends its turn', async () => {
    const { lead, write, finishTurn, sent, told, next } = running()
    lead.sendStartMessages(GOAL)
    await settle()
    sent.length = 0

    write('Planner', 'A plan in three steps.')
    next.afterAgentTurn.push({ agent: 'Planner', text: 'Say more about step two.' })
    await finishTurn('Planner')

    expect(sent).toEqual([['Planner', 'Say more about step two.']])
    // Planner is in a turn again and Critic still works: not every agent has ended.
    expect(told).toEqual(['Planner done: A plan in three steps.'])
    expect(lead.isAnyAgentInTurn()).toBe(true)
  })

  it('sends what the mode answers when every agent has ended', async () => {
    const { lead, write, finishTurn, sent, next } = running()
    lead.sendStartMessages(GOAL)
    await settle()
    sent.length = 0
    next.afterEveryAgentTurn.push(
      { agent: 'Planner', text: 'Critic wrote: Who buys the tea?' },
      { agent: 'Critic', text: 'Planner wrote: A plan in three steps.' }
    )

    write('Planner', 'A plan in three steps.')
    await finishTurn('Planner')
    expect(sent).toEqual([])
    write('Critic', 'Who buys the tea?')
    await finishTurn('Critic')

    expect(sent).toEqual([
      ['Planner', 'Critic wrote: Who buys the tea?'],
      ['Critic', 'Planner wrote: A plan in three steps.']
    ])
    expect(lead.isAnyAgentInTurn()).toBe(true)
  })

  it('tells when each agent ends its turn, with all the agent wrote in it', async () => {
    const { lead, write, finishTurn, told } = running()
    lead.sendStartMessages(GOAL)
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
    lead.sendStartMessages(GOAL)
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

  it('does not count the secretary among the agents that discuss', async () => {
    const { lead, live, write, finishTurn, sent, told, next } = running()
    lead.sendStartMessages(GOAL)
    await settle()
    // The secretary is not in sight before it starts.
    expect(Object.keys(live.snapshot().agents)).toEqual(['Planner', 'Critic'])
    next.afterEveryAgentTurn.push({ agent: 'Secretary', text: 'Merge these questions.' })

    await finishTurn('Planner')
    await finishTurn('Critic')
    expect(sent.at(-1)).toEqual(['Secretary', 'Merge these questions.'])
    expect(live.snapshot().agents.Secretary.status).toBe('working')
    told.length = 0

    write('Secretary', 'Done.')
    await finishTurn('Secretary')

    // The mode hears its turn end, but not that every agent ended again.
    expect(told).toEqual(['Secretary done: Done.'])
    expect(lead.readLastReplyOfEveryAgent().has('Secretary')).toBe(false)
  })

  it('counts a turn that failed or was stopped as ended, and says which', async () => {
    const { lead, write, finishTurn, told } = running()
    lead.sendStartMessages(GOAL)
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
    lead.sendStartMessages(GOAL)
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
    lead.sendStartMessages(GOAL)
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

  it('sends what the mode answers when the user answered the questions', async () => {
    const { lead, sent } = running()

    lead.sendUserAnswers(['Tea lovers.', 'No.'])
    await settle()

    expect(sent).toEqual([
      ['Planner', 'answers: Tea lovers., No.'],
      ['Critic', 'answers: Tea lovers., No.']
    ])
  })

  it('takes no answers while an agent is in a turn', async () => {
    const { lead, sent } = running()
    lead.sendUserMessage('Critic', 'Hello')
    await settle()

    expect(() => lead.sendUserAnswers(['Tea lovers.'])).toThrow(
      'Wait until every agent has ended its turn, then send the answers.'
    )
    expect(sent).toEqual([['Critic', 'Hello']])
  })

  it('sends what the mode answers when the user has the questions gathered, also while agents work', async () => {
    const { lead, sent, next } = running()
    lead.sendStartMessages(GOAL)
    await settle()
    next.afterMergeRequest.push({ agent: 'Secretary', text: 'Merge these.' })

    lead.sendMergeRequest()
    await settle()

    expect(sent.at(-1)).toEqual(['Secretary', 'Merge these.'])
  })

  it('tells the mode of a message of its own that could not go, as a turn that failed', async () => {
    const { lead, sent, next, told, finishTurn } = running()
    lead.sendStartMessages(GOAL)
    await settle()
    // Planner still works: a message of the mode to it cannot go; the one to Critic does.
    await finishTurn('Critic')
    told.length = 0
    next.afterMergeRequest.push(
      { agent: 'Planner', text: 'To Planner.' },
      { agent: 'Critic', text: 'To Critic.' }
    )

    lead.sendMergeRequest()
    await settle()

    expect(told).toEqual(['Planner failed: '])
    expect(sent).not.toContainEqual(['Planner', 'To Planner.'])
    expect(sent.at(-1)).toEqual(['Critic', 'To Critic.'])
  })

  it('sends what the mode answers when the user leaves questions to the secretary', async () => {
    const { lead, sent } = running()

    lead.sendDecideRequest([0, 2], ['', '', ''])
    await settle()

    expect(sent.at(-1)).toEqual(['Secretary', 'decide: 0, 2'])
  })

  /** A session where Planner is in a turn whose message expects an answer. */
  async function expecting(): Promise<ReturnType<typeof running> & { answered: { now: boolean } }> {
    const session = running()
    const answered = { now: false }
    session.next.afterMergeRequest.push({
      agent: 'Planner',
      text: 'Hand it in.',
      expects: { hasAgentAnswered: () => answered.now, reminder: 'You handed in nothing.' }
    })
    session.lead.sendMergeRequest()
    await settle()
    return { ...session, answered }
  }

  it('reminds an agent once when its turn ends well without what its message expected', async () => {
    const { lead, sent, told, finishTurn } = await expecting()

    await finishTurn('Planner')

    // The agent gets a turn more, and the mode is not told of the one that ended.
    expect(sent.at(-1)).toEqual(['Planner', 'You handed in nothing.'])
    expect(told).toEqual([])
    expect(lead.isAnyAgentInTurn()).toBe(true)

    // Still nothing after the reminder: the mode is told, and nobody is reminded again.
    await finishTurn('Planner')
    expect(sent.filter(([, text]) => text === 'You handed in nothing.')).toHaveLength(1)
    expect(told[0]).toBe('Planner done: ')
    expect(lead.isAnyAgentInTurn()).toBe(false)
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

  it('does not remind an agent after a message of the user, which expects nothing', async () => {
    const { lead, sent, told, finishTurn, answered } = await expecting()
    answered.now = true
    await finishTurn('Planner')
    answered.now = false
    told.length = 0

    lead.sendUserMessage('Planner', 'Hello')
    await settle()
    await finishTurn('Planner')

    expect(sent.at(-1)).toEqual(['Planner', 'Hello'])
    expect(told[0]).toBe('Planner done: ')
  })

  it('sends what the mode says for changes to the whiteboard, but not while an agent is in a turn', async () => {
    const { lead, sent, finishTurn, next } = running()
    lead.sendStartMessages(GOAL)
    await settle()

    const wait = 'Wait until every agent has ended its turn, then change the answers.'
    expect(() => lead.sendChangeRequest([{ round: 0, question: 1, answer: 'Yes.' }])).toThrow(wait)
    expect(() => lead.sendSaveRequest()).toThrow(wait)

    await finishTurn('Planner')
    await finishTurn('Critic')
    lead.sendChangeRequest([{ round: 0, question: 1, answer: 'Yes.' }])
    await settle()
    expect(sent.at(-1)).toEqual(['Critic', 'check Yes.'])

    await finishTurn('Critic')
    lead.sendSaveRequest()
    await settle()
    expect(sent.slice(-2)).toEqual([
      ['Planner', 'changed'],
      ['Critic', 'changed']
    ])

    lead.dropAnswerChanges()
    expect(next.dropped).toBe(1)
  })

  it('passes on that the mode changed, until the session is closed', () => {
    const { lead, changed } = running()

    changed.tell()
    expect(changed.count).toBe(1)

    lead.closeSession()
    changed.tell()
    expect(changed.count).toBe(1)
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
