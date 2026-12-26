import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AgentCatalog,
  ClosedPath,
  FolderEntry,
  RoomState,
  Session,
  SessionSnapshot
} from '@shared/api'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { RoomScreen } from './room-screen'

const agent = (brand: string, name: string, title: string): Session['agents'][number] => ({
  brand,
  name,
  title,
  model: 'm',
  effort: '',
  mode: ''
})

const session: Session = {
  id: 'free-1',
  project: { name: 'my-site', path: '/work/my-site' },
  mode: 'free',
  goal: '',
  agents: [agent('claude', 'Builder', 'Claude Code'), agent('codex', 'Checker', 'Codex')],
  startedAt: '2026-12-26T10:00:00Z'
}

const CATALOG: AgentCatalog = {
  name: 'claude',
  models: [{ id: 'm', label: 'M', efforts: [] }],
  modes: [],
  usage: { windows: [] },
  problems: {}
}

let push: (snapshot: SessionSnapshot) => void
let pushRoom: (session: string, state: RoomState) => void
let version = 1
const api = {
  onSnapshot: vi.fn((listener: (snapshot: SessionSnapshot) => void) => {
    push = listener
    return () => {}
  }),
  sessionSnapshot: vi.fn(async (): Promise<SessionSnapshot | null> => null),
  onRoom: vi.fn((listener: (session: string, state: RoomState) => void) => {
    pushRoom = listener
    return () => {}
  }),
  sessionRoom: vi.fn(async (): Promise<RoomState | null> => null),
  sendRoomMessage: vi.fn(async () => {}),
  answerHelpRequest: vi.fn(async () => {}),
  writeNote: vi.fn(async () => {}),
  removeNote: vi.fn(async () => {}),
  listFolder: vi.fn<(project: string, path: string) => Promise<FolderEntry[]>>(async () => []),
  closedPaths: vi.fn(async (): Promise<ClosedPath[]> => []),
  stopAgent: vi.fn(async () => {}),
  configureAgent: vi.fn(async () => {}),
  answerPermission: vi.fn(async () => {}),
  readCatalog: vi.fn(async () => CATALOG),
  closeSession: vi.fn(async () => {})
}

beforeEach(() => {
  vi.clearAllMocks()
  window.api = api as unknown as Window['api']
})

function show(shown: Session = session): { onClose: ReturnType<typeof vi.fn> } {
  const onClose = vi.fn()
  render(
    <TooltipProvider>
      <RoomScreen session={shown} catalogs={{}} onClose={onClose} />
      <Toaster />
    </TooltipProvider>
  )
  return { onClose }
}

const room = (more: Partial<RoomState> = {}): RoomState => ({
  entries: [],
  helpRequests: [],
  notes: [],
  ...more
})

/** Tells the screen which agents work, as the main process would. */
function working(...names: string[]): void {
  act(() =>
    push({
      session: session.id,
      version: version++,
      agents: Object.fromEntries(
        session.agents.map(({ name }) => [
          name,
          {
            status: names.includes(name) ? 'working' : 'waiting',
            activity: [],
            setting: { model: 'm', effort: '', mode: '' }
          }
        ])
      )
    })
  )
}

describe('RoomScreen', () => {
  it('shows what was said in the room, with who got each message of the user', async () => {
    api.sessionRoom.mockResolvedValueOnce(
      room({
        entries: [
          {
            kind: 'user',
            to: ['Builder', 'Checker'],
            text: 'Add a test.',
            time: '2026-12-26T10:01:00Z'
          },
          { kind: 'agent', by: 'Builder', text: 'Done: a.test.ts', time: '2026-12-26T10:02:00Z' },
          { kind: 'user', to: ['Checker'], text: 'Review it.', time: '2026-12-26T10:03:00Z' }
        ]
      })
    )
    show()

    const log = screen.getByRole('log', { name: 'Room' })
    expect(await within(log).findByText('Add a test.')).toBeInTheDocument()
    const [first, second, third] = within(log).getAllByRole('listitem')
    expect(first).toHaveTextContent('You')
    expect(first).toHaveTextContent('to every agent')
    expect(second).toHaveTextContent('Builder')
    expect(second).toHaveTextContent('Done: a.test.ts')
    expect(third).toHaveTextContent('to Checker')
  })

  it('sends a message to every agent, or to those the user chose', async () => {
    const user = userEvent.setup()
    show()
    const field = screen.getByRole('textbox', { name: 'Message to the room' })

    await user.type(field, 'Add a test.{Enter}')
    expect(api.sendRoomMessage).toHaveBeenLastCalledWith(
      'free-1',
      ['Builder', 'Checker'],
      'Add a test.'
    )
    expect(field).toHaveValue('')

    const to = screen.getByRole('group', { name: 'Who gets the message' })
    expect(within(to).getByRole('button', { name: 'Every agent' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await user.click(within(to).getByRole('button', { name: 'To Builder' }))
    await user.type(field, 'Review it.{Enter}')
    expect(api.sendRoomMessage).toHaveBeenLastCalledWith('free-1', ['Checker'], 'Review it.')
  })

  it('sends to the agent a message names at its start, whoever is chosen', async () => {
    const user = userEvent.setup()
    show()

    await user.type(
      screen.getByRole('textbox', { name: 'Message to the room' }),
      '@builder fix the test{Enter}'
    )

    expect(api.sendRoomMessage).toHaveBeenLastCalledWith('free-1', ['Builder'], 'fix the test')
  })

  it('offers the names of the agents after "@", to choose with the keys or a click', async () => {
    const user = userEvent.setup()
    show()
    const field = screen.getByRole('textbox', { name: 'Message to the room' })

    await user.type(field, '@')
    const names = screen.getByRole('listbox', { name: 'Agents to name' })
    expect(
      within(names)
        .getAllByRole('option')
        .map((one) => one.textContent)
    ).toEqual(['Builder', 'Checker'])
    expect(within(names).getByRole('option', { name: 'Builder' })).toHaveAttribute(
      'aria-selected',
      'true'
    )

    // The keys move among the names; Enter takes the one they are on, and sends nothing.
    await user.keyboard('{ArrowDown}{Enter}')
    expect(field).toHaveValue('@Checker ')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(api.sendRoomMessage).not.toHaveBeenCalled()

    // What is written narrows the names; a click takes one.
    await user.type(field, '@bu')
    expect(screen.getAllByRole('option').map((one) => one.textContent)).toEqual(['Builder'])
    await user.click(screen.getByRole('option', { name: 'Builder' }))
    expect(field).toHaveValue('@Checker @Builder ')
    expect(field).toHaveFocus()

    await user.type(field, 'fix the test{Enter}')
    expect(api.sendRoomMessage).toHaveBeenLastCalledWith(
      'free-1',
      ['Builder', 'Checker'],
      'fix the test'
    )
  })

  it('closes the names with Escape, and offers them wherever a word starts with "@"', async () => {
    const user = userEvent.setup()
    show()
    const field = screen.getByRole('textbox', { name: 'Message to the room' })

    await user.type(field, '@c')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(field).toHaveValue('@c')

    await user.clear(field)
    await user.type(field, 'me@')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    await user.type(field, ' and @')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('shows each name in the message in the colour of its CLI', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <TooltipProvider>
        <RoomScreen session={session} catalogs={{}} onClose={vi.fn()} />
      </TooltipProvider>
    )
    const field = screen.getByRole('textbox', { name: 'Message to the room' })

    await user.type(field, '@checker do A @Builder do B, not @Nobody')
    await user.keyboard('{Escape}')

    const names = [...container.querySelectorAll('[data-mention]')]
    expect(names.map((one) => [one.getAttribute('data-mention'), one.textContent])).toEqual([
      ['Checker', '@checker'],
      ['Builder', '@Builder']
    ])
    // Two CLIs, two colours.
    const colours = names.map((one) => (one as HTMLElement).style.color)
    expect(colours.every((colour) => colour !== '')).toBe(true)
    expect(colours[0]).not.toBe(colours[1])
    // The whole message is there, letter for letter, under the names.
    expect(names[0].parentElement).toHaveTextContent('@checker do A @Builder do B, not @Nobody')
  })

  it('removes a whole name with one Backspace after it', async () => {
    const user = userEvent.setup()
    show()
    const field = screen.getByRole('textbox', { name: 'Message to the room' })

    await user.type(field, 'First @Builder ')
    await user.keyboard('{Escape}{Backspace}')
    expect(field).toHaveValue('First ')

    // What comes next is written where the name was; a letter of a plain word goes alone.
    await user.type(field, 'x{Backspace}{Backspace}')
    expect(field).toHaveValue('First')
  })

  it('gives each agent a message names its own part, as messages of their own', async () => {
    const user = userEvent.setup()
    show()
    const field = screen.getByRole('textbox', { name: 'Message to the room' })

    await user.type(field, '@Checker review a.ts @Builder fix b.ts')
    await user.keyboard('{Escape}{Enter}')

    expect(api.sendRoomMessage.mock.calls).toEqual([
      ['free-1', ['Builder'], 'fix b.ts'],
      ['free-1', ['Checker'], 'review a.ts']
    ])
    expect(field).toHaveValue('')

    // A name with nothing after it: nothing goes, and the message stays.
    api.sendRoomMessage.mockClear()
    await user.type(field, '@Checker review a.ts @Builder')
    await user.keyboard('{Escape}{Enter}')
    expect(api.sendRoomMessage).not.toHaveBeenCalled()
    expect(
      await screen.findByText('Write what Builder should do after the name.')
    ).toBeInTheDocument()
    expect(field).toHaveValue('@Checker review a.ts @Builder')
  })

  it('keeps a message for an agent that is in a turn, and says why', async () => {
    const user = userEvent.setup()
    show()
    working('Checker')
    const field = screen.getByRole('textbox', { name: 'Message to the room' })

    await user.type(field, 'Add a test.{Enter}')

    expect(api.sendRoomMessage).not.toHaveBeenCalled()
    expect(field).toHaveValue('Add a test.')
    expect(
      await screen.findByText('Checker is in a turn: wait, or send to the others.')
    ).toBeInTheDocument()

    // Nobody chosen: nothing goes either.
    const to = screen.getByRole('group', { name: 'Who gets the message' })
    await user.click(within(to).getByRole('button', { name: 'Every agent' }))
    await user.type(field, '{Enter}')
    expect(api.sendRoomMessage).not.toHaveBeenCalled()
    expect(await screen.findByText('Choose the agents the message is for.')).toBeInTheDocument()
  })

  it('offers no choice of agents when one agent is alone', () => {
    show({ ...session, agents: [session.agents[0]] })

    expect(screen.queryByRole('group', { name: 'Who gets the message' })).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('Message Builder…')).toBeInTheDocument()
  })

  it('shows the help requests, and passes one on or declines it', async () => {
    const user = userEvent.setup()
    show()
    act(() =>
      pushRoom(
        'free-1',
        room({
          helpRequests: [
            { id: 'h1', from: 'Builder', to: 'Checker', text: 'Review a.ts' },
            { id: 'h2', from: 'Checker', to: 'Builder', text: 'Run it', passedOn: true }
          ]
        })
      )
    )

    expect(screen.getByText('Builder asks Checker for help')).toBeInTheDocument()
    expect(screen.getByText('Review a.ts')).toBeInTheDocument()
    expect(
      screen.getByText('Passed on: Builder works on it, and its answer goes back to Checker.')
    ).toBeInTheDocument()
    // Only the request that waits counts for the user.
    expect(screen.getByRole('navigation', { name: 'Session views' })).toHaveTextContent('Room1')

    await user.click(
      screen.getByRole('button', { name: 'Pass the request of Builder on to Checker' })
    )
    expect(api.answerHelpRequest).toHaveBeenLastCalledWith('free-1', 'h1', true)
    await user.click(
      screen.getByRole('button', { name: 'Decline the request of Builder to Checker' })
    )
    expect(api.answerHelpRequest).toHaveBeenLastCalledWith('free-1', 'h1', false)
  })

  it('does not pass a request on to an agent that is in a turn', () => {
    show()
    act(() =>
      pushRoom(
        'free-1',
        room({ helpRequests: [{ id: 'h1', from: 'Builder', to: 'Checker', text: 'Review a.ts' }] })
      )
    )
    working('Checker')

    expect(
      screen.getByRole('button', { name: 'Pass the request of Builder on to Checker' })
    ).toBeDisabled()
    expect(
      screen.getByText('Checker is in a turn: it can take the request once it has ended.')
    ).toBeInTheDocument()
  })

  it('ignores the room of another session', () => {
    show()
    act(() =>
      pushRoom(
        'other',
        room({ entries: [{ kind: 'agent', by: 'Builder', text: 'Elsewhere', time: '' }] })
      )
    )

    expect(screen.queryByText('Elsewhere')).not.toBeInTheDocument()
  })

  it('shows the notes on the whiteboard, writes one and removes one', async () => {
    const user = userEvent.setup()
    show()
    act(() =>
      pushRoom(
        'free-1',
        room({
          notes: [
            { number: 1, by: 'You', text: 'Use pnpm' },
            { number: 3, by: 'Checker', text: 'I own a.ts' }
          ]
        })
      )
    )

    await user.click(screen.getByRole('button', { name: 'Whiteboard' }))
    const notes = within(screen.getByRole('list', { name: 'Notes' })).getAllByRole('listitem')
    expect(notes[0]).toHaveTextContent('N1')
    expect(notes[0]).toHaveTextContent('Use pnpm')
    expect(notes[1]).toHaveTextContent('Checker')

    await user.type(screen.getByRole('textbox', { name: 'New note' }), ' No new dependency ')
    await user.click(screen.getByRole('button', { name: 'Write note' }))
    expect(api.writeNote).toHaveBeenLastCalledWith('free-1', 'No new dependency')
    expect(screen.getByRole('textbox', { name: 'New note' })).toHaveValue('')

    await user.click(screen.getByRole('button', { name: 'Remove note 3' }))
    expect(api.removeNote).toHaveBeenLastCalledWith('free-1', 3)
  })

  it('keeps a note that could not be written, and says why', async () => {
    const user = userEvent.setup()
    api.writeNote.mockRejectedValueOnce(new Error('The note is too long.'))
    show()
    await user.click(screen.getByRole('button', { name: 'Whiteboard' }))

    await user.type(screen.getByRole('textbox', { name: 'New note' }), 'Long')
    await user.click(screen.getByRole('button', { name: 'Write note' }))

    expect(await screen.findByText('The note is too long.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'New note' })).toHaveValue('Long')
  })

  it('tells an agent on its own side through the room, to it only', async () => {
    const user = userEvent.setup()
    show()

    await user.click(
      within(screen.getByRole('navigation', { name: 'Session views' })).getByRole('button', {
        name: 'Checker'
      })
    )
    await user.type(
      screen.getByRole('textbox', { name: 'Private message to Checker' }),
      'Review it.{Enter}'
    )

    expect(api.sendRoomMessage).toHaveBeenLastCalledWith('free-1', ['Checker'], 'Review it.')
  })

  it('shows the files of the project as a tree, and strikes through what is closed to the agents', async () => {
    const user = userEvent.setup()
    api.listFolder.mockImplementation(async (_project, path): Promise<FolderEntry[]> =>
      path === ''
        ? [
            { name: 'private', path: 'private', dir: true },
            { name: 'src', path: 'src', dir: true },
            { name: '.env', path: '.env', dir: false, secret: true },
            { name: 'README.md', path: 'README.md', dir: false }
          ]
        : path === 'private'
          ? [{ name: 'notes.md', path: 'private/notes.md', dir: false }]
          : [{ name: 'app.ts', path: 'src/app.ts', dir: false }]
    )
    api.closedPaths.mockResolvedValue([{ path: 'private', why: 'Mine' }])
    show()

    await user.click(screen.getByRole('button', { name: 'Workspace' }))

    const tree = await screen.findByRole('tree', { name: 'The files of the project' })
    expect(api.listFolder).toHaveBeenCalledWith('/work/my-site', '')
    const struck = (name: string): boolean =>
      within(tree).getByText(name).className.includes('line-through')
    await waitFor(() => expect(struck('private')).toBe(true))
    expect(struck('.env')).toBe(true)
    expect(struck('src')).toBe(false)
    expect(struck('README.md')).toBe(false)
    // Why each is closed is said in words too.
    expect(within(tree).getByText('You closed it to the agents: Mine')).toBeInTheDocument()
    expect(
      within(tree).getByText('Closed to the agents: its name says it holds a secret.')
    ).toBeInTheDocument()

    // A folder is read when it is opened; what lies in a closed folder is closed with it.
    await user.click(within(tree).getByRole('button', { name: /^private/ }))
    expect(await within(tree).findByText('notes.md')).toBeInTheDocument()
    expect(struck('notes.md')).toBe(true)
    await user.click(within(tree).getByRole('button', { name: /^src/ }))
    expect(await within(tree).findByText('app.ts')).toBeInTheDocument()
    expect(struck('app.ts')).toBe(false)
  })

  it('reads the open folders again when a turn ends, and when the user asks', async () => {
    const user = userEvent.setup()
    api.listFolder.mockResolvedValue([{ name: 'a.txt', path: 'a.txt', dir: false }])
    show()
    await user.click(screen.getByRole('button', { name: 'Workspace' }))
    expect(await screen.findByText('a.txt')).toBeInTheDocument()

    api.listFolder.mockResolvedValue([
      { name: 'a.txt', path: 'a.txt', dir: false },
      { name: 'made.txt', path: 'made.txt', dir: false }
    ])
    act(() =>
      push({
        session: session.id,
        version: version++,
        agents: {
          Builder: {
            status: 'waiting',
            activity: [{ kind: 'turn_end' }],
            setting: { model: 'm', effort: '', mode: '' }
          }
        }
      })
    )
    expect(await screen.findByText('made.txt')).toBeInTheDocument()

    api.listFolder.mockResolvedValue([])
    await user.click(screen.getByRole('button', { name: 'Read the files again' }))
    expect(await screen.findByText('The project folder is empty.')).toBeInTheDocument()
  })

  it('closes the session from the foot of the sidebar', async () => {
    const { onClose } = show()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Close session' }))

    expect(api.closeSession).toHaveBeenCalledWith('free-1')
    expect(onClose).toHaveBeenCalled()
  })
})
