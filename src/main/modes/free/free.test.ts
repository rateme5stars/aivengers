import { describe, expect, it } from 'vitest'
import type { AgentWork } from '../../session/live'
import { Whiteboard } from '../../whiteboard/whiteboard'
import type { ToolAnswer } from '../../tools/server'
import type { AgentMessage, SessionBrief } from '../mode'
import { Free, MAX_SHOWN_LENGTH } from './free'

const BRIEF: SessionBrief = {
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
  /** The messages the room handed over to be sent, between the moments it is asked. */
  sent: AgentMessage[]
} {
  const board = new Whiteboard()
  const work: Record<string, AgentWork> = Object.fromEntries(
    names.map((name) => [
      name,
      { working: false, lastMessage: '', lastReply: '', hasConversation: true }
    ])
  )
  const room = new Free({
    agents: names,
    whiteboard: board,
    readAgentWork: (agent) => work[agent],
    now: () => new Date(TIME)
  })
  const changes = { count: 0 }
  room.listenToChanges(() => (changes.count += 1))
  const sent: AgentMessage[] = []
  room.listenToMessages((messages) => sent.push(...messages))
  return { room, board, work, changes, sent }
}

function callTool(
  room: Free,
  agent: string,
  tool: string,
  input: Record<string, unknown> = {}
): ToolAnswer {
  const answer = askTool(room, agent, tool, input)
  if (answer instanceof Promise) throw new Error(`${tool} did not answer at once.`)
  return answer
}

/** Calls a tool that may answer later. */
function askTool(
  room: Free,
  agent: string,
  tool: string,
  input: Record<string, unknown> = {}
): ToolAnswer | Promise<ToolAnswer> {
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
    for (const tool of ['what_you_doing', 'read_whiteboard', 'write_note']) {
      expect(first.text).toContain(`\`${tool}\``)
    }
    expect(first.expects).toBeUndefined()
    // What only one agent is told comes with its own message.
    expect(second.text).toContain('You check.')
    expect(first.text).not.toContain('You check.')
  })

  it('gives every agent what the user wrote and gave for all', () => {
    const { room } = open()

    const messages = room.messagesAtStart({
      ...BRIEF,
      sharedContext: 'We sell tea.',
      sharedFiles: ['/d/s/uploads/shared/mockup.png']
    })

    for (const message of messages) {
      expect(message.text).toContain('From the user, for every agent of the session:\nWe sell tea.')
      expect(message.text).toContain('- /d/s/uploads/shared/mockup.png')
    }
    // What is for all comes before what is for one alone.
    const second = messages[1].text
    expect(second.indexOf('We sell tea.')).toBeLessThan(second.indexOf('You check.'))
  })

  it('tells an agent that is alone that it is, and gives it the whiteboard only', () => {
    const { room } = open(['Builder'])

    const [only] = room.messagesAtStart({ agents: [BRIEF.agents[0]] })

    expect(only.text).toContain('You are Builder.')
    expect(only.text).toContain('You are the only agent of the session.')
    expect(only.text).not.toContain('one of')
    expect(only.text).not.toContain('what_you_doing')
    // It has the tool that asks another all the same: it may get company later.
    expect(room.toolsFor('Builder').map((tool) => tool.name)).toEqual([
      'what_you_doing',
      'read_whiteboard',
      'write_note',
      'read_room'
    ])
    expect(callTool(room, 'Builder', 'what_you_doing', { agent: 'Checker' })).toEqual({
      text: 'You are the only agent of the session now: there is nobody to ask.',
      failed: true
    })
  })

  it('names one other agent in the singular', () => {
    const { room } = open(['Builder', 'Checker'])

    const [first] = room.messagesAtStart({ agents: BRIEF.agents.slice(0, 2) })

    expect(first.text).toContain('one of 2 agents')
    expect(first.text).toContain('The other agent:\n- Checker (Codex)')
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
      {
        kind: 'user',
        to: ['Builder', 'Checker', 'Helper'],
        text: 'Add a test.',
        time: TIME,
        everyone: true
      },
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
      { kind: 'agent', by: 'Builder', text: 'Done: a.ts', time: TIME },
      { kind: 'failed', by: 'Checker', text: 'No network.', time: TIME }
    ])
  })

  it('says in the room that a turn failed, with why, after what the agent wrote before', () => {
    const { room } = open()

    room.messagesAfterAgentTurn('Builder', { outcome: 'failed', error: 'It broke.' }, 'I start.')
    room.messagesAfterAgentTurn('Checker', { outcome: 'failed' }, '')
    // A turn the user stopped is no failure.
    room.messagesAfterAgentTurn('Builder', { outcome: 'stopped' }, '')

    expect(room.roomState().entries).toEqual([
      { kind: 'agent', by: 'Builder', text: 'I start.', time: TIME },
      { kind: 'failed', by: 'Builder', text: 'It broke.', time: TIME },
      { kind: 'failed', by: 'Checker', text: 'Its turn failed.', time: TIME }
    ])
  })
})

describe('Free: what_you_doing', () => {
  const ASK = { agent: 'checker', question: ' Which files do you change? ' }

  it('asks the other agent at once, and answers with what it wrote when its turn ended', async () => {
    const { room, sent, changes } = open()

    const answer = askTool(room, 'Builder', 'what_you_doing', ASK)

    // The question shows in the room and goes to the other agent, in the turn of the one that asks.
    expect(answer).toBeInstanceOf(Promise)
    expect(room.roomState().entries).toEqual([
      {
        kind: 'question',
        by: 'Builder',
        to: 'Checker',
        text: 'Which files do you change?',
        time: TIME
      }
    ])
    expect(changes.count).toBe(1)
    expect(sent.map((message) => message.agent)).toEqual(['Checker'])
    expect(sent[0].text).toContain('[Question of Builder, an agent of the session]')
    expect(sent[0].text).toContain('Which files do you change?')
    expect(sent[0].text).toContain('Your whole reply goes back to Builder')
    expect(sent[0].expects).toBeUndefined()

    expect(room.messagesAfterAgentTurn('Checker', { outcome: 'done' }, 'Only a.ts.')).toEqual([])

    expect(await answer).toEqual({ text: 'Checker answered:\n<reply>\nOnly a.ts.\n</reply>' })
    // The answer is in the room as what the other agent wrote.
    expect(room.roomState().entries.at(-1)).toEqual({
      kind: 'agent',
      by: 'Checker',
      text: 'Only a.ts.',
      time: TIME
    })
  })

  it('says so when the other agent wrote nothing, was stopped, or failed', async () => {
    const { room } = open()

    const silent = askTool(room, 'Builder', 'what_you_doing', ASK)
    room.messagesAfterAgentTurn('Checker', { outcome: 'done' }, ' ')
    expect((await silent).text).toContain('<reply>\n(it wrote nothing)\n</reply>')

    const stopped = askTool(room, 'Builder', 'what_you_doing', ASK)
    room.messagesAfterAgentTurn('Checker', { outcome: 'stopped' }, '')
    expect(await stopped).toEqual({
      text: 'Checker was stopped before it answered. Go on without its answer.',
      failed: true
    })

    const failed = askTool(room, 'Builder', 'what_you_doing', ASK)
    room.messagesAfterAgentTurn('Checker', { outcome: 'failed', error: 'No credit left.' }, '')
    expect(await failed).toEqual({
      text: 'Checker could not answer: No credit left. Go on without its answer.',
      failed: true
    })
  })

  it('does not ask an agent that is in a turn: it shows what the app sees of its work', () => {
    const { room, work, sent } = open()
    work.Checker = {
      working: true,
      lastMessage: 'Review a.ts',
      lastReply: 'Reading a.ts',
      hasConversation: true
    }

    const answer = callTool(room, 'Builder', 'what_you_doing', ASK)

    expect(answer.failed).toBeUndefined()
    expect(answer.text).toContain('Checker is in a turn now, so it was not asked.')
    expect(answer.text).toContain('<message>\nReview a.ts\n</message>')
    expect(answer.text).toContain('What it wrote so far:\n<reply>\nReading a.ts\n</reply>')
    expect(sent).toEqual([])
    expect(room.roomState().entries).toEqual([])
  })

  it('does not ask an agent that answers a question already, so two agents never wait for each other', () => {
    const { room, sent } = open()
    void askTool(room, 'Builder', 'what_you_doing', ASK)

    // Another agent asks the same one, and the one that was asked asks back.
    const second = callTool(room, 'Helper', 'what_you_doing', ASK)

    expect(second.text).toContain('Checker is in a turn now, so it was not asked.')
    expect(sent).toHaveLength(1)
  })

  it('cuts what is too long to show', async () => {
    const { room, work } = open()
    work.Checker = {
      working: true,
      lastMessage: 'x'.repeat(MAX_SHOWN_LENGTH + 5),
      lastReply: '',
      hasConversation: true
    }

    const { text } = callTool(room, 'Builder', 'what_you_doing', ASK)

    expect(text).toContain(`${'x'.repeat(MAX_SHOWN_LENGTH)}\n[… cut here]`)
    expect(text).not.toContain('x'.repeat(MAX_SHOWN_LENGTH + 1))

    const answer = askTool(room, 'Builder', 'what_you_doing', { ...ASK, agent: 'Helper' })
    room.messagesAfterAgentTurn('Helper', { outcome: 'done' }, 'y'.repeat(MAX_SHOWN_LENGTH + 5))
    expect((await answer).text).toContain(`${'y'.repeat(MAX_SHOWN_LENGTH)}\n[… cut here]`)
  })

  it('refuses a call without an agent of the session, or without a question', () => {
    const { room, sent } = open()

    for (const agent of ['Nobody', 'Builder']) {
      const answer = callTool(room, 'Builder', 'what_you_doing', { ...ASK, agent })
      expect(answer.failed).toBe(true)
      expect(answer.text).toBe(
        `Name the agent you ask: no other agent of the session is called "${agent}". The other agents: Checker, Helper.`
      )
    }
    expect(
      callTool(room, 'Builder', 'what_you_doing', { agent: 'Checker', question: ' ' })
    ).toEqual({
      text: 'The question is empty: say what you want to know.',
      failed: true
    })
    expect(sent).toEqual([])
  })
})

describe('Free: the whiteboard', () => {
  it('writes the notes of an agent once its turn is over, each of them', () => {
    const { room, board } = open()

    expect(callTool(room, 'Builder', 'write_note', { text: ' I own a.ts ' }).text).toBe(
      'Taken. The note is on the whiteboard once your turn is over, and every other agent is sent it then.'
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

  it('sends every agent the note the user wrote, and asks for no reading', () => {
    const { room, changes } = open()

    const told = room.messagesAfterUserNote(' Use pnpm ')

    expect(room.roomState().notes).toEqual([{ number: 1, by: 'You', text: 'Use pnpm' }])
    expect(changes.count).toBe(1)
    expect(told.map((message) => message.agent)).toEqual(['Builder', 'Checker', 'Helper'])
    expect(told[0].text).toBe(
      '[Whiteboard changed by the user]\n\nThe user wrote a note on the whiteboard:\nN1. Use pnpm\n\nKeep it in mind in what you do next. This message asks for nothing else: start no work and write no note because of it alone. Reply with one short line saying that you read it.'
    )
    // Nothing is owed, so nobody is reminded.
    expect(told.every((message) => message.expects === undefined)).toBe(true)
  })

  it('sends every agent the note the user removed', () => {
    const { room } = open()
    room.messagesAfterUserNote('Use pnpm')

    const [told] = room.messagesAfterNoteRemoval(1)

    expect(room.roomState().notes).toEqual([])
    expect(told.text).toContain(
      'The user removed a note from the whiteboard; what it said holds no more:\nN1. By You: Use pnpm'
    )
    expect(told.text).not.toContain('read_whiteboard')
    expect(told.expects).toBeUndefined()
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
    // An agent that was told of the first change is told of the second after its turn.
    const [next] = room.messagesAfterAgentTurn('Builder', { outcome: 'done' }, 'I read it.')
    expect(next.text).not.toContain('N1. Use pnpm')
    expect(next.text).toContain('N2. No new dependency')
  })

  it('sends the note of an agent to every other agent once its turn is over, and asks for no reading', () => {
    const { room, work } = open()
    callTool(room, 'Builder', 'write_note', { text: 'I own a.ts' })
    callTool(room, 'Builder', 'write_note', { text: 'Tests run with npm test' })
    work.Helper.working = true

    const told = room.messagesAfterAgentTurn('Builder', { outcome: 'done' }, 'Noted.')

    // The one that wrote is not told; one in a turn is told when its turn is over.
    expect(told.map((message) => message.agent)).toEqual(['Checker'])
    expect(told[0].text).toContain('[Note added to the whiteboard by Builder]')
    expect(told[0].text).toContain('N1. I own a.ts')
    // Both notes of the turn come in one message.
    expect(told[0].text).toContain('N2. Tests run with npm test')
    expect(told[0].text).not.toContain('read_whiteboard')
    // Nothing is owed, so nobody is reminded.
    expect(told[0].expects).toBeUndefined()

    const later = room.messagesAfterAgentTurn('Helper', { outcome: 'done' }, 'Done.')
    expect(later.map((message) => message.agent)).toEqual(['Helper'])
    expect(later[0].text).toContain('N1. I own a.ts')
  })

  it('sends no note of a turn that wrote none, and none to an agent that is alone', () => {
    const { room } = open()
    expect(room.messagesAfterAgentTurn('Builder', { outcome: 'done' }, 'Done.')).toEqual([])

    const alone = open(['Solo'])
    callTool(alone.room, 'Solo', 'write_note', { text: 'I own a.ts' })
    expect(alone.room.messagesAfterAgentTurn('Solo', { outcome: 'done' }, 'Noted.')).toEqual([])
    expect(alone.room.roomState().notes).toHaveLength(1)
  })
})
