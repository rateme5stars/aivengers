import { describe, expect, it } from 'vitest'
import type { AgentWork } from '../../session/live'
import { Whiteboard } from '../../whiteboard/whiteboard'
import type { SessionBrief } from '../mode'
import { Free, MAX_SHOWN_LENGTH } from './free'

const BRIEF: SessionBrief = {
  goal: '',
  agents: [
    { name: 'Builder', cli: 'Claude Code' },
    { name: 'Checker', cli: 'Codex', privateContext: 'You check.' },
    { name: 'Helper', cli: 'Grok' }
  ]
}
const TIME = '2026-12-26T10:00:00.000Z'

/** A room the test plays: what each agent is at is what the test says. */
function open(names = BRIEF.agents.map((agent) => agent.name)): {
  room: Free
  board: Whiteboard
  work: Record<string, AgentWork>
  changes: { count: number }
} {
  const board = new Whiteboard('')
  const work: Record<string, AgentWork> = Object.fromEntries(
    names.map((name) => [name, { working: false, lastMessage: '', lastReply: '' }])
  )
  let id = 0
  const room = new Free({
    agents: names,
    whiteboard: board,
    readAgentWork: (agent) => work[agent],
    now: () => new Date(TIME),
    newId: () => `h${++id}`
  })
  const changes = { count: 0 }
  room.listenToChanges(() => (changes.count += 1))
  return { room, board, work, changes }
}

function callTool(
  room: Free,
  agent: string,
  tool: string,
  input: Record<string, unknown> = {}
): { text: string; failed?: boolean } {
  const found = room.toolsFor(agent).find((one) => one.name === tool)
  if (found === undefined) throw new Error(`${agent} has no tool ${tool}.`)
  return found.call(input)
}

describe('Free: the first message', () => {
  it('tells each agent of the others and of the tools of the room', () => {
    const { room } = open()

    const [first, second] = room.messagesAtStart(BRIEF)

    expect(first.agent).toBe('Builder')
    expect(first.text).toContain('You are Builder, one of 3 agents in an AIvengers session.')
    expect(first.text).toContain('The other agents:\n- Checker (Codex)\n- Helper (Grok)')
    for (const tool of ['what_you_doing', 'ask_for_help', 'read_whiteboard', 'write_note']) {
      expect(first.text).toContain(`\`${tool}\``)
    }
    expect(first.expects).toBeUndefined()
    // What only one agent is told comes with its own message.
    expect(second.text).toContain('You check.')
    expect(first.text).not.toContain('You check.')
  })

  it('tells an agent that is alone that it is, and gives it the whiteboard only', () => {
    const { room } = open(['Builder'])

    const [only] = room.messagesAtStart({ goal: '', agents: [BRIEF.agents[0]] })

    expect(only.text).toContain('You are Builder.')
    expect(only.text).toContain('You are the only agent of the session.')
    expect(only.text).not.toContain('one of')
    expect(only.text).not.toContain('what_you_doing')
    expect(only.text).not.toContain('ask_for_help')
    expect(room.toolsFor('Builder').map((tool) => tool.name)).toEqual([
      'read_whiteboard',
      'write_note'
    ])
  })

  it('names one other agent in the singular', () => {
    const { room } = open(['Builder', 'Checker'])

    const [first] = room.messagesAtStart({ goal: '', agents: BRIEF.agents.slice(0, 2) })

    expect(first.text).toContain('one of 2 agents')
    expect(first.text).toContain('The other agent:\n- Checker (Codex)')
  })

  it('opens the project to changes', () => {
    expect(open().room.fence).toEqual({ projectAccess: 'read-write' })
  })
})

describe('Free: what the user says in the room', () => {
  it('tells each agent who got the message, and keeps it in the room', () => {
    const { room, changes } = open()

    const all = room.messagesAfterRoomMessage(['Helper', 'Builder', 'Checker'], ' Add a test. ')
    const some = room.messagesAfterRoomMessage(['Checker', 'Builder'], 'Review it.')
    const [one] = room.messagesAfterRoomMessage(['Helper'], 'Wait.')

    // In the order of the session, whatever order the window named them in.
    expect(all.map((message) => message.agent)).toEqual(['Builder', 'Checker', 'Helper'])
    expect(all[0].text).toBe('[From the user, to every agent of the session]\n\nAdd a test.')
    expect(some[0].text).toBe('[From the user, to you and Checker]\n\nReview it.')
    expect(some[1].text).toBe('[From the user, to you and Builder]\n\nReview it.')
    expect(one.text).toBe('[From the user, to you only]\n\nWait.')
    expect(room.roomState().entries).toEqual([
      { kind: 'user', to: ['Builder', 'Checker', 'Helper'], text: 'Add a test.', time: TIME },
      { kind: 'user', to: ['Builder', 'Checker'], text: 'Review it.', time: TIME },
      { kind: 'user', to: ['Helper'], text: 'Wait.', time: TIME }
    ])
    expect(changes.count).toBe(3)
  })

  it('gives an agent that is alone the words of the user as they are', () => {
    const { room } = open(['Builder'])

    expect(room.messagesAfterRoomMessage(['Builder'], 'Add a test.')).toEqual([
      { agent: 'Builder', text: 'Add a test.' }
    ])
  })

  it('refuses a message that says nothing, or is for nobody of the session', () => {
    const { room } = open()

    expect(() => room.messagesAfterRoomMessage(['Builder'], '  ')).toThrow(
      'Write the message first.'
    )
    expect(() => room.messagesAfterRoomMessage([], 'Hello')).toThrow(
      'Choose the agents the message is for.'
    )
    expect(() => room.messagesAfterRoomMessage(['Nobody'], 'Hello')).toThrow(
      'No agent of the session is called Nobody.'
    )
    expect(room.roomState().entries).toEqual([])
  })

  it('keeps what an agent wrote in a turn that ended, and nothing of a turn without words', () => {
    const { room } = open()

    expect(room.messagesAfterAgentTurn('Builder', { outcome: 'done' }, 'Done: a.ts')).toEqual([])
    room.messagesAfterAgentTurn('Checker', { outcome: 'failed', error: 'No network.' }, '')

    expect(room.roomState().entries).toEqual([
      { kind: 'agent', by: 'Builder', text: 'Done: a.ts', time: TIME }
    ])
    expect(room.messagesAfterEveryAgentTurn()).toEqual([])
  })
})

describe('Free: what_you_doing', () => {
  it('shows what another agent is at, from what the app sees', () => {
    const { room, work } = open()
    work.Checker = { working: true, lastMessage: 'Review a.ts', lastReply: 'Reading a.ts' }

    const answer = callTool(room, 'Builder', 'what_you_doing', { agent: 'checker' })

    expect(answer.failed).toBeUndefined()
    expect(answer.text).toContain('the agent was not asked and does not know you looked')
    expect(answer.text).toContain('Checker is in a turn now: it works on the message below.')
    expect(answer.text).toContain('<message>\nReview a.ts\n</message>')
    expect(answer.text).toContain('What it wrote so far:\n<reply>\nReading a.ts\n</reply>')
    expect(answer.text).not.toContain('Helper')
  })

  it('shows every other agent when none is named', () => {
    const { room, work } = open()
    work.Checker = { working: false, lastMessage: 'Review a.ts', lastReply: '' }

    const { text } = callTool(room, 'Builder', 'what_you_doing')

    expect(text).toContain('Checker is in no turn now: it waits for a message.')
    expect(text).toContain('What it wrote in that turn:\n<reply>\n(nothing)\n</reply>')
    expect(text).toContain(
      'Helper is in no turn now: it waits for a message.\nIt got no message yet.'
    )
    expect(text).not.toContain('Builder is')
  })

  it('cuts what is too long to show', () => {
    const { room, work } = open()
    work.Checker = { working: false, lastMessage: 'x'.repeat(MAX_SHOWN_LENGTH + 5), lastReply: '' }

    const { text } = callTool(room, 'Builder', 'what_you_doing', { agent: 'Checker' })

    expect(text).toContain(`${'x'.repeat(MAX_SHOWN_LENGTH)}\n[… cut here]`)
    expect(text).not.toContain('x'.repeat(MAX_SHOWN_LENGTH + 1))
  })

  it('refuses a name that is no other agent of the session', () => {
    const { room } = open()

    for (const agent of ['Nobody', 'Builder']) {
      const answer = callTool(room, 'Builder', 'what_you_doing', { agent })
      expect(answer.failed).toBe(true)
      expect(answer.text).toBe(
        `No other agent of the session is called "${agent}". The other agents: Checker, Helper.`
      )
    }
  })
})

describe('Free: ask_for_help', () => {
  /** Builder asks Checker and ends its turn: the request waits for the user. */
  function ask(room: Free, text = 'Review a.ts'): void {
    expect(
      callTool(room, 'Builder', 'ask_for_help', { agent: 'Checker', request: text }).text
    ).toContain('Taken. The user sees the request once your turn is over')
    room.messagesAfterAgentTurn('Builder', { outcome: 'done' }, 'I asked Checker.')
  }

  it('shows the request to the user only once the turn of the agent is over', () => {
    const { room } = open()

    callTool(room, 'Builder', 'ask_for_help', { agent: 'Checker', request: 'Review a.ts' })
    // A later request to the same agent in the turn takes the place of the earlier one.
    callTool(room, 'Builder', 'ask_for_help', { agent: 'Checker', request: ' Review b.ts ' })
    callTool(room, 'Builder', 'ask_for_help', { agent: 'Helper', request: 'Run the tests' })
    expect(room.roomState().helpRequests).toEqual([])

    // However the turn ended.
    expect(room.messagesAfterAgentTurn('Builder', { outcome: 'stopped' }, '')).toEqual([])

    expect(room.roomState().helpRequests).toEqual([
      { id: 'h1', from: 'Builder', to: 'Checker', text: 'Review b.ts' },
      { id: 'h2', from: 'Builder', to: 'Helper', text: 'Run the tests' }
    ])
  })

  it('refuses a request without an agent of the session, without words, or while one waits', () => {
    const { room } = open()

    const nobody = callTool(room, 'Builder', 'ask_for_help', { agent: 'Builder', request: 'Help' })
    expect(nobody.failed).toBe(true)
    expect(nobody.text).toContain('no other agent of the session is called "Builder"')
    const empty = callTool(room, 'Builder', 'ask_for_help', { agent: 'Checker', request: ' ' })
    expect(empty).toEqual({
      text: 'The request is empty: say what you need from the other agent.',
      failed: true
    })
    ask(room)
    const again = callTool(room, 'Builder', 'ask_for_help', { agent: 'Checker', request: 'More' })
    expect(again.failed).toBe(true)
    expect(again.text).toContain('Your earlier request to Checker still waits')
    // Another agent can still be asked.
    expect(
      callTool(room, 'Builder', 'ask_for_help', { agent: 'Helper', request: 'More' }).failed
    ).toBeUndefined()
  })

  it('passes the request on when the user says so, and brings the answer back', () => {
    const { room } = open()
    ask(room)

    const [passed] = room.messagesAfterHelpAnswer('h1', true)

    expect(passed.agent).toBe('Checker')
    expect(passed.text).toContain('[Help request of Builder, passed on by the user]')
    expect(passed.text).toContain('Builder asks for your help:\n\nReview a.ts')
    expect(passed.text).toContain('Your whole reply goes back to Builder')
    expect(room.roomState().helpRequests).toEqual([
      { id: 'h1', from: 'Builder', to: 'Checker', text: 'Review a.ts', passedOn: true }
    ])
    // It cannot be answered twice.
    expect(() => room.messagesAfterHelpAnswer('h1', false)).toThrow(
      'This help request does not wait any more.'
    )

    const back = room.messagesAfterAgentTurn('Checker', { outcome: 'done' }, 'It is fine.')

    expect(back).toEqual([
      {
        agent: 'Builder',
        text: '[Answer to your help request to Checker]\n\nYou asked:\nReview a.ts\n\nChecker answered:\nIt is fine.'
      }
    ])
    expect(room.roomState().helpRequests).toEqual([])
    // A later turn of the agent that helped is no answer to a request.
    expect(room.messagesAfterAgentTurn('Checker', { outcome: 'done' }, 'Hello')).toEqual([])
  })

  it('waits until the agent that asked is in no turn before it brings the answer', () => {
    const { room, work } = open()
    ask(room)
    room.messagesAfterHelpAnswer('h1', true)
    work.Builder.working = true

    expect(room.messagesAfterAgentTurn('Checker', { outcome: 'done' }, 'It is fine.')).toEqual([])

    // Its own turn ends: now it is told, whatever the side of the CLIs still says.
    const [back] = room.messagesAfterAgentTurn('Builder', { outcome: 'done' }, 'Done.')
    expect(back.agent).toBe('Builder')
    expect(back.text).toContain('Checker answered:\nIt is fine.')
    expect(room.messagesAfterAgentTurn('Builder', { outcome: 'done' }, 'Thanks.')).toEqual([])
  })

  it('tells the agent that asked when the other could not answer', () => {
    const { room } = open()
    ask(room)
    room.messagesAfterHelpAnswer('h1', true)
    const [failed] = room.messagesAfterAgentTurn(
      'Checker',
      { outcome: 'failed', error: 'No network.' },
      ''
    )
    expect(failed.text).toBe(
      '[No answer to your help request to Checker]\n\nYou asked:\nReview a.ts\n\nChecker could not answer: No network. Go on without it, or tell the user what you need.'
    )

    ask(room, 'Again')
    room.messagesAfterHelpAnswer('h2', true)
    const [stopped] = room.messagesAfterAgentTurn('Checker', { outcome: 'stopped' }, '')
    expect(stopped.text).toContain('Checker was stopped before it answered. Go on without it')
  })

  it('tells the agent that asked when the user declines', () => {
    const { room } = open()
    ask(room)

    const [declined] = room.messagesAfterHelpAnswer('h1', false)

    expect(declined).toEqual({
      agent: 'Builder',
      text: '[No answer to your help request to Checker]\n\nYou asked:\nReview a.ts\n\nThe user did not pass your request on. Go on without it, or tell the user what you need.'
    })
    expect(room.roomState().helpRequests).toEqual([])
  })

  it('does not pass a request on to an agent that is in a turn', () => {
    const { room, work } = open()
    ask(room)
    work.Checker.working = true

    expect(() => room.messagesAfterHelpAnswer('h1', true)).toThrow(
      'Checker is in a turn: wait until it has ended, then pass the request on.'
    )
    expect(room.roomState().helpRequests[0].passedOn).toBeUndefined()
  })

  it('lets the user pass a request on again in a kept session opened again', () => {
    const { room, board } = open()
    ask(room)
    room.messagesAfterHelpAnswer('h1', true)
    const kept = room.roomState()

    const again = new Free({
      agents: BRIEF.agents.map((agent) => agent.name),
      whiteboard: board,
      readAgentWork: () => ({ working: false, lastMessage: '', lastReply: '' }),
      kept
    })

    expect(again.roomState().entries).toEqual(kept.entries)
    expect(again.roomState().helpRequests).toEqual([
      { id: 'h1', from: 'Builder', to: 'Checker', text: 'Review a.ts' }
    ])
    expect(again.messagesAfterHelpAnswer('h1', true)[0].agent).toBe('Checker')
  })
})

describe('Free: the whiteboard', () => {
  it('writes the notes of an agent once its turn is over, each of them', () => {
    const { room, board } = open()

    expect(callTool(room, 'Builder', 'write_note', { text: ' I own a.ts ' }).text).toBe(
      'Taken. The note is on the whiteboard once your turn is over.'
    )
    callTool(room, 'Builder', 'write_note', { text: 'Tests run with npm test' })
    expect(board.readNotes()).toEqual([])

    room.messagesAfterAgentTurn('Builder', { outcome: 'done' }, 'Noted.')

    expect(room.roomState().notes).toEqual([
      { number: 1, by: 'Builder', text: 'I own a.ts' },
      { number: 2, by: 'Builder', text: 'Tests run with npm test' }
    ])
    expect(callTool(room, 'Checker', 'read_whiteboard').text).toBe(
      '# Whiteboard\n\n## Notes\n\nN1. By Builder: I own a.ts\n\nN2. By Builder: Tests run with npm test'
    )
  })

  it('refuses a note that is empty or too long', () => {
    const { room } = open()

    expect(callTool(room, 'Builder', 'write_note', { text: '  ' })).toEqual({
      text: 'The note is empty: write what the others should read.',
      failed: true
    })
    expect(callTool(room, 'Builder', 'write_note', { text: 'x'.repeat(2001) })).toEqual({
      text: 'The note is too long: write 2000 characters at most.',
      failed: true
    })
  })

  it('tells every agent to read the whiteboard when the user writes a note, and reminds once', () => {
    const { room, changes } = open()

    const told = room.messagesAfterUserNote(' Use pnpm ')

    expect(room.roomState().notes).toEqual([{ number: 1, by: 'You', text: 'Use pnpm' }])
    expect(changes.count).toBe(1)
    expect(told.map((message) => message.agent)).toEqual(['Builder', 'Checker', 'Helper'])
    expect(told[0].text).toBe(
      '[Whiteboard changed by the user]\n\nThe user wrote a note on the whiteboard:\nN1. Use pnpm\n\nCall `read_whiteboard` on the `aivengers` server and read the whole whiteboard, then reply with one short line saying that you read it. This message asks for nothing else: start no work because of it alone.'
    )
    expect(told[0].expects!.reminder).toBe(
      'You ended your turn without reading the whiteboard again. The user changed what is on it. Call `read_whiteboard` on the `aivengers` server now, then reply with one short line.'
    )
    // Each agent owes its own reading.
    expect(told[0].expects!.hasAgentAnswered()).toBe(false)
    callTool(room, 'Builder', 'read_whiteboard')
    expect(told[0].expects!.hasAgentAnswered()).toBe(true)
    expect(told[1].expects!.hasAgentAnswered()).toBe(false)
  })

  it('asks anew for each change, and no more for the one before', () => {
    const { room } = open()
    const [first] = room.messagesAfterUserNote('Use pnpm')
    callTool(room, 'Builder', 'read_whiteboard')

    const [second] = room.messagesAfterNoteRemoval(1)

    expect(room.roomState().notes).toEqual([])
    expect(second.text).toContain(
      'The user removed a note from the whiteboard; what it said holds no more:\nN1. By You: Use pnpm'
    )
    // Who read the whiteboard before has not read this change.
    expect(second.expects!.hasAgentAnswered()).toBe(false)
    expect(first.expects!.hasAgentAnswered()).toBe(true)
    expect(() => room.messagesAfterNoteRemoval(1)).toThrow('This note is not on the whiteboard.')
    expect(() => room.messagesAfterUserNote(' ')).toThrow('The note is empty')
  })

  it('tells an agent that is in a turn once its turn is over, all changes in one message', () => {
    const { room, work } = open()
    work.Checker.working = true

    const first = room.messagesAfterUserNote('Use pnpm')
    work.Builder.working = true
    work.Helper.working = true
    expect(room.messagesAfterUserNote('No new dependency')).toEqual([])

    expect(first.map((message) => message.agent)).toEqual(['Builder', 'Helper'])
    const [late] = room.messagesAfterAgentTurn('Checker', { outcome: 'done' }, 'Done.')
    expect(late.agent).toBe('Checker')
    expect(late.text).toContain('N1. Use pnpm')
    expect(late.text).toContain('N2. No new dependency')
    expect(late.expects!.hasAgentAnswered()).toBe(false)
    callTool(room, 'Checker', 'read_whiteboard')
    expect(late.expects!.hasAgentAnswered()).toBe(true)
    // An agent that was told of the first change is told of the second after its turn.
    const [next] = room.messagesAfterAgentTurn('Builder', { outcome: 'done' }, 'I read it.')
    expect(next.text).not.toContain('N1. Use pnpm')
    expect(next.text).toContain('N2. No new dependency')
  })

  it('does not tell the agents of a note another agent wrote', () => {
    const { room } = open()
    callTool(room, 'Builder', 'write_note', { text: 'I own a.ts' })

    expect(room.messagesAfterAgentTurn('Builder', { outcome: 'done' }, 'Noted.')).toEqual([])
  })
})
