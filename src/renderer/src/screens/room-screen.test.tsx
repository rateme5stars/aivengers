import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AgentCatalog,
  RoomState,
  Session,
  SessionSnapshot,
  TerminalEvent,
  TerminalInfo
} from '@shared/api'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { RoomScreen } from './room-screen'

// The screen of a terminal draws on a canvas, which the test page has none of:
// here it only says which terminal it shows.
vi.mock('@/components/session/terminal-view', () => ({
  TerminalView: ({ terminal }: { terminal: string }) => <div>screen of {terminal}</div>
}))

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
let pushTerminal: (session: string, terminal: string, event: TerminalEvent) => void
let opened = 0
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
  onTerminal: vi.fn(
    (listener: (session: string, terminal: string, event: TerminalEvent) => void) => {
      pushTerminal = listener
      return () => {}
    }
  ),
  listTerminals: vi.fn(async (): Promise<TerminalInfo[]> => []),
  openTerminal: vi.fn(async (): Promise<TerminalInfo> => {
    opened++
    return { id: `t${opened}`, title: `Terminal ${opened}` }
  }),
  closeTerminal: vi.fn(async () => {}),
  writeNote: vi.fn(async () => {}),
  removeNote: vi.fn(async () => {}),
  stopAgent: vi.fn(async () => {}),
  configureAgent: vi.fn(async () => {}),
  answerPermission: vi.fn(async () => {}),
  readCatalog: vi.fn(async () => CATALOG),
  closeSession: vi.fn(async () => {})
}

beforeEach(() => {
  vi.clearAllMocks()
  opened = 0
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

  it('sends a message that names nobody, or "@all", to every agent', async () => {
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
    // There is no row of agents to choose from: the names are written in the message.
    expect(screen.queryByRole('group', { name: 'Who gets the message' })).not.toBeInTheDocument()

    await user.type(field, '@all Review it. @checker then run the tests{Escape}{Enter}')
    expect(api.sendRoomMessage.mock.calls.slice(-2)).toEqual([
      ['free-1', ['Builder'], 'Review it.'],
      ['free-1', ['Checker'], 'Review it.\n\nthen run the tests']
    ])
  })

  it('sends to the agent a message names at its start', async () => {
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
    ).toEqual(['all', 'Builder', 'Checker'])
    expect(within(names).getByRole('option', { name: 'all' })).toHaveAttribute(
      'aria-selected',
      'true'
    )

    // The keys move among the names; Enter takes the one they are on, and sends nothing.
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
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
  })

  it('offers no names when one agent is alone', () => {
    show({ ...session, agents: [session.agents[0]] })

    expect(screen.getByPlaceholderText('Message Builder…')).toBeInTheDocument()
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

  it('shows what one agent asked another, with who was asked', () => {
    show()
    act(() =>
      pushRoom(
        session.id,
        room({
          entries: [
            { kind: 'question', by: 'Builder', to: 'Checker', text: 'Which files?', time: '' },
            { kind: 'agent', by: 'Checker', text: 'Only a.ts.', time: '' }
          ]
        })
      )
    )

    const said = within(screen.getByRole('log', { name: 'Room' })).getAllByRole('listitem')
    expect(said[0]).toHaveTextContent('Builder')
    expect(said[0]).toHaveTextContent('asks Checker')
    expect(said[0]).toHaveTextContent('Which files?')
    expect(said[1]).toHaveTextContent('Only a.ts.')
  })

  it('shows in the room that a turn of an agent failed, with why', () => {
    show()
    act(() =>
      pushRoom(
        session.id,
        room({
          entries: [{ kind: 'failed', by: 'Checker', text: 'Usage limit reached.', time: '' }]
        })
      )
    )

    const said = within(screen.getByRole('log', { name: 'Room' })).getAllByRole('listitem')
    expect(said[0]).toHaveTextContent('Checker')
    expect(said[0]).toHaveTextContent('its turn failed')
    expect(said[0]).toHaveTextContent('Usage limit reached.')
  })

  it('says in the sidebar which agent failed its last turn, and still takes a message for it', async () => {
    const user = userEvent.setup()
    show()
    act(() =>
      push({
        session: session.id,
        version: version++,
        agents: {
          Builder: {
            status: 'waiting',
            activity: [],
            setting: { model: 'm', effort: '', mode: '' }
          },
          Checker: { status: 'failed', activity: [], setting: { model: 'm', effort: '', mode: '' } }
        }
      })
    )

    const line = (name: string): HTMLElement =>
      screen.getByRole('button', { name }).closest('li') as HTMLElement
    expect(line('Checker')).toHaveTextContent('failed')
    expect(line('Builder')).toHaveTextContent('waiting')

    await user.type(screen.getByRole('textbox', { name: 'Message to the room' }), '@Checker again')
    await user.keyboard('{Enter}')
    expect(api.sendRoomMessage).toHaveBeenCalledWith(session.id, ['Checker'], 'again')
  })

  it('closes the session from the foot of the sidebar', async () => {
    const { onClose } = show()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Close session' }))

    expect(api.closeSession).toHaveBeenCalledWith('free-1')
    expect(onClose).toHaveBeenCalled()
  })

  it('opens a first terminal with the Terminal view, and as many more as asked', async () => {
    const user = userEvent.setup()
    show()

    await user.click(screen.getByRole('button', { name: 'Terminal' }))

    expect(api.openTerminal).toHaveBeenCalledWith('free-1', 80, 24)
    expect(await screen.findByRole('tab', { name: 'Terminal 1' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(screen.getByText('screen of t1')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New terminal' }))

    // The new one is on screen; the first is a click away.
    expect(await screen.findByText('screen of t2')).toBeInTheDocument()
    expect(screen.getAllByRole('tab')).toHaveLength(2)
    await user.click(screen.getByRole('tab', { name: 'Terminal 1' }))
    expect(screen.getByText('screen of t1')).toBeInTheDocument()

    // Coming back to the view opens no terminal more.
    await user.click(screen.getByRole('button', { name: 'Room' }))
    await user.click(screen.getByRole('button', { name: /^Terminal/ }))
    expect(api.openTerminal).toHaveBeenCalledTimes(2)
    expect(screen.getByText('screen of t1')).toBeInTheDocument()
  })

  it('closes a terminal with its tab, and shows the one beside it', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Terminal' }))
    await screen.findByText('screen of t1')
    await user.click(screen.getByRole('button', { name: 'New terminal' }))
    await screen.findByText('screen of t2')

    await user.click(screen.getByRole('button', { name: 'Close Terminal 2' }))

    expect(api.closeTerminal).toHaveBeenCalledWith('free-1', 't2')
    expect(screen.getAllByRole('tab')).toHaveLength(1)
    expect(screen.getByText('screen of t1')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Close Terminal 1' }))

    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.getByText('No terminal is open.')).toBeInTheDocument()
  })

  it('takes the tab of a terminal whose shell ended, and of this session only', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Terminal' }))
    await screen.findByText('screen of t1')

    act(() => pushTerminal('another', 't1', { kind: 'exit' }))
    expect(screen.getByRole('tab', { name: 'Terminal 1' })).toBeInTheDocument()

    act(() => pushTerminal('free-1', 't1', { kind: 'exit' }))
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(api.closeTerminal).not.toHaveBeenCalled()
  })

  it('shows the terminals that were open before the screen', async () => {
    api.listTerminals.mockResolvedValueOnce([
      { id: 't1', title: 'Terminal 1' },
      { id: 't2', title: 'Terminal 2' }
    ])
    const user = userEvent.setup()
    show()

    await user.click(await screen.findByRole('button', { name: /^Terminal/ }))

    expect(api.openTerminal).not.toHaveBeenCalled()
    expect(screen.getAllByRole('tab')).toHaveLength(2)
    expect(screen.getByText('screen of t2')).toBeInTheDocument()
  })

  it('says why a terminal could not be opened', async () => {
    api.openTerminal.mockRejectedValueOnce(new Error('No shell could be started.'))
    show()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Terminal' }))

    expect(await screen.findByText('No shell could be started.')).toBeInTheDocument()
    expect(screen.getByText('No terminal is open.')).toBeInTheDocument()
  })
})
