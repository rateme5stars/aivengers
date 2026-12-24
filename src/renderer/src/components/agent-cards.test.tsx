import { useState } from 'react'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentCatalog, AgentRef, Api } from '@shared/api'
import type { FormAgent, FormSecretary } from '@/lib/agent-choice'
import { AgentCards } from './agent-cards'

const CLIS: AgentRef[] = [
  { name: 'claude', title: 'Claude Code', binary: 'claude', available: true },
  { name: 'agy', title: 'Antigravity', binary: 'agy', available: false }
]

const CATALOG: AgentCatalog = {
  name: 'claude',
  models: [
    { id: 'opus', label: 'Opus 5.5', efforts: ['low', 'high'], isDefault: true },
    { id: 'haiku', label: 'Haiku 5.5', efforts: [] }
  ],
  modes: [{ id: 'plan', label: 'plan' }],
  usage: { plan: 'max', windows: [{ label: 'session', usedPercent: 13 }] },
  problems: {}
}

function answer(api: Partial<Api>): Api {
  const full = {
    listAgents: vi.fn(async () => CLIS),
    readCatalog: vi.fn(async () => CATALOG),
    ...api
  } as unknown as Api
  window.api = full as Window['api']
  return full
}

/** Sees the agents the form holds, at each render. */
const seen = vi.fn<(agents: FormAgent[]) => void>()
/** The agents as the cards last set them. */
const agents = (): FormAgent[] => seen.mock.lastCall![0]

/** The cards with the state of a form around them. */
function Cards({ addsAgentsByItself }: { addsAgentsByItself?: boolean }): React.JSX.Element {
  const [own, setOwn] = useState<FormAgent[]>([])
  const [secretary, setSecretary] = useState<FormSecretary | null>(null)
  seen(own)
  seenSecretary(secretary)
  return (
    <AgentCards
      agents={own}
      setAgents={setOwn}
      secretary={secretary}
      setSecretary={setSecretary}
      addsAgentsByItself={addsAgentsByItself}
    />
  )
}

/** Sees the secretary the form holds, at each render. */
const seenSecretary = vi.fn<(secretary: FormSecretary | null) => void>()

const card = (name: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-agent="${name}"]`)!

afterEach(() => vi.unstubAllGlobals())

describe('AgentCards', () => {
  it('says it is looking while the CLIs are looked for', () => {
    answer({ listAgents: () => new Promise(() => {}) })
    render(<Cards />)

    expect(screen.getByRole('status')).toHaveTextContent('Looking for the agents…')
  })

  it('reads the options of an installed CLI, and says so meanwhile', async () => {
    answer({ readCatalog: () => new Promise(() => {}) })
    render(<Cards />)

    expect(await screen.findByText('Reading its models…')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Reading the options of the agents: 0 of 1'
    )
    expect(screen.queryByRole('button', { name: /^Add a/ })).not.toBeInTheDocument()
  })

  it('adds one ready agent for each installed CLI when told to, and only once', async () => {
    const user = userEvent.setup()
    answer({})
    render(<Cards addsAgentsByItself />)

    const remove = await screen.findByRole('button', { name: 'Remove Claude Code 1' })
    expect(agents()).toMatchObject([
      {
        brand: 'claude',
        name: 'Claude Code 1',
        choice: { model: 'opus', effort: 'low', mode: 'plan' }
      }
    ])

    // The first CLI read is the secretary too, every field chosen.
    expect(seenSecretary.mock.lastCall![0]).toMatchObject({
      brand: 'claude',
      choice: { model: 'opus', effort: 'low', mode: 'plan' }
    })

    // One the user removes does not come back.
    await user.click(remove)
    expect(agents()).toEqual([])
  })

  it('offers a secretary, none until the user chooses its CLI', async () => {
    const user = userEvent.setup()
    answer({})
    render(<Cards />)

    const section = await screen.findByRole('region', { name: 'Secretary' })
    expect(seenSecretary.mock.lastCall![0]).toBeNull()
    // No field of a secretary before one is chosen.
    expect(within(section).queryByRole('combobox', { name: 'Model' })).not.toBeInTheDocument()

    await user.click(within(section).getByRole('combobox', { name: 'CLI of the secretary' }))
    // Only a CLI that is installed, and whose options were read, can be one.
    expect(screen.queryByRole('option', { name: 'Antigravity' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('option', { name: 'Claude Code' }))

    // Only what the CLI says it uses is chosen: the rest waits for the user.
    expect(seenSecretary.mock.lastCall![0]).toMatchObject({
      brand: 'claude',
      choice: { model: 'opus', effort: '', mode: '' }
    })
    expect(within(section).getByRole('combobox', { name: 'Permission mode' })).toBeInTheDocument()
  })

  it('shows the plan of an installed CLI, with no agent until the user adds one', async () => {
    answer({})
    render(<Cards />)

    await screen.findByRole('button', { name: 'Add Agent for Claude Code' })
    const claude = within(card('claude'))
    expect(claude.getByText('Session')).toBeInTheDocument()
    expect(claude.getByText('87% left')).toBeInTheDocument()
    expect(claude.queryByRole('combobox')).not.toBeInTheDocument()
    expect(claude.getByRole('button', { name: 'Add Agent for Claude Code' })).toBeInTheDocument()
    // No count without agents, and no sentence under the name of a CLI that can be used.
    expect(claude.queryByText(/^\d+ agents?$/)).not.toBeInTheDocument()
    expect(card('claude').querySelector('[data-slot="card-description"]')).toBeNull()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('adds several agents on one CLI, each named and set up on its own', async () => {
    answer({})
    const user = userEvent.setup()
    render(<Cards />)
    const add = await screen.findByRole('button', { name: 'Add Agent for Claude Code' })

    await user.click(add)
    await user.click(add)

    // The card counts them, and keeps its place; the agents are in one list after the cards.
    expect(within(card('claude')).getByText('2 agents')).toBeInTheDocument()
    expect(within(card('claude')).queryByRole('textbox')).not.toBeInTheDocument()
    const list = within(screen.getByRole('list', { name: 'Agents of the session' }))
    const [first, second] = list.getAllByRole('listitem')
    expect(first).toHaveTextContent('Claude Code')
    expect(within(first).getByRole('textbox', { name: 'Name' })).toHaveValue('Claude Code 1')
    expect(within(second).getByRole('textbox', { name: 'Name' })).toHaveValue('Claude Code 2')

    // Each one has its own model, from the CLI's default.
    await user.click(within(second).getByRole('combobox', { name: 'Model' }))
    await user.click(await screen.findByRole('option', { name: 'Haiku 5.5' }))
    const name = within(first).getByRole('textbox', { name: 'Name' })
    await user.clear(name)
    await user.type(name, 'Planner')

    expect(agents()).toEqual([
      expect.objectContaining({
        brand: 'claude',
        name: 'Planner',
        choice: { model: 'opus', effort: '', mode: '' }
      }),
      expect.objectContaining({
        brand: 'claude',
        name: 'Claude Code 2',
        choice: { model: 'haiku', effort: '', mode: '' }
      })
    ])

    await user.click(screen.getByRole('button', { name: 'Remove Planner' }))
    expect(agents().map((agent) => agent.name)).toEqual(['Claude Code 2'])
    expect(within(card('claude')).getByText('1 agent')).toBeInTheDocument()
  })

  it('points down to the agent just added when it is out of sight, and takes the user to its name', async () => {
    /** Says the row is out of sight, as on a short screen. */
    let away = (): void => {}
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
          away = () => act(() => callback([{ isIntersecting: false }]))
        }
        observe = vi.fn()
        disconnect = vi.fn()
      }
    )
    answer({})
    const user = userEvent.setup()
    render(<Cards />)

    await user.click(await screen.findByRole('button', { name: 'Add Agent for Claude Code' }))
    away()
    await user.click(screen.getByRole('button', { name: 'Set up Claude Code 1 below' }))

    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    expect(screen.queryByRole('button', { name: /^Set up/ })).not.toBeInTheDocument()
  })

  it('says when a name is empty or taken', async () => {
    answer({})
    const user = userEvent.setup()
    render(<Cards />)
    const add = await screen.findByRole('button', { name: 'Add Agent for Claude Code' })
    await user.click(add)
    await user.click(add)
    const [first, second] = screen.getAllByRole('textbox', { name: 'Name' })

    await user.clear(second)
    await user.type(second, 'claude code 1')
    expect(second).toHaveAccessibleDescription('Another agent has this name.')
    expect(first).toHaveAttribute('aria-invalid', 'true')

    await user.clear(second)
    expect(second).toHaveAccessibleDescription('Give it a name.')
    expect(first).toHaveAttribute('aria-invalid', 'false')
  })

  it('shows a CLI that is not installed as not available, and does not ask it', async () => {
    const api = answer({})
    render(<Cards />)

    expect(
      await screen.findByText('Not available: the “agy” command is not installed.')
    ).toBeInTheDocument()
    expect(api.readCatalog).not.toHaveBeenCalledWith('agy')
    expect(within(card('agy')).queryByRole('button')).not.toBeInTheDocument()
  })

  it('says "Add Agent" on each card, and names the CLI to a screen reader', async () => {
    answer({
      listAgents: async () => [
        { name: 'agy', title: 'Antigravity', binary: 'agy', available: true },
        { name: 'codex', title: 'Codex', binary: 'codex', available: true }
      ]
    })
    render(<Cards />)

    const agy = await screen.findByRole('button', { name: 'Add Agent for Antigravity' })
    expect(agy).toHaveTextContent(/^Add Agent$/)
    expect(within(card('agy')).getByRole('button')).toBe(agy)
    expect(within(card('codex')).getByRole('button', { name: 'Add Agent for Codex' })).toBeVisible()
  })

  it("shows the CLI's words for a part it could not give", async () => {
    answer({
      readCatalog: async () => ({
        ...CATALOG,
        modes: [],
        usage: { windows: [] },
        problems: { modes: 'No help.', usage: 'Not signed in.' }
      })
    })
    render(<Cards />)

    expect(await screen.findByRole('alert')).toHaveTextContent('No help.')
    expect(screen.getByText('Plan limits: not shown. Not signed in.')).toBeInTheDocument()
  })

  it('says so when the options of a CLI could not be read at all, and adds no agent on it', async () => {
    answer({
      readCatalog: async () => {
        throw new Error("Error invoking remote method 'api:catalog': Error: It broke.")
      }
    })
    render(<Cards />)

    expect(await screen.findByText('Its options could not be read.')).toBeInTheDocument()
    // The words of the main process, without what Electron puts before them.
    expect(screen.getByRole('alert')).toHaveTextContent('It broke.')
    expect(screen.getByRole('alert')).not.toHaveTextContent('invoking')
    expect(within(card('claude')).queryByRole('button')).not.toBeInTheDocument()
  })

  it('says so when the CLIs could not be looked for', async () => {
    answer({
      listAgents: async () => {
        throw new Error('broken')
      }
    })
    render(<Cards />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The app could not look for the agents.'
    )
  })
})
