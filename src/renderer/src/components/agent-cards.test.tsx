import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AgentCatalog, AgentRef, Api } from '@shared/api'
import { AgentCards } from './agent-cards'

const AGENTS: AgentRef[] = [
  { name: 'claude', title: 'Claude Code', binary: 'claude', available: true },
  { name: 'agy', title: 'Antigravity', binary: 'agy', available: false }
]

const CATALOG: AgentCatalog = {
  name: 'claude',
  models: [{ id: 'opus', label: 'Opus 5.5', efforts: ['low', 'high'] }],
  modes: [{ id: 'plan', label: 'plan' }],
  usage: { plan: 'max', windows: [{ label: 'session', usedPercent: 13 }] },
  problems: {}
}

function answer(api: Partial<Api>): Api {
  const full = {
    agents: vi.fn(async () => AGENTS),
    catalog: vi.fn(async () => CATALOG),
    ...api
  } as unknown as Api
  window.api = full
  return full
}

const card = (name: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-agent="${name}"]`)!

describe('AgentCards', () => {
  it('says it is looking while the agents are looked for', () => {
    answer({ agents: () => new Promise(() => {}) })
    render(<AgentCards />)

    expect(screen.getByRole('status')).toHaveTextContent('Looking for the agents…')
  })

  it('reads the options of an installed agent, and says so meanwhile', async () => {
    answer({ catalog: () => new Promise(() => {}) })
    render(<AgentCards />)

    expect(await screen.findByText('Reading its models…')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Reading the options of the agents: 0 of 1'
    )
  })

  it('shows what the CLI of an installed agent offers', async () => {
    answer({})
    render(<AgentCards />)

    expect(await screen.findByText('Runs as “claude” in the discussion.')).toBeInTheDocument()
    const claude = within(card('claude'))
    expect(claude.getByRole('combobox', { name: 'Model' })).toHaveTextContent('Opus 5.5')
    expect(claude.getByRole('combobox', { name: 'Permission mode' })).toBeInTheDocument()
    expect(claude.getByText('Session')).toBeInTheDocument()
    expect(claude.getByText('87% left')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows an agent whose CLI is not installed as not available, and does not ask it', async () => {
    const api = answer({})
    render(<AgentCards />)

    expect(
      await screen.findByText('Not available: the “agy” command is not installed.')
    ).toBeInTheDocument()
    expect(api.catalog).not.toHaveBeenCalledWith('agy')
  })

  it("shows the CLI's words for a part it could not give", async () => {
    answer({
      catalog: async () => ({
        ...CATALOG,
        modes: [],
        usage: { windows: [] },
        problems: { modes: 'No help.', usage: 'Not signed in.' }
      })
    })
    render(<AgentCards />)

    expect(await screen.findByRole('alert')).toHaveTextContent('No help.')
    expect(screen.getByText('Plan limits: not shown. Not signed in.')).toBeInTheDocument()
  })

  it('says so when the options of an agent could not be read at all', async () => {
    answer({
      catalog: async () => {
        throw new Error('The "claude" command is not installed.')
      }
    })
    render(<AgentCards />)

    expect(await screen.findByText('Its options could not be read.')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('The "claude" command is not installed.')
  })

  it('says so when the agents could not be looked for', async () => {
    answer({
      agents: async () => {
        throw new Error('broken')
      }
    })
    render(<AgentCards />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The app could not look for the agents.'
    )
  })
})
