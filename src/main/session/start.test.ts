import { describe, expect, it } from 'vitest'
import type { StartRequest } from '../../shared/api'
import type { Located } from '../agents/agents'
import { checkNewAgent, startSession, type StartPlace } from './start'

const REQUEST: StartRequest = {
  project: { name: 'my-site', path: '/work/my-site' },
  agents: [
    { brand: 'claude', name: ' Planner ', model: 'opus', effort: 'high', mode: '' },
    { brand: 'claude', name: 'Critic', model: 'haiku', effort: '', mode: '' },
    { brand: 'agy', name: 'Antigravity 1', model: 'gemini', effort: '', mode: 'plan' }
  ]
}

const FOUND: Located = { file: '/bin/x', env: {} }

/** A computer where the project is open and there, and the CLIs given are installed. */
function place(installed: string[], over: Partial<StartPlace> = {}): StartPlace {
  return {
    isOpened: async () => true,
    isFolder: async () => true,
    locate: async () => new Map(installed.map((name) => [name, FOUND])),
    now: () => new Date('2026-12-19T12:00:00Z'),
    newId: () => 'session-1',
    ...over
  }
}

describe('startSession', () => {
  it('starts with the agents, several on one CLI, each with its product name', async () => {
    expect(await startSession(REQUEST, place(['claude', 'agy']))).toEqual({
      session: {
        id: 'session-1',
        project: REQUEST.project,
        mode: 'free',
        agents: [
          { ...REQUEST.agents[0], name: 'Planner', title: 'Claude Code' },
          { ...REQUEST.agents[1], title: 'Claude Code' },
          { ...REQUEST.agents[2], title: 'Antigravity' }
        ],
        startedAt: '2026-12-19T12:00:00.000Z'
      }
    })
  })

  it('keeps that the user chose no fence, and nothing of it otherwise', async () => {
    const started = await startSession({ ...REQUEST, unfenced: true }, place(['claude', 'agy']))
    expect('session' in started && started.session.unfenced).toBe(true)
    const fenced = await startSession({ ...REQUEST, unfenced: false }, place(['claude', 'agy']))
    expect('session' in fenced && 'unfenced' in fenced.session).toBe(false)
  })

  it('names each CLI that is gone since the form looked, once', async () => {
    expect(await startSession(REQUEST, place(['agy']))).toEqual({
      problems: ['Claude Code: the “claude” command is not installed.']
    })
  })

  it('keeps what every agent is told and given, and says which of these files is gone', async () => {
    const ok = await startSession(
      { ...REQUEST, context: '  We sell tea.  ', files: [] },
      place(['claude', 'agy'])
    )
    if (!('session' in ok)) throw new Error('It should start.')
    expect(ok.session.context).toBe('We sell tea.')
    expect(ok.session).not.toHaveProperty('files')

    const bare = await startSession({ ...REQUEST, context: '  ' }, place(['claude', 'agy']))
    if (!('session' in bare)) throw new Error('It should start.')
    expect(bare.session).not.toHaveProperty('context')

    const gone = await startSession(
      { ...REQUEST, files: ['/nowhere/aivengers-test/mockup.png'] },
      place(['claude', 'agy'])
    )
    expect(gone).toEqual({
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
        'An agent has no name.',
        'More than one agent has the name “one”.',
        'The app does not know the CLI "nobody".'
      ]
    })
  })

  it('starts with one agent alone, and not with none', async () => {
    const alone = await startSession({ ...REQUEST, agents: [REQUEST.agents[1]] }, place(['claude']))
    expect(alone).toMatchObject({ session: { agents: [{ name: 'Critic' }] } })

    expect(await startSession({ ...REQUEST, agents: [] }, place(['claude']))).toEqual({
      problems: ['Add an agent or more.']
    })
  })
})

describe('checkNewAgent', () => {
  const NEW = { brand: 'agy', name: ' Helper ', model: 'fast', effort: '', mode: 'auto' }
  const locate = async (): Promise<Map<string, Located | undefined>> => new Map([['agy', FOUND]])

  it('gives the agent as the session lists it, with the product name of its CLI', async () => {
    expect(await checkNewAgent({ ...NEW, context: ' You test. ' }, ['Planner'], locate)).toEqual({
      agent: { ...NEW, name: 'Helper', context: 'You test.', title: 'Antigravity' }
    })
  })

  it('refuses a name that was used in the session, whatever its case', async () => {
    expect(await checkNewAgent(NEW, ['Planner', 'helper'], locate)).toEqual({
      problems: ['The name “Helper” was used in this session: give the agent another.']
    })
  })

  it('gives every reason at once: no name, a CLI that is not installed', async () => {
    expect(await checkNewAgent({ ...NEW, name: ' ', brand: 'claude' }, [], locate)).toEqual({
      problems: ['The agent has no name.', 'Claude Code: the “claude” command is not installed.']
    })
    expect(await checkNewAgent({ ...NEW, brand: 'nope' }, [], locate)).toEqual({
      problems: ['The app does not know the CLI "nope".']
    })
  })
})
