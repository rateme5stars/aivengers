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
    projectContents: vi.fn().mockResolvedValue([]),
    emptyProject: vi.fn().mockResolvedValue(undefined),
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
  goal: 'A shop that sells tea.\nIn two languages.',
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
    expect(screen.getByRole('button', { name: 'Greenfield' })).toBeInTheDocument()
    expect(screen.getByText('What the agents cannot read')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'What you want' })).not.toBeInTheDocument()
  })

  it('opens the form of a new session from its card', async () => {
    const user = userEvent.setup()
    render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Greenfield' }))

    expect(await screen.findByText('Idea')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'What you want' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Greenfield' })).not.toBeInTheDocument()
    expect(screen.queryByText('What the agents cannot read')).not.toBeInTheDocument()
    expect(await screen.findByText('Claude Code')).toBeInTheDocument()
  })

  it('goes back to the project from the form, and keeps what was typed', async () => {
    const user = userEvent.setup()
    render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Greenfield' }))
    await user.type(await screen.findByRole('textbox', { name: 'What you want' }), 'A shop')

    await user.click(screen.getByRole('button', { name: 'Back to the project' }))
    expect(screen.getByRole('button', { name: 'Greenfield' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Greenfield' }))
    expect(await screen.findByRole('textbox', { name: 'What you want' })).toHaveValue('A shop')
  })

  describe('greenfield in a folder that holds something', () => {
    const HELD = ['.git', 'README.md', 'a', 'b', 'c', 'd', 'e']

    beforeEach(() => {
      window.api.projectContents = vi.fn().mockResolvedValue(HELD)
    })

    it('asks before the folder is emptied, and says what it holds', async () => {
      const user = userEvent.setup()
      render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)

      await user.click(screen.getByRole('button', { name: 'Greenfield' }))

      const question = await screen.findByRole('alertdialog', { name: 'Empty my-site?' })
      expect(question).toHaveTextContent('holds 7 items: .git, README.md, a, b, c and 2 more.')
      expect(question).toHaveTextContent('goes to the Trash')
      expect(window.api.emptyProject).not.toHaveBeenCalled()
      expect(screen.queryByRole('textbox', { name: 'What you want' })).not.toBeInTheDocument()
    })

    it('keeps the folder and stays on the project when the user says no', async () => {
      const user = userEvent.setup()
      render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)
      await user.click(screen.getByRole('button', { name: 'Greenfield' }))

      await user.click(await screen.findByRole('button', { name: 'Keep it' }))

      expect(window.api.emptyProject).not.toHaveBeenCalled()
      expect(screen.queryByRole('textbox', { name: 'What you want' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Greenfield' })).toBeInTheDocument()
    })

    it('empties the folder once the user agrees, then opens the form', async () => {
      const user = userEvent.setup()
      render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)
      await user.click(screen.getByRole('button', { name: 'Greenfield' }))

      await user.click(await screen.findByRole('button', { name: 'Move all to Trash' }))

      expect(window.api.emptyProject).toHaveBeenCalledExactlyOnceWith('/work/my-site')
      expect(await screen.findByRole('textbox', { name: 'What you want' })).toBeInTheDocument()
    })

    it('says why a folder could not be emptied, and does not open the form', async () => {
      window.api.emptyProject = vi
        .fn()
        .mockRejectedValue(new Error('The app does not empty this folder.'))
      const user = userEvent.setup()
      render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)
      await user.click(screen.getByRole('button', { name: 'Greenfield' }))

      await user.click(await screen.findByRole('button', { name: 'Move all to Trash' }))

      const problem = await screen.findByRole('alertdialog', {
        name: 'The folder could not be emptied'
      })
      expect(problem).toHaveTextContent('The app does not empty this folder.')
      expect(screen.queryByRole('textbox', { name: 'What you want' })).not.toBeInTheDocument()
    })
  })

  it('shows brownfield as coming, without a way to choose it', () => {
    render(<ProjectScreen project={project} onBack={vi.fn()} onStart={vi.fn()} />)

    expect(screen.getByText('Brownfield')).toBeInTheDocument()
    expect(screen.getByText('Coming soon')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Brownfield/ })).not.toBeInTheDocument()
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
      await user.click(screen.getByRole('button', { name: 'Greenfield' }))
      const add = await screen.findByRole('button', { name: 'Add Agent for Claude Code' })
      await user.click(add)
      await user.click(add)
      // Every session has a secretary: its CLI is chosen like the fields of an agent.
      await user.click(screen.getByRole('combobox', { name: 'CLI of the secretary' }))
      await user.click(await screen.findByRole('option', { name: 'Claude Code' }))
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
        mode: 'greenfield',
        goal: '  A shop  ',
        agents: [
          { brand: 'claude', name: 'Claude Code 1', model: 'opus', effort: '', mode: 'plan' },
          { brand: 'claude', name: 'Claude Code 2', model: 'opus', effort: '', mode: 'plan' }
        ],
        secretary: { brand: 'claude', model: 'opus', effort: '', mode: 'plan' },
        // The limits the form starts with.
        limits: { maxQuestions: 5, maxRounds: 3 }
      })
      // The session screen gets what the CLI of each agent offers, as the form read it.
      expect(onStart).toHaveBeenCalledWith(SESSION, {
        claude: expect.objectContaining({ name: 'claude' })
      })
    })

    it('sends the limits on the questions the user set, and none when they ask freely', async () => {
      const { user } = await openForm(async () => ({ session: SESSION }))
      await user.type(screen.getByRole('textbox', { name: 'What you want' }), 'A shop')
      const questions = screen.getByRole('spinbutton', {
        name: 'Questions per agent in a round, at most'
      })
      const rounds = screen.getByRole('spinbutton', { name: 'Rounds of questions' })
      // The form starts with 5 questions and 3 rounds.
      expect(questions).toHaveValue(5)
      expect(rounds).toHaveValue(3)

      await user.clear(questions)
      await user.type(questions, '7')
      await user.clear(rounds)
      await user.click(screen.getByRole('button', { name: 'Start session' }))
      expect(window.api.startSession).toHaveBeenLastCalledWith(
        expect.objectContaining({ limits: { maxQuestions: 7 } })
      )

      await user.click(screen.getByRole('checkbox', { name: 'Feel free to ask' }))
      expect(questions).toBeDisabled()
      expect(rounds).toBeDisabled()
      await user.click(screen.getByRole('button', { name: 'Start session' }))
      expect(window.api.startSession).toHaveBeenLastCalledWith(
        expect.not.objectContaining({ limits: expect.anything() })
      )

      // Unticked, the numbers the user typed are back.
      await user.click(screen.getByRole('checkbox', { name: 'Feel free to ask' }))
      expect(questions).toHaveValue(7)
    })

    it('starts a free session with one agent, without an idea or a secretary', async () => {
      window.api = {
        ...window.api,
        readCatalog: vi.fn().mockResolvedValue({
          name: 'claude',
          models: [{ id: 'opus', label: 'Opus', efforts: [], isDefault: true }],
          modes: [{ id: 'plan', label: 'plan' }],
          usage: { windows: [] },
          problems: {}
        }),
        startSession: vi.fn(async () => ({ session: SESSION }))
      }
      const user = userEvent.setup()
      const onStart = vi.fn()
      render(<ProjectScreen project={project} onBack={vi.fn()} onStart={onStart} />)

      await user.click(screen.getByRole('button', { name: 'Free' }))

      // The folder is taken as it is: nothing is read of it, nothing is asked.
      expect(window.api.projectContents).not.toHaveBeenCalled()
      expect(screen.queryByRole('textbox', { name: 'What you want' })).not.toBeInTheDocument()
      expect(
        screen.queryByRole('combobox', { name: 'CLI of the secretary' })
      ).not.toBeInTheDocument()
      expect(screen.queryByRole('checkbox', { name: 'Feel free to ask' })).not.toBeInTheDocument()
      const start = screen.getByRole('button', { name: 'Start session' })
      expect(start).toBeDisabled()
      expect(screen.getByText('Add an agent or more.')).toBeInTheDocument()

      await user.click(await screen.findByRole('button', { name: 'Add Agent for Claude Code' }))
      await user.click(screen.getByRole('combobox', { name: 'Permission mode' }))
      await user.click(await screen.findByRole('option', { name: 'plan' }))
      await user.click(start)

      expect(window.api.startSession).toHaveBeenCalledWith({
        project,
        mode: 'free',
        goal: '',
        agents: [
          { brand: 'claude', name: 'Claude Code 1', model: 'opus', effort: '', mode: 'plan' }
        ]
      })
      expect(onStart).toHaveBeenCalledWith(SESSION, {
        claude: expect.objectContaining({ name: 'claude' })
      })
    })

    it('sends the files every agent gets with what the user wants', async () => {
      const { user } = await openForm(async () => ({ session: SESSION }))
      window.api.pickFiles = vi.fn().mockResolvedValue(['/Users/ann/mockup.png'])
      await user.type(screen.getByRole('textbox', { name: 'What you want' }), 'A shop')
      await user.click(screen.getByRole('button', { name: 'Attach files for every agent…' }))
      expect(await screen.findByText('mockup.png')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Start session' }))

      expect(window.api.startSession).toHaveBeenCalledWith(
        expect.objectContaining({ goal: 'A shop', files: ['/Users/ann/mockup.png'] })
      )
    })

    it('sends what only one agent is told and given, and nothing for the others', async () => {
      const { user } = await openForm(async () => ({ session: SESSION }))
      window.api.pickFiles = vi.fn().mockResolvedValue(['/Users/ann/costs.xlsx'])
      await user.type(screen.getByRole('textbox', { name: 'What you want' }), 'A shop')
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
