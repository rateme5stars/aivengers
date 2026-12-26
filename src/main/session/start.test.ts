import { describe, expect, it } from 'vitest'
import type { StartRequest } from '../../shared/api'
import type { Located } from '../agents/agents'
import { startSession, type StartPlace } from './start'

const REQUEST: StartRequest = {
  project: { name: 'my-site', path: '/work/my-site' },
  mode: 'greenfield',
  goal: '  A shop  ',
  agents: [
    { brand: 'claude', name: ' Planner ', model: 'opus', effort: 'high', mode: '' },
    { brand: 'claude', name: 'Critic', model: 'haiku', effort: '', mode: '' },
    { brand: 'agy', name: 'Antigravity 1', model: 'gemini', effort: '', mode: 'plan' }
  ],
  secretary: { brand: 'claude', model: 'haiku', effort: '', mode: '' }
}

const FOUND: Located = { file: '/bin/x', env: {} }

/** A computer where the project is open and there, and the CLIs given are installed. */
function place(installed: string[], over: Partial<StartPlace> = {}): StartPlace {
  return {
    isOpened: async () => true,
    isFolder: async () => true,
    contents: async () => [],
    locate: async () => new Map(installed.map((name) => [name, FOUND])),
    now: () => new Date('2026-12-19T12:00:00Z'),
    newId: () => 'session-1',
    ...over
  }
}

describe('startSession', () => {
  it('starts with the goal and the agents, several on one CLI, each with its product name', async () => {
    expect(await startSession(REQUEST, place(['claude', 'agy']))).toEqual({
      session: {
        id: 'session-1',
        project: REQUEST.project,
        mode: 'greenfield',
        goal: 'A shop',
        agents: [
          { ...REQUEST.agents[0], name: 'Planner', title: 'Claude Code' },
          { ...REQUEST.agents[1], title: 'Claude Code' },
          { ...REQUEST.agents[2], title: 'Antigravity' }
        ],
        secretary: { ...REQUEST.secretary, name: 'Secretary', title: 'Claude Code' },
        startedAt: '2026-12-19T12:00:00.000Z'
      }
    })
  })

  it('starts a free session with one agent, without a goal, a secretary or limits', async () => {
    const free: StartRequest = {
      project: REQUEST.project,
      mode: 'free',
      goal: ' ',
      agents: [REQUEST.agents[1]],
      // What a form of another mode would send counts for nothing.
      secretary: REQUEST.secretary,
      limits: { maxQuestions: 5 }
    }

    expect(await startSession(free, place(['claude'], { contents: async () => ['src'] }))).toEqual({
      session: {
        id: 'session-1',
        project: REQUEST.project,
        mode: 'free',
        goal: '',
        agents: [{ ...REQUEST.agents[1], title: 'Claude Code' }],
        startedAt: '2026-12-19T12:00:00.000Z'
      }
    })
    expect(await startSession({ ...free, agents: [] }, place(['claude']))).toEqual({
      problems: ['Add an agent or more.']
    })
  })

  it('names each CLI that is gone since the form looked, once', async () => {
    expect(await startSession(REQUEST, place(['agy']))).toEqual({
      problems: ['Claude Code: the “claude” command is not installed.']
    })
  })

  it('says when a file given with the goal is gone since the form took it', async () => {
    const result = await startSession(
      { ...REQUEST, files: ['/nowhere/aivengers-test/mockup.png'] },
      place(['claude', 'agy'])
    )

    expect(result).toEqual({
      problems: ['“mockup.png” is not there any more: /nowhere/aivengers-test/mockup.png']
    })
  })

  it('keeps what only an agent is told and given, and names the agent whose file is gone', async () => {
    const [planner, critic, third] = REQUEST.agents
    const ok = await startSession(
      {
        ...REQUEST,
        agents: [
          { ...planner, context: '  Look at the prices.  ', files: [] },
          { ...critic, context: '  ' },
          third
        ]
      },
      place(['claude', 'agy'])
    )
    if (!('session' in ok)) throw new Error('It should start.')
    expect(ok.session.agents[0]).toEqual({
      ...planner,
      name: 'Planner',
      context: 'Look at the prices.',
      title: 'Claude Code'
    })
    expect(ok.session.agents[0]).not.toHaveProperty('files')
    expect(ok.session.agents[1]).not.toHaveProperty('context')

    const gone = await startSession(
      {
        ...REQUEST,
        agents: [planner, { ...critic, files: ['/nowhere/aivengers-test/costs.xlsx'] }, third]
      },
      place(['claude', 'agy'])
    )
    expect(gone).toEqual({
      problems: ['Critic: “costs.xlsx” is not there any more: /nowhere/aivengers-test/costs.xlsx']
    })
  })

  it('says when the folder of the project is gone', async () => {
    const result = await startSession(
      REQUEST,
      place(['claude', 'agy'], { isFolder: async () => false })
    )

    expect(result).toEqual({ problems: ['The folder of the project is not there: /work/my-site'] })
  })

  it('refuses a project the user did not open in the app', async () => {
    const result = await startSession(
      REQUEST,
      place(['claude', 'agy'], { isOpened: async () => false })
    )

    expect(result).toEqual({
      problems: ['The project is not in the list of the app: /work/my-site']
    })
  })

  it('gives every reason at once', async () => {
    const result = await startSession(
      {
        ...REQUEST,
        goal: ' ',
        agents: [
          { brand: 'nobody', name: 'One', model: '', effort: '', mode: '' },
          { brand: 'claude', name: 'one ', model: '', effort: '', mode: '' },
          { brand: 'claude', name: 'ONE', model: '', effort: '', mode: '' },
          { brand: 'claude', name: '  ', model: '', effort: '', mode: '' }
        ]
      },
      place(['claude'])
    )

    expect(result).toEqual({
      problems: [
        'Write what you want before you start.',
        'An agent has no name.',
        'More than one agent has the name “one”.',
        'The app does not know the CLI "nobody".'
      ]
    })
  })

  it('takes the limits on the questions, each a whole number from 1', async () => {
    const started = await startSession(
      { ...REQUEST, limits: { maxQuestions: 5, maxRounds: 1 } },
      place(['claude', 'agy'])
    )
    expect('session' in started && started.session.limits).toEqual({
      maxQuestions: 5,
      maxRounds: 1
    })

    // No limit set: the session has none.
    const free = await startSession(REQUEST, place(['claude', 'agy']))
    expect('session' in free && 'limits' in free.session).toBe(false)

    expect(
      await startSession(
        { ...REQUEST, limits: { maxQuestions: 0, maxRounds: 1.5 } },
        place(['claude', 'agy'])
      )
    ).toEqual({
      problems: [
        'The most questions of an agent in a round is a whole number from 1.',
        'The number of rounds of questions is a whole number from 1.'
      ]
    })
  })

  it('starts no session without a secretary', async () => {
    const without: Partial<StartRequest> = { ...REQUEST }
    delete without.secretary

    expect(await startSession(without as StartRequest, place(['claude', 'agy']))).toEqual({
      problems: ['Choose the CLI of the secretary.']
    })
  })

  it('takes the secretary the user chose, under its own name and outside the agents', async () => {
    const secretary = { brand: 'grok', model: 'fast', effort: '', mode: '' }
    const started = await startSession({ ...REQUEST, secretary }, place(['claude', 'agy', 'grok']))

    expect('session' in started && started.session.secretary).toEqual({
      ...secretary,
      name: 'Secretary',
      title: 'Grok'
    })
    expect('session' in started && started.session.agents).toHaveLength(3)

    // Its CLI must be there too, and no agent takes its name.
    expect(await startSession({ ...REQUEST, secretary }, place(['claude', 'agy']))).toEqual({
      problems: ['Grok: the “grok” command is not installed.']
    })
    const named = [{ ...REQUEST.agents[0], name: 'secretary' }, ...REQUEST.agents.slice(1)]
    expect(
      await startSession({ ...REQUEST, agents: named, secretary }, place(['claude', 'agy', 'grok']))
    ).toEqual({
      problems: ['No agent can be called “Secretary”: it is the name of the secretary.']
    })
  })

  it('needs two agents or more', async () => {
    const one = { ...REQUEST, agents: [REQUEST.agents[0]] }
    expect(await startSession(one, place(['claude']))).toEqual({
      problems: ['Add 2 agents or more.']
    })
    expect(await startSession({ ...REQUEST, agents: [] }, place(['claude']))).toEqual({
      problems: ['Add 2 agents or more.']
    })
  })

  it('starts a greenfield session only in an empty folder', async () => {
    const full = place(['claude', 'agy'], { contents: async () => ['.git', 'index.html'] })

    expect(await startSession(REQUEST, full)).toEqual({
      problems: ['The folder of the project is not empty: /work/my-site']
    })
  })
})
