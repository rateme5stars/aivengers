import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Api } from '@shared/api'
import { ProjectScreen } from './project-screen'

const project = { name: 'my-site', path: '/work/my-site' }

beforeEach(() => {
  // The tree of the project's files reads an empty folder; the form finds one agent.
  window.api = {
    listFolder: vi.fn().mockResolvedValue([]),
    agents: vi
      .fn()
      .mockResolvedValue([
        { name: 'claude', title: 'Claude Code', binary: 'claude', available: true }
      ]),
    catalog: vi.fn(() => new Promise(() => {}))
  } as unknown as Api
})

describe('ProjectScreen', () => {
  it('shows the project and the card of a new session, without the form', () => {
    render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)

    expect(screen.getByRole('heading', { name: 'my-site' })).toBeInTheDocument()
    expect(screen.getByText('/work/my-site')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New session' })).toBeInTheDocument()
    expect(screen.getByText('The files of the project')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'What you want' })).not.toBeInTheDocument()
  })

  it('opens the form of a new session from its card', async () => {
    const user = userEvent.setup()
    render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'New session' }))

    expect(screen.getByText('Idea')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'What you want' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New session' })).not.toBeInTheDocument()
    expect(screen.queryByText('The files of the project')).not.toBeInTheDocument()
    expect(await screen.findByText('Claude Code')).toBeInTheDocument()
  })

  it('goes back to the project from the form, and keeps what was typed', async () => {
    const user = userEvent.setup()
    render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'New session' }))
    await user.type(screen.getByRole('textbox', { name: 'What you want' }), 'A shop')

    await user.click(screen.getByRole('button', { name: 'Back to the project' }))
    expect(screen.getByRole('button', { name: 'New session' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New session' }))
    expect(screen.getByRole('textbox', { name: 'What you want' })).toHaveValue('A shop')
  })

  it('goes back to the projects from the project', async () => {
    const onBack = vi.fn()
    render(<ProjectScreen project={project} onBack={onBack} onStart={vi.fn()} />)

    await userEvent.setup().click(screen.getByRole('button', { name: 'Back to projects' }))

    expect(onBack).toHaveBeenCalledOnce()
  })

  describe('Start session', () => {
    const SESSION = {
      project,
      goal: 'A shop',
      agents: [
        {
          brand: 'claude',
          name: 'Claude Code 1',
          title: 'Claude Code',
          model: 'opus',
          effort: '',
          mode: 'plan'
        },
        {
          brand: 'claude',
          name: 'Claude Code 2',
          title: 'Claude Code',
          model: 'opus',
          effort: '',
          mode: 'plan'
        }
      ],
      startedAt: '2026-12-19T12:00:00.000Z'
    }

    /**
     * Opens the form with Claude's options read and two Claude agents, their
     * modes chosen unless `choose` is false, and the answer of main.
     */
    async function openForm(
      startSession: Api['startSession'],
      choose = true
    ): Promise<{
      onStart: ReturnType<typeof vi.fn>
      user: ReturnType<typeof userEvent.setup>
    }> {
      window.api = {
        ...window.api,
        catalog: vi.fn().mockResolvedValue({
          name: 'claude',
          models: [{ id: 'opus', label: 'Opus', efforts: [], isDefault: true }],
          modes: [{ id: 'plan', label: 'plan' }],
          usage: { windows: [] },
          problems: {}
        }),
        startSession: vi.fn(startSession)
      }
      const user = userEvent.setup()
      const onStart = vi.fn()
      render(<ProjectScreen project={project} onBack={vi.fn()} onStart={onStart} />)
      await user.click(screen.getByRole('button', { name: 'New session' }))
      const add = await screen.findByRole('button', { name: 'Add Agent for Claude Code' })
      await user.click(add)
      await user.click(add)
      if (choose) await chooseModes(user)
      return { onStart, user }
    }

    /** Chooses "plan" for every agent. */
    async function chooseModes(user: ReturnType<typeof userEvent.setup>): Promise<void> {
      for (const field of screen.getAllByRole('combobox', { name: 'Permission mode' })) {
        await user.click(field)
        await user.click(await screen.findByRole('option', { name: 'plan' }))
      }
    }

    it('waits for what the user wants, then sends it with the agents that take part', async () => {
      const { onStart, user } = await openForm(async () => ({ session: SESSION }))
      const start = screen.getByRole('button', { name: 'Start session' })
      expect(start).toBeDisabled()
      // Beside the button: why it waits.
      expect(screen.getByText('Write what you want.')).toBeInTheDocument()

      await user.type(screen.getByRole('textbox', { name: 'What you want' }), '  A shop  ')
      expect(screen.queryByText('Write what you want.')).not.toBeInTheDocument()
      await user.click(start)

      expect(window.api.startSession).toHaveBeenCalledWith({
        project,
        goal: '  A shop  ',
        agents: [
          { brand: 'claude', name: 'Claude Code 1', model: 'opus', effort: '', mode: 'plan' },
          { brand: 'claude', name: 'Claude Code 2', model: 'opus', effort: '', mode: 'plan' }
        ]
      })
      expect(onStart).toHaveBeenCalledWith(SESSION)
    })

    it('needs two agents or more, each with every field chosen and a name of its own', async () => {
      const { user } = await openForm(async () => ({ session: SESSION }), false)
      await user.type(screen.getByRole('textbox', { name: 'What you want' }), 'A shop')
      const start = screen.getByRole('button', { name: 'Start session' })
      expect(start).toBeDisabled()
      expect(screen.getByText('Choose every field left empty.')).toBeInTheDocument()

      await chooseModes(user)
      expect(start).toBeEnabled()
      expect(screen.queryByText('Choose every field left empty.')).not.toBeInTheDocument()

      await user.clear(screen.getAllByRole('textbox', { name: 'Name' })[0])
      expect(start).toBeDisabled()
      expect(screen.getByText('Give each agent a name of its own.')).toBeInTheDocument()

      // One agent left: not enough for a session.
      await user.click(screen.getByRole('button', { name: 'Remove this agent' }))
      expect(start).toBeDisabled()
      expect(screen.getByText('Add 2 agents or more.')).toBeInTheDocument()
    })

    it('shows every reason the main process gives in a dialog, and stays on the form', async () => {
      const { onStart, user } = await openForm(async () => ({
        problems: ['Claude Code: the “claude” command is not installed.', 'The folder is gone.']
      }))
      await user.type(screen.getByRole('textbox', { name: 'What you want' }), 'A shop')
      await user.click(screen.getByRole('button', { name: 'Start session' }))

      const dialog = await screen.findByRole('alertdialog', {
        name: 'The session could not start'
      })
      expect(dialog).toHaveTextContent('Claude Code: the “claude” command is not installed.')
      expect(dialog).toHaveTextContent('The folder is gone.')
      expect(onStart).not.toHaveBeenCalled()

      await user.click(screen.getByRole('button', { name: 'OK' }))
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'What you want' })).toHaveValue('A shop')
    })

    it('shows a failure of the request itself in the same dialog', async () => {
      const { user } = await openForm(async () => {
        throw new Error("Error invoking remote method 'api:startSession': Error: Main broke.")
      })
      await user.type(screen.getByRole('textbox', { name: 'What you want' }), 'A shop')
      await user.click(screen.getByRole('button', { name: 'Start session' }))

      expect(await screen.findByRole('alertdialog')).toHaveTextContent('Main broke.')
      expect(screen.getByRole('alertdialog')).not.toHaveTextContent('invoking')
    })
  })
})
