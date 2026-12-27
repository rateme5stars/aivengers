import { describe, expect, it } from 'vitest'
import type { TerminalEvent } from '../../shared/api'
import { userShell } from './pty'
import { MAX_KEPT_OUTPUT, Terminal } from './terminal'
import { Terminals } from './terminals'
import { fakePtyOpener } from './test/fake-pty'

function open(): {
  terminal: Terminal
  events: TerminalEvent[]
  pty: ReturnType<typeof fakePtyOpener>['opened'][number]
} {
  const { openPty, opened } = fakePtyOpener()
  const events: TerminalEvent[] = []
  const terminal = new Terminal({
    id: 't1',
    title: 'Terminal 1',
    cwd: '/work/shop',
    cols: 100,
    rows: 30,
    openPty,
    onEvent: (event) => events.push(event)
  })
  return { terminal, events, pty: opened[0] }
}

describe('Terminal', () => {
  it('starts a shell in its folder, of the size given', () => {
    const { pty } = open()

    expect(pty.options).toEqual({ cwd: '/work/shop', cols: 100, rows: 30 })
  })

  it('passes on what the shell writes, and keeps it for a window that shows it later', () => {
    const { terminal, events, pty } = open()

    pty.say('$ ls\r\n')
    pty.say('a.txt\r\n')

    expect(events).toEqual([
      { kind: 'data', text: '$ ls\r\n' },
      { kind: 'data', text: 'a.txt\r\n' }
    ])
    expect(terminal.readOutput()).toBe('$ ls\r\na.txt\r\n')
  })

  it('keeps only the end of a long output', () => {
    const { terminal, pty } = open()

    pty.say('a'.repeat(MAX_KEPT_OUTPUT))
    pty.say('the end')

    expect(terminal.readOutput()).toHaveLength(MAX_KEPT_OUTPUT)
    expect(terminal.readOutput().endsWith('the end')).toBe(true)
  })

  it('sends the shell what the user typed, and the size of the window', () => {
    const { terminal, pty } = open()

    terminal.writeInput('ls\r')
    terminal.resizeTerminal(120.7, 40)
    // A window that is not laid out yet has no size: the shell is not told.
    terminal.resizeTerminal(0, 40)

    expect(pty.written).toEqual(['ls\r'])
    expect(pty.sizes).toEqual([[120, 40]])
  })

  it('tells once when the shell ends by itself, and sends it nothing after', () => {
    const { terminal, events, pty } = open()

    pty.end()
    pty.end()
    terminal.writeInput('ls\r')
    terminal.resizeTerminal(80, 24)

    expect(events).toEqual([{ kind: 'exit' }])
    expect(terminal.hasEnded()).toBe(true)
    expect(pty.written).toEqual([])
    expect(pty.sizes).toEqual([])
  })

  it('ends the shell when it is closed, without telling it as an event', () => {
    const { terminal, events, pty } = open()

    terminal.closeTerminal()
    // The shell says it ended, as it does when it is killed.
    pty.end()

    expect(pty.killed).toBe(true)
    expect(terminal.hasEnded()).toBe(true)
    expect(events).toEqual([])
  })
})

describe('Terminals', () => {
  function several(): {
    terminals: Terminals
    opened: ReturnType<typeof fakePtyOpener>['opened']
    events: [string, TerminalEvent][]
  } {
    const { openPty, opened } = fakePtyOpener()
    const events: [string, TerminalEvent][] = []
    const terminals = new Terminals('/work/shop', openPty, (id, event) => events.push([id, event]))
    return { terminals, opened, events }
  }

  it('opens as many terminals as asked, each a shell of its own in the project folder', () => {
    const { terminals, opened, events } = several()

    expect(terminals.openTerminal(80, 24)).toEqual({ id: 't1', title: 'Terminal 1' })
    expect(terminals.openTerminal(100, 30)).toEqual({ id: 't2', title: 'Terminal 2' })

    expect(opened.map((pty) => pty.options.cwd)).toEqual(['/work/shop', '/work/shop'])
    expect(terminals.listTerminals().map((one) => one.title)).toEqual(['Terminal 1', 'Terminal 2'])
    // What one writes is told with its own id.
    opened[1].say('hi')
    expect(events).toEqual([['t2', { kind: 'data', text: 'hi' }]])
    expect(terminals.findTerminal('t2').readOutput()).toBe('hi')
    expect(terminals.findTerminal('t1').readOutput()).toBe('')
  })

  it('closes one terminal and leaves the others, whose numbers stay taken', () => {
    const { terminals, opened } = several()
    terminals.openTerminal(80, 24)
    terminals.openTerminal(80, 24)

    terminals.closeTerminal('t1')
    terminals.closeTerminal('t1')

    expect(opened[0].killed).toBe(true)
    expect(opened[1].killed).toBe(false)
    expect(terminals.listTerminals()).toEqual([{ id: 't2', title: 'Terminal 2' }])
    expect(() => terminals.findTerminal('t1')).toThrow('This terminal is not open any more.')
    expect(terminals.openTerminal(80, 24).title).toBe('Terminal 3')
  })

  it('counts from one again once every terminal is closed, with an id of its own', () => {
    const { terminals, opened } = several()
    terminals.openTerminal(80, 24)
    terminals.openTerminal(80, 24)
    terminals.closeTerminal('t1')
    // The last one ends by itself: none is open.
    opened[1].end()

    expect(terminals.openTerminal(80, 24)).toEqual({ id: 't3', title: 'Terminal 1' })
    expect(terminals.openTerminal(80, 24)).toEqual({ id: 't4', title: 'Terminal 2' })
  })

  it('forgets a terminal whose shell ended by itself, and tells of it', () => {
    const { terminals, opened, events } = several()
    terminals.openTerminal(80, 24)

    opened[0].end()

    expect(terminals.listTerminals()).toEqual([])
    expect(events).toEqual([['t1', { kind: 'exit' }]])
  })

  it('closes every terminal when the session ends', () => {
    const { terminals, opened } = several()
    terminals.openTerminal(80, 24)
    terminals.openTerminal(80, 24)

    terminals.closeAllTerminals()

    expect(opened.every((pty) => pty.killed)).toBe(true)
    expect(terminals.listTerminals()).toEqual([])
  })
})

describe('userShell', () => {
  it('is the shell of the user, started as a login shell', () => {
    expect(userShell('darwin', { SHELL: '/opt/homebrew/bin/fish' })).toEqual({
      file: '/opt/homebrew/bin/fish',
      args: ['-l']
    })
    expect(userShell('darwin', {})).toEqual({ file: '/bin/zsh', args: ['-l'] })
    expect(userShell('linux', {})).toEqual({ file: '/bin/bash', args: ['-l'] })
  })

  it('is the command processor of Windows there', () => {
    expect(userShell('win32', { COMSPEC: 'C:\\Windows\\System32\\cmd.exe' })).toEqual({
      file: 'C:\\Windows\\System32\\cmd.exe',
      args: []
    })
    expect(userShell('win32', {})).toEqual({ file: 'powershell.exe', args: [] })
  })
})
