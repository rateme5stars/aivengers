import { describe, expect, it } from 'vitest'
import type { StartRequest } from '../../shared/api'
import type { Located } from '../agents/agents'
import { startSession, type StartPlace } from './start'

const REQUEST: StartRequest = {
  project: { name: 'my-site', path: '/work/my-site' },
  goal: '  A shop  ',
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
  it('starts with the goal and the agents, several on one CLI, each with its product name', async () => {
    expect(await startSession(REQUEST, place(['claude', 'agy']))).toEqual({
      session: {
        id: 'session-1',
        project: REQUEST.project,
        goal: 'A shop',
        agents: [
          { ...REQUEST.agents[0], name: 'Planner', title: 'Claude Code' },
          { ...REQUEST.agents[1], title: 'Claude Code' },
          { ...REQUEST.agents[2], title: 'Antigravity' }
        ],
        startedAt: '2026-12-19T12:00:00.000Z'
      }
    })
  })

  it('names each CLI that is gone since the form looked, once', async () => {
    expect(await startSession(REQUEST, place(['agy']))).toEqual({
      problems: ['Claude Code: the “claude” command is not installed.']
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

  it('needs two agents or more', async () => {
    const one = { ...REQUEST, agents: [REQUEST.agents[0]] }
    expect(await startSession(one, place(['claude']))).toEqual({
      problems: ['Add 2 agents or more.']
    })
    expect(await startSession({ ...REQUEST, agents: [] }, place([]))).toEqual({
      problems: ['Add 2 agents or more.']
    })
  })
})
