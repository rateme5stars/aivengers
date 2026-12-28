import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Api } from '@shared/api'
import { ProjectScreen } from './project-screen'

const project = { name: 'my-site', path: '/work/my-site' }

beforeEach(() => {
  // The tree of the project's files reads an empty folder; the form finds one agent.
  window.api = {
    listFolder: vi.fn().mockResolvedValue([]),
    closedPaths: vi.fn().mockResolvedValue([]),
    setClosedPaths: vi.fn(async (_dir: string, closed: unknown) => closed),
    fenceState: vi.fn().mockResolvedValue({ enforced: true, platform: 'darwin' }),
    listAgents: vi
      .fn()
      .mockResolvedValue([
        { name: 'claude', title: 'Claude Code', binary: 'claude', available: true }
      ]),
    readCatalog: vi.fn(() => new Promise(() => {})),
    listSessions: vi.fn().mockResolvedValue([])
  } as unknown as Window['api']
})

/** A kept session of the project. */
const KEPT = {
  id: '5b1f0a52-3c4d-4e8f-9a1b-2c3d4e5f6a7b',
  title: 'A shop that sells tea.',
  agents: [
    { brand: 'claude', name: 'Claude Code 1', title: 'Claude Code' },
    { brand: 'codex', name: 'Codex 1', title: 'Codex' },
    { brand: 'claude', name: 'Claude Code 2', title: 'Claude Code' }
  ],
  startedAt: '2026-12-19T12:00:00Z',
  updatedAt: '2026-12-19T13:00:00Z'
}

describe('ProjectScreen', () => {
  it('shows the project and the card of a new session, without the form', () => {
    render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)

    expect(screen.getByRole('heading', { name: 'my-site' })).toBeInTheDocument()
    expect(screen.getByText('/work/my-site')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Free' })).toBeInTheDocument()
    expect(screen.getByText('What the agents cannot read')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start session' })).not.toBeInTheDocument()
  })

  it('opens the form of a new session from its card', async () => {
    const user = userEvent.setup()
    render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Free' }))

    expect(screen.getByRole('button', { name: 'Start session' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Free' })).not.toBeInTheDocument()
    expect(screen.queryByText('What the agents cannot read')).not.toBeInTheDocument()
    expect(await screen.findByText('Claude Code')).toBeInTheDocument()
  })

  it('goes back to the project from the form', async () => {
    const user = userEvent.setup()
    render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Free' }))

    await user.click(screen.getByRole('button', { name: 'Back to the project' }))

    expect(screen.getByRole('button', { name: 'Free' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start session' })).not.toBeInTheDocument()
  })

  it('shows greenfield and brownfield as coming, without a way to choose them', () => {
    render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)

    expect(screen.getByText('Greenfield')).toBeInTheDocument()
    expect(screen.getByText('Brownfield')).toBeInTheDocument()
    expect(screen.getAllByText('Coming soon')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /Greenfield|Brownfield/ })).not.toBeInTheDocument()
  })

  it('goes back to the projects from the project', async () => {
    const onBack = vi.fn()
    render(<ProjectScreen project={project} onBack={onBack} onStart={vi.fn()} />)

    await userEvent.setup().click(screen.getByRole('button', { name: 'Back to projects' }))

    expect(onBack).toHaveBeenCalledOnce()
  })

  describe('Kept sessions', () => {
    beforeEach(() => {
      window.api.listSessions = vi.fn().mockResolvedValue([KEPT])
    })

    it('lists the kept sessions of the project by name, with how many agents of each CLI', async () => {
      render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)

      const list = await screen.findByRole('list', { name: 'Sessions of this project' })
      expect(window.api.listSessions).toHaveBeenCalledWith('/work/my-site')
      expect(within(list).getByText('A shop that sells tea.')).toBeInTheDocument()
      // One mark per CLI, in the order they come: the names of the agents are not listed.
      expect(within(list).getByTitle('2 × Claude Code')).toHaveTextContent('Claude Code×2')
      expect(within(list).getByTitle('1 × Codex')).toHaveTextContent('Codex×1')
      expect(list).not.toHaveTextContent('Claude Code 1')
    })

    it('renames a session, and says why when it cannot', async () => {
      window.api.renameSession = vi
        .fn()
        .mockResolvedValueOnce({ ...KEPT, title: 'Tea shop' })
        .mockRejectedValueOnce(new Error('There is no session.'))
      const user = userEvent.setup()
      render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)

      await user.click(
        await screen.findByRole('button', { name: 'Rename the session A shop that sells tea.' })
      )
      const name = screen.getByRole('textbox', { name: 'Name' })
      expect(name).toHaveValue('A shop that sells tea.')
      await user.clear(name)
      await user.type(name, 'Tea shop{Enter}')

      expect(window.api.renameSession).toHaveBeenCalledWith(KEPT.id, 'Tea shop')
      const list = screen.getByRole('list', { name: 'Sessions of this project' })
      expect(await within(list).findByText('Tea shop')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Rename the session Tea shop' }))
      await user.click(screen.getByRole('button', { name: 'Save' }))
      expect(await screen.findByRole('alertdialog')).toHaveTextContent(
        'The session could not be renamed'
      )
    })

    it('opens a kept session again', async () => {
      const opened = { ...KEPT, project, agents: [] }
      window.api.openSession = vi.fn().mockResolvedValue(opened)
      const onStart = vi.fn()
      const user = userEvent.setup()
      render(<ProjectScreen project={project} onBack={vi.fn()} onStart={onStart} />)

      await user.click(await screen.findByRole('button', { name: 'Open' }))

      expect(window.api.openSession).toHaveBeenCalledWith(KEPT.id)
      expect(onStart).toHaveBeenCalledWith(opened, {})
    })

    it('deletes a session once the user confirms, and says why when it cannot', async () => {
      let finish: () => void = () => {}
      window.api.deleteSession = vi
        .fn()
        .mockRejectedValueOnce(new Error('The session is kept: Builder: codex stopped'))
        .mockReturnValueOnce(new Promise<void>((done) => (finish = done)))
      const user = userEvent.setup()
      render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)
      const remove = async (): Promise<void> => {
        await user.click(
          await screen.findByRole('button', { name: 'Delete the session A shop that sells tea.' })
        )
        expect(screen.getByRole('alertdialog')).toHaveTextContent('in its own CLI')
        await user.click(screen.getByRole('button', { name: 'Delete session' }))
      }

      await remove()
      const failure = await screen.findByRole('alertdialog')
      expect(failure).toHaveTextContent('The session could not be deleted')
      expect(failure).toHaveTextContent('Builder: codex stopped')
      await user.click(screen.getByRole('button', { name: 'OK' }))

      await remove()
      // The CLIs take a while: the row says so, and nothing else can be done meanwhile.
      expect(await screen.findByRole('status')).toHaveTextContent(
        'Deleting the conversations of its agents…'
      )
      expect(screen.getByRole('button', { name: 'Open' })).toBeDisabled()
      finish()
      await waitFor(() =>
        expect(
          screen.queryByRole('list', { name: 'Sessions of this project' })
        ).not.toBeInTheDocument()
      )
      expect(window.api.deleteSession).toHaveBeenCalledWith(KEPT.id)
    })
  })

  describe('Start session', () => {
    const SESSION = {
      id: '5b1f0a52-3c4d-4e8f-9a1b-2c3d4e5f6a7b',
      project,
      mode: 'free' as const,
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
        readCatalog: vi.fn().mockResolvedValue({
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
      await user.click(screen.getByRole('button', { name: 'Free' }))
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

    it('sends the agents that take part', async () => {
      const { onStart, user } = await openForm(async () => ({ session: SESSION }))

      await user.click(screen.getByRole('button', { name: 'Start session' }))

      expect(window.api.startSession).toHaveBeenCalledWith({
        project,
        agents: [
          { brand: 'claude', name: 'Claude Code 1', model: 'opus', effort: '', mode: 'plan' },
          { brand: 'claude', name: 'Claude Code 2', model: 'opus', effort: '', mode: 'plan' }
        ]
      })
      // The session screen gets what the CLI of each agent offers, as the form read it.
      expect(onStart).toHaveBeenCalledWith(SESSION, {
        claude: expect.objectContaining({ name: 'claude' })
      })
    })

    it('starts without a fence only once the user confirmed it in the dialog', async () => {
      const { user } = await openForm(async () => ({ session: SESSION }))
      const box = screen.getByRole('checkbox', { name: 'Start without the fence' })

      // Kept: the box stays empty.
      await user.click(box)
      await user.click(await screen.findByRole('button', { name: 'Keep the fence' }))
      expect(box).not.toBeChecked()

      await user.click(box)
      await user.click(await screen.findByRole('button', { name: 'Start without it' }))
      expect(box).toBeChecked()
      await user.click(screen.getByRole('button', { name: 'Start session' }))

      expect(window.api.startSession).toHaveBeenCalledWith(
        expect.objectContaining({ unfenced: true })
      )
    })

    it('has nothing to choose where the system has no sandbox, and says so', async () => {
      window.api = {
        ...window.api,
        fenceState: vi.fn().mockResolvedValue({ enforced: false, platform: 'win32' })
      }
      await openForm(async () => ({ session: SESSION }))

      expect(
        await screen.findByText(/This system has no sandbox that the app can use/)
      ).toBeVisible()
      expect(screen.queryByRole('checkbox', { name: 'Start without the fence' })).toBeNull()
    })

    it('sends what only one agent is told and given, and nothing for the others', async () => {
      const { user } = await openForm(async () => ({ session: SESSION }))
      window.api.pickFiles = vi.fn().mockResolvedValue(['/Users/ann/costs.xlsx'])
      const [first] = screen.getAllByRole('textbox', { name: 'Private context' })
      expect(first).toHaveAttribute('placeholder', 'Only Claude Code 1 sees this.')
      await user.type(first, 'Look at the prices.')
      await user.click(screen.getByRole('button', { name: 'Attach files for Claude Code 1…' }))
      expect(
        await screen.findByRole('list', { name: 'Files attached for Claude Code 1' })
      ).toHaveTextContent('costs.xlsx')

      await user.click(screen.getByRole('button', { name: 'Start session' }))

      expect(window.api.startSession).toHaveBeenCalledWith(
        expect.objectContaining({
          agents: [
            {
              brand: 'claude',
              name: 'Claude Code 1',
              model: 'opus',
              effort: '',
              mode: 'plan',
              context: 'Look at the prices.',
              files: ['/Users/ann/costs.xlsx']
            },
            { brand: 'claude', name: 'Claude Code 2', model: 'opus', effort: '', mode: 'plan' }
          ]
        })
      )
    })

    it('sends what every agent is told and given, and nothing of it when both are empty', async () => {
      const { user } = await openForm(async () => ({ session: SESSION }))
      window.api.pickFiles = vi.fn().mockResolvedValue(['/Users/ann/mockup.png'])
      await user.type(screen.getByRole('textbox', { name: 'For every agent' }), 'We sell tea.')
      await user.click(screen.getByRole('button', { name: 'Attach files for every agent…' }))
      expect(
        await screen.findByRole('list', { name: 'Files attached for every agent' })
      ).toHaveTextContent('mockup.png')

      await user.click(screen.getByRole('button', { name: 'Start session' }))

      expect(window.api.startSession).toHaveBeenCalledWith(
        expect.objectContaining({ context: 'We sell tea.', files: ['/Users/ann/mockup.png'] })
      )
    })

    it('needs an agent or more, each with every field chosen and a name of its own', async () => {
      const { user } = await openForm(async () => ({ session: SESSION }), false)
      const start = screen.getByRole('button', { name: 'Start session' })
      expect(start).toBeDisabled()
      expect(screen.getByText('Choose every field left empty.')).toBeInTheDocument()

      await chooseModes(user)
      expect(start).toBeEnabled()
      expect(screen.queryByText('Choose every field left empty.')).not.toBeInTheDocument()

      await user.clear(screen.getAllByRole('textbox', { name: 'Name' })[0])
      expect(start).toBeDisabled()
      expect(screen.getByText('Give each agent a name of its own.')).toBeInTheDocument()

      // One agent alone is enough; none is not.
      await user.click(screen.getByRole('button', { name: 'Remove this agent' }))
      expect(start).toBeEnabled()
      await user.click(screen.getByRole('button', { name: 'Remove Claude Code 2' }))
      expect(start).toBeDisabled()
      expect(screen.getByText('Add an agent or more.')).toBeInTheDocument()
    })

    it('shows every reason the main process gives in a dialog, and stays on the form', async () => {
      const { onStart, user } = await openForm(async () => ({
        problems: ['Claude Code: the “claude” command is not installed.', 'The folder is gone.']
      }))
      await user.click(screen.getByRole('button', { name: 'Start session' }))

      const dialog = await screen.findByRole('alertdialog', {
        name: 'The session could not start'
      })
      expect(dialog).toHaveTextContent('Claude Code: the “claude” command is not installed.')
      expect(dialog).toHaveTextContent('The folder is gone.')
      expect(onStart).not.toHaveBeenCalled()

      await user.click(screen.getByRole('button', { name: 'OK' }))
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(screen.getAllByRole('textbox', { name: 'Name' })).toHaveLength(2)
    })

    it('shows a failure of the request itself in the same dialog', async () => {
      const { user } = await openForm(async () => {
        throw new Error("Error invoking remote method 'api:startSession': Error: Main broke.")
      })
      await user.click(screen.getByRole('button', { name: 'Start session' }))

      expect(await screen.findByRole('alertdialog')).toHaveTextContent('Main broke.')
      expect(screen.getByRole('alertdialog')).not.toHaveTextContent('invoking')
    })
  })
})
