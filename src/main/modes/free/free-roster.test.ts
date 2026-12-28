import { describe, expect, it, vi } from 'vitest'
import { Roster } from '../../roster/roster'
import type { AgentWork } from '../../session/live'
import { Whiteboard } from '../../whiteboard/whiteboard'
import type { ToolAnswer } from '../../tools/server'
import type { AgentMessage, SessionBrief } from '../mode'
import { Free } from './free'

const TIME = '2026-12-26T10:00:00.000Z'
const DONE = { outcome: 'done' } as const
const FAILED = { outcome: 'failed', error: 'The CLI died.' } as const

/** A room with a roster, played by the test: what each agent is at is what the test says. */
function open(names = ['Builder', 'Checker', 'Helper']): {
  room: Free
  roster: Roster
  board: Whiteboard
  brief: SessionBrief
  work: Record<string, AgentWork>
  released: string[]
  /** Takes an agent into the brief and the work, as the app does before the room is told. */
  list: (name: string, cli?: string) => void
  textFor: (messages: AgentMessage[], agent: string) => string
} {
  const board = new Whiteboard()
  const idle = (): AgentWork => ({
    working: false,
    lastMessage: 'x',
    lastReply: '',
    hasConversation: true
  })
  const work: Record<string, AgentWork> = Object.fromEntries(names.map((name) => [name, idle()]))
  const brief: SessionBrief = {
    agents: names.map((name) => ({ name, cli: 'Codex' })),
    sharedContext: 'We build a shop.'
  }
  brief.agents[0].privateContext = 'You own the cart.'
  brief.agents[0].privateFiles = ['/data/cart.md']
  const roster = new Roster(names)
  const released: string[] = []
  const room = new Free({
    agents: names,
    whiteboard: board,
    readAgentWork: (agent) => work[agent],
    roster,
    readBrief: () => brief,
    releaseAgent: (agent) => released.push(agent),
    startedAt: '2026-12-26T09:00:00.000Z',
    now: () => new Date(TIME)
  })
  return {
    room,
    roster,
    board,
    brief,
    work,
    released,
    list: (name, cli = 'Grok') => {
      brief.agents.push({ name, cli })
      work[name] = idle()
    },
    textFor: (messages, agent) => {
      const found = messages.filter((message) => message.agent === agent)
      if (found.length !== 1) {
        throw new Error(`${found.length} messages for ${agent}: ${JSON.stringify(messages)}`)
      }
      return found[0].text
    }
  }
}

function callTool(room: Free, agent: string, tool: string, input = {}): ToolAnswer {
  const found = room.toolsFor(agent).find((one) => one.name === tool)!
  const answer = found.call(input)
  if (answer instanceof Promise) throw new Error(`${tool} did not answer at once.`)
  return answer
}

const events = (room: Free): string[] =>
  room.roomState().entries.flatMap((entry) => (entry.kind === 'event' ? [entry.text] : []))

describe('Free: an agent whose turn failed', () => {
  it('is away: the others are told once, and it gets no message by itself', () => {
    const { room, roster, textFor } = open()

    const told = room.messagesAfterAgentTurn('Builder', FAILED, 'half a rep')

    expect(roster.readMember('Builder')).toMatchObject({
      presence: 'away',
      error: 'The CLI died.',
      since: TIME
    })
    expect(told.map((message) => message.agent)).toEqual(['Checker', 'Helper'])
    expect(textFor(told, 'Checker')).toBe(
      [
        '[News of the session]',
        '',
        '- Builder is away: its last turn failed.',
        '',
        'Keep it in mind in what you do next. This message asks for nothing else: start no work because of it alone. Reply with one short line saying that you read it.'
      ].join('\n')
    )
    // A note of the user goes to those that are there only.
    const afterNote = room.messagesAfterUserNote('Use pnpm.')
    expect(afterNote.map((message) => message.agent)).toEqual(['Checker', 'Helper'])
    // It fails again: nobody is told twice, and it is away since the first time.
    expect(room.messagesAfterAgentTurn('Builder', { outcome: 'failed' }, '')).toEqual([])
  })

  it('cannot be asked: the agent that asks is told at once', () => {
    const { room } = open()
    room.messagesAfterAgentTurn('Builder', FAILED, '')

    const answer = callTool(room, 'Checker', 'what_you_doing', {
      agent: 'Builder',
      question: 'Where are you?'
    })

    expect(answer).toEqual({
      text: 'Builder is away: its last turn failed. It cannot be asked until it is back. Go on without its answer.',
      failed: true
    })
  })

  it('reads what it missed with its next message, and is back when that turn is done', () => {
    const { room, roster, textFor } = open()
    room.messagesAfterAgentTurn('Builder', FAILED, '')
    room.messagesAfterUserNote('Use pnpm.')
    callTool(room, 'Checker', 'write_note', { text: 'The API is on port 3000.' })
    room.messagesAfterAgentTurn('Checker', DONE, 'I checked.')

    // A message for everyone goes to it too: that is how it comes back.
    const sent = room.messagesAfterRoomMessage(['Builder', 'Checker', 'Helper'], 'Go on.')
    const text = textFor(sent, 'Builder')

    expect(text).toContain('[You are back after a failed turn]')
    expect(text).toContain('Your last turn failed at 2026-12-26 10:00 UTC (The CLI died.).')
    expect(text).toContain('- The user wrote a note on the whiteboard: N1. Use pnpm.')
    expect(text).toContain('- Checker wrote a note on the whiteboard: N2. The API is on port 3000.')
    expect(text).toContain('Nobody took over the work of your failed turn.')
    expect(text.endsWith('[From the user, to every agent of the session]\n\nGo on.')).toBe(true)
    expect(textFor(sent, 'Checker')).toBe(
      '[From the user, to every agent of the session]\n\nGo on.'
    )

    const after = room.messagesAfterAgentTurn('Builder', DONE, 'Back.')

    expect(roster.readMember('Builder')).toEqual({ presence: 'present' })
    expect(textFor(after, 'Checker')).toContain('- Builder is back.')
  })

  it('keeps what it missed when the turn that carried it fails too', () => {
    const { room, textFor } = open()
    room.messagesAfterAgentTurn('Builder', FAILED, '')
    room.messagesAfterUserNote('Use pnpm.')
    room.messagesAfterRoomMessage(['Builder'], 'Go on.')
    room.messagesAfterAgentTurn('Builder', FAILED, '')

    const text = textFor(room.messagesAfterRoomMessage(['Builder'], 'Again.'), 'Builder')

    expect(text).toContain('N1. Use pnpm.')
  })

  it('is told all again when its conversation is lost', () => {
    const { room, work, textFor } = open()
    room.messagesAfterRoomMessage(['Builder'], 'Build the cart.')
    room.messagesAfterAgentTurn('Builder', FAILED, '')
    work.Builder = { ...work.Builder, hasConversation: false }

    const text = textFor(room.messagesAfterRoomMessage(['Builder'], 'Go on.'), 'Builder')

    expect(text).toContain('[You start again after a failed turn]')
    expect(text).toContain('You are Builder, one of 3 agents')
    expect(text).toContain('We build a shop.')
    expect(text).toContain('You own the cart.')
    expect(text).toContain('<messages>\nBuild the cart.\n</messages>')
  })

  it('is told all again when its CLI started a new conversation in a turn', () => {
    const { room, textFor } = open()
    room.messagesAfterRoomMessage(['Builder'], 'Build the cart.')

    const after = room.messagesAfterAgentTurn(
      'Builder',
      { outcome: 'done', newConversation: true },
      'Who am I?'
    )

    const text = textFor(after, 'Builder')
    expect(text).toContain('[Your conversation started again]')
    expect(text).toContain('You are Builder, one of 3 agents')
    expect(text).toContain('<messages>\nBuild the cart.\n</messages>')
  })

  it('hands its work over when the user says so, and tells it when it is back', () => {
    const { room, roster, work, textFor } = open()
    room.messagesAfterRoomMessage(['Builder'], 'Build the cart.')
    work.Builder = { ...work.Builder, lastMessage: 'Build the cart.', lastReply: 'I wrote cart.ts' }
    room.messagesAfterAgentTurn('Builder', FAILED, 'I wrote cart.ts')

    const handed = room.messagesAfterHandover('Builder', 'Checker')

    const text = textFor(handed, 'Checker')
    expect(text).toContain('[Work handed over from Builder]')
    expect(text).toContain(
      'Builder is away: its last turn failed (The CLI died.). It may come back later.'
    )
    expect(text).toContain('<messages>\nBuild the cart.\n</messages>')
    expect(text).toContain('<work>\nI wrote cart.ts\n</work>')
    expect(text).toContain('<private>\nYou own the cart.\n</private>')
    expect(text).toContain('- /data/cart.md')
    expect(textFor(handed, 'Helper')).toContain('- The work of Builder went to Checker for now.')
    expect(events(room)).toContain('The work of Builder was handed over to Checker.')
    expect(() => room.messagesAfterHandover('Builder', 'Helper')).toThrow('already')

    room.messagesAfterAgentTurn('Checker', DONE, 'The cart is done: cart.ts')
    expect(roster.listOwedHandovers('Checker')).toEqual([])
    const back = textFor(room.messagesAfterRoomMessage(['Builder'], 'You are back?'), 'Builder')

    expect(back).toContain('- The user handed your work over to Checker.')
    expect(back).toContain(
      '- Checker ended a turn on the work handed over from you. Its reply: <reply>The cart is done: cart.ts</reply>'
    )
    expect(back).toContain(
      'The work of your failed turn was handed over to Checker: it is not yours any more'
    )
  })

  it('hands work over again with the next message when the turn that carried it failed', () => {
    const { room, roster, textFor } = open()
    room.messagesAfterAgentTurn('Builder', FAILED, '')
    room.messagesAfterHandover('Builder', 'Checker')
    room.messagesAfterAgentTurn('Checker', FAILED, '')
    expect(roster.listOwedHandovers('Checker')).toHaveLength(1)

    const text = textFor(room.messagesAfterRoomMessage(['Checker'], 'Go on.'), 'Checker')

    expect(text).toContain('[Work handed over from Builder]')
    expect(text).toContain('[You are back after a failed turn]')
    room.messagesAfterAgentTurn('Checker', DONE, 'ok')
    expect(roster.listOwedHandovers('Checker')).toEqual([])
  })

  it('refuses to hand over the work of an agent that is there, or to one that is not', () => {
    const { room } = open()

    expect(() => room.messagesAfterHandover('Builder', 'Checker')).toThrow('is not away')
    room.messagesAfterAgentTurn('Builder', FAILED, '')
    room.messagesAfterAgentTurn('Checker', FAILED, '')
    expect(() => room.messagesAfterHandover('Builder', 'Checker')).toThrow('not there')
  })
})

describe('Free: an agent on a break', () => {
  it('is told nothing, misses what is said to everyone, and reads it when it is called back', () => {
    const { room, roster, textFor } = open()

    const told = room.messagesAfterBreakStart('Helper')

    expect(told.map((message) => message.agent)).toEqual(['Builder', 'Checker'])
    expect(textFor(told, 'Builder')).toContain(
      '- Helper is on a break: it gets no message and cannot be asked until the user calls it back.'
    )
    expect(events(room)).toEqual(['Helper is on a break.'])
    expect(() => room.messagesAfterBreakStart('Helper')).toThrow('already')
    expect(
      callTool(room, 'Builder', 'what_you_doing', { agent: 'Helper', question: 'q' }).text
    ).toBe(
      'Helper is on a break: it cannot be asked until the user calls it back. Go on without its answer.'
    )

    // The window sends a message for everyone to those that do not rest.
    const all = room.messagesAfterRoomMessage(['Builder', 'Checker'], 'Ship it.')
    expect(textFor(all, 'Builder')).toBe(
      '[From the user, to every agent of the session]\n\nShip it.'
    )
    expect(room.roomState().entries.at(-1)).toMatchObject({ kind: 'user', everyone: true })
    room.messagesAfterUserNote('Use pnpm.')

    const back = textFor(room.messagesAfterRoomMessage(['Helper'], 'Come back.'), 'Helper')

    expect(back).toContain('[You are back from a break]')
    expect(back).toContain(
      'The user put you on a break at 2026-12-26 10:00 UTC and calls you back now.'
    )
    expect(back).toContain('- The user told every agent: <message>Ship it.</message>')
    expect(back).toContain('- The user wrote a note on the whiteboard: N1. Use pnpm.')
    expect(back.endsWith('[From the user, to you only]\n\nCome back.')).toBe(true)

    const after = room.messagesAfterAgentTurn('Helper', DONE, 'Here.')
    expect(roster.readMember('Helper')).toEqual({ presence: 'present' })
    expect(textFor(after, 'Builder')).toContain('- Helper is back from its break.')
    expect(events(room).at(-1)).toBe('Helper is back from its break.')
  })

  it('says that nothing happened when nothing did', () => {
    const { room, textFor } = open()
    room.messagesAfterBreakStart('Helper')

    const back = textFor(room.messagesAfterRoomMessage(['Helper'], 'Come back.'), 'Helper')

    expect(back).toContain('Nothing happened in the room meanwhile.')
  })
})

describe('Free: an agent the user adds', () => {
  it('is told of the session and what to read, and the others that it came', () => {
    const { room, roster, list, textFor } = open()
    list('Newbie')

    const sent = room.messagesAfterAddition('Newbie')

    const text = textFor(sent, 'Newbie')
    expect(text).toContain('You are Newbie, one of 4 agents')
    expect(text).toContain('We build a shop.')
    expect(text).toContain('[You join a session that is already running]')
    expect(text).toContain('The other agents have worked here since 2026-12-26 09:00 UTC.')
    expect(text).toContain('- Call `read_whiteboard`')
    expect(text).toContain('- Call `read_room`')
    expect(
      text.endsWith(
        'Then reply with one short line saying that you are ready, and wait for the user.'
      )
    ).toBe(true)
    expect(textFor(sent, 'Builder')).toContain('- Newbie (Grok) joined the session.')
    expect(events(room)).toEqual(['Newbie joined the session.'])
    expect(roster.readMember('Newbie').owesIntro).toBe(true)

    room.messagesAfterAgentTurn('Newbie', DONE, 'Ready.')
    expect(roster.readMember('Newbie')).toEqual({ presence: 'present' })
    expect(() => room.messagesAfterAddition('Newbie')).toThrow('was used')
  })

  it('is told again with its next message when its first turn failed', () => {
    const { room, list, textFor } = open()
    list('Newbie')
    room.messagesAfterAddition('Newbie')
    room.messagesAfterAgentTurn('Newbie', FAILED, '')

    const text = textFor(room.messagesAfterRoomMessage(['Newbie'], 'Hello.'), 'Newbie')

    expect(text).toContain('[You join a session that is already running]')
    expect(text).toContain('Then do what the user asks you below.')
    expect(text).not.toContain('[You are back after a failed turn]')
  })

  it('tells an agent that was alone how a room of several works', () => {
    const { room, list, textFor } = open(['Builder'])
    list('Newbie')

    const text = textFor(room.messagesAfterAddition('Newbie'), 'Builder')

    expect(text).toContain('- Newbie (Grok) joined the session.')
    expect(text).toContain('You are not the only agent of the session any more.')
    expect(text).toContain('`what_you_doing`')
  })

  it('names the standing of the others in its brief', () => {
    const { room, list, textFor } = open()
    room.messagesAfterBreakStart('Helper')
    list('Newbie')

    const text = textFor(room.messagesAfterAddition('Newbie'), 'Newbie')

    expect(text).toContain('- Helper (Codex, on a break)')
  })
})

describe('Free: an agent the user removes', () => {
  it('leaves at once without a handover: its CLI is released and the others are told', () => {
    const { room, roster, released, textFor } = open()

    const told = room.messagesAfterRemoval('Helper')

    expect(roster.readMember('Helper')).toEqual({ presence: 'left' })
    expect(released).toEqual(['Helper'])
    expect(told.map((message) => message.agent)).toEqual(['Builder', 'Checker'])
    expect(textFor(told, 'Builder')).toContain('- Helper left the session for good.')
    expect(events(room)).toEqual(['Helper left the session.'])
    expect(() => room.messagesAfterRoomMessage(['Helper'], 'Hi')).toThrow('left the session')
    expect(
      callTool(room, 'Builder', 'what_you_doing', { agent: 'Helper', question: 'q' }).text
    ).toBe('Helper left the session for good.')
  })

  it('keeps one agent at least', () => {
    const { room } = open(['Builder'])

    expect(() => room.messagesAfterRemoval('Builder')).toThrow('one agent at least')
  })

  it('tells the one that is left that it is alone, and gives it the words of the user as they are', () => {
    const { room, textFor } = open(['Builder', 'Checker'])

    const told = room.messagesAfterRemoval('Checker')

    expect(textFor(told, 'Builder')).toContain('- You are the only agent of the session now.')
    expect(textFor(room.messagesAfterRoomMessage(['Builder'], 'Go.'), 'Builder')).toBe('Go.')
  })

  it('writes the handover in a last turn, and leaves when that turn ended', () => {
    const { room, roster, work, released, textFor } = open()

    const asked = room.messagesAfterRemoval('Builder', 'Checker')

    expect(asked.map((message) => message.agent)).toEqual(['Builder'])
    expect(asked[0].text).toContain('[You leave the session]')
    expect(asked[0].text).toContain(
      'Write the handover for Checker, as your reply and nothing else:'
    )
    // An empty reply is no handover: it is asked again.
    expect(asked[0].expects!.isMet()).toBe(false)
    expect(asked[0].expects!.reminder).toContain('Your reply was empty.')
    work.Builder = { ...work.Builder, lastReply: 'The cart is half done.' }
    expect(asked[0].expects!.isMet()).toBe(true)
    expect(roster.readPresence('Builder')).toBe('present')
    expect(released).toEqual([])
    expect(() => room.messagesAfterRemoval('Builder')).toThrow('on its way out')

    const after = room.messagesAfterAgentTurn('Builder', DONE, 'The cart is half done.')

    expect(roster.readMember('Builder')).toEqual({ presence: 'left', handedTo: 'Checker' })
    expect(released).toEqual(['Builder'])
    const text = textFor(after, 'Checker')
    expect(text).toContain('[Work handed over from Builder]')
    expect(text).toContain(
      'The user took Builder out of the session: it is gone for good and cannot be asked.'
    )
    expect(text).toContain(
      'What Builder wrote for you before it left:\n<handover>\nThe cart is half done.\n</handover>'
    )
    expect(text).toContain('<private>\nYou own the cart.\n</private>')
    // The whole handover says it all: the app adds nothing of its own.
    expect(text).not.toContain('What the app kept')
    expect(textFor(after, 'Helper')).toContain(
      '- Builder left the session for good. Its work went to Checker.'
    )
    expect(
      callTool(room, 'Helper', 'what_you_doing', { agent: 'Builder', question: 'q' }).text
    ).toBe('Builder left the session for good. Its work went to Checker: ask Checker.')
  })

  it('puts the handover together when the last turn failed, after what was written', () => {
    const { room, roster, textFor } = open()
    room.messagesAfterRoomMessage(['Builder'], 'Build the cart.')
    room.messagesAfterAgentTurn('Builder', DONE, 'On it.')
    room.messagesAfterRemoval('Builder', 'Checker')

    const after = room.messagesAfterAgentTurn('Builder', FAILED, 'The cart is')

    expect(roster.readPresence('Builder')).toBe('left')
    const text = textFor(after, 'Checker')
    expect(text).toContain(
      'Builder started to write a handover and failed before it ended. What it wrote:\n<handover>\nThe cart is\n</handover>'
    )
    expect(text).toContain('What the app kept of the work of Builder.')
    expect(text).toContain('<messages>\nBuild the cart.\n</messages>')
  })

  it('puts the handover together at once for an agent that cannot write', () => {
    const { room, roster, textFor } = open()
    room.messagesAfterRoomMessage(['Builder'], 'Build the cart.')
    room.messagesAfterAgentTurn('Builder', FAILED, '')

    const after = room.messagesAfterRemoval('Builder', 'Checker')

    expect(roster.readPresence('Builder')).toBe('left')
    expect(textFor(after, 'Checker')).toContain('What the app kept of the work of Builder.')
  })

  it('refuses a handover to an agent that is not there', () => {
    const { room } = open()
    room.messagesAfterBreakStart('Checker')

    expect(() => room.messagesAfterRemoval('Builder', 'Checker')).toThrow('not there')
  })
})

describe('Free: an agent the user swaps', () => {
  it('starts the new one at once without a handover, and the old one leaves when it is in', () => {
    const { room, roster, list, released, textFor } = open()
    list('Newbie')

    const sent = room.messagesAfterSwap('Helper', 'Newbie', false)

    expect(sent.map((message) => message.agent)).toEqual(['Newbie'])
    expect(sent[0].text).toContain('You are Newbie, one of 4 agents')
    expect(sent[0].text).toContain('[You take the place of Helper]')
    expect(sent[0].text).toContain('None of its work is handed over to you')
    expect(roster.readPresence('Newbie')).toBe('joining')
    expect(roster.readPresence('Helper')).toBe('present')
    expect(() => room.messagesAfterRoomMessage(['Newbie'], 'Hi')).toThrow('not in the session yet')

    const after = room.messagesAfterAgentTurn('Newbie', DONE, 'Ready.')

    expect(roster.readPresence('Newbie')).toBe('present')
    expect(roster.readPresence('Helper')).toBe('left')
    expect(released).toEqual(['Helper'])
    expect(textFor(after, 'Builder')).toContain(
      '- Newbie (Grok) took the place of Helper, which left for good.'
    )
    expect(events(room)).toEqual(['Newbie took the place of Helper, which left the session.'])
  })

  it('has the old one write the handover first, and gives it to the new one', () => {
    const { room, roster, list, textFor } = open()
    list('Newbie')

    const asked = room.messagesAfterSwap('Builder', 'Newbie', true)

    expect(asked.map((message) => message.agent)).toEqual(['Builder'])
    expect(asked[0].text).toContain('and Newbie takes your place')

    const sent = room.messagesAfterAgentTurn('Builder', DONE, 'The cart is half done.')

    const text = textFor(sent, 'Newbie')
    expect(text).toContain('[You take the place of Builder]')
    expect(text).toContain('Its work is yours now.')
    expect(text).toContain('<handover>\nThe cart is half done.\n</handover>')
    expect(text).toContain('<private>\nYou own the cart.\n</private>')
    // The old one stays until the new one is in.
    expect(roster.readPresence('Builder')).toBe('present')

    const after = room.messagesAfterAgentTurn('Newbie', DONE, 'I go on.')

    expect(roster.readMember('Builder')).toEqual({ presence: 'left', handedTo: 'Newbie' })
    expect(textFor(after, 'Checker')).toContain(
      '- Newbie (Grok) took the place of Builder, which left for good. It has the work of Builder.'
    )
  })

  it('keeps the old one, and tells it so, when the new one could not start', () => {
    const { room, roster, list, released, textFor } = open()
    list('Newbie')
    room.messagesAfterSwap('Builder', 'Newbie', true)
    room.messagesAfterAgentTurn('Builder', DONE, 'The cart is half done.')

    const after = room.messagesAfterAgentTurn('Newbie', FAILED, '')

    expect(roster.readPresence('Newbie')).toBe('left')
    expect(roster.readPresence('Builder')).toBe('present')
    expect(released).toEqual(['Newbie'])
    expect(textFor(after, 'Builder')).toContain(
      '- The user did not take you out of the session after all: Newbie could not start. You stay, and your work is still yours.'
    )
    // The others were told nothing, and are told nothing.
    expect(after.map((message) => message.agent)).toEqual(['Builder'])
    expect(events(room)).toEqual([
      'Newbie could not take the place of Builder (The CLI died.): Builder stays.'
    ])
    expect(roster.listLeaves()).toEqual([])
  })

  it('gives the new one what the app kept when the old one cannot write', () => {
    const { room, list } = open()
    room.messagesAfterRoomMessage(['Builder'], 'Build the cart.')
    room.messagesAfterAgentTurn('Builder', FAILED, '')
    list('Newbie')

    const sent = room.messagesAfterSwap('Builder', 'Newbie', true)

    expect(sent.find((message) => message.agent === 'Newbie')!.text).toContain(
      'What the app kept of the work of Builder.'
    )
  })
})

describe('Free: a session that opens again', () => {
  it('lets an agent that was writing its handover leave, with what the app kept', () => {
    const { room, roster, work, textFor } = open()
    room.messagesAfterRemoval('Builder', 'Checker')
    work.Builder = {
      ...work.Builder,
      lastMessage: '[You leave the session]\n\n…',
      lastReply: 'The cart is'
    }

    const sent = room.messagesAfterReopen()

    expect(roster.readPresence('Builder')).toBe('left')
    expect(textFor(sent, 'Checker')).toContain('<handover>\nThe cart is\n</handover>')
    expect(textFor(sent, 'Checker')).toContain('What the app kept of the work of Builder.')
  })

  it('undoes a swap whose new agent was not in', () => {
    const { room, roster, list, textFor } = open()
    list('Newbie')
    room.messagesAfterSwap('Builder', 'Newbie', true)

    const sent = room.messagesAfterReopen()

    expect(roster.readPresence('Newbie')).toBe('left')
    expect(roster.readPresence('Builder')).toBe('present')
    expect(textFor(sent, 'Builder')).toContain('You stay, and your work is still yours.')
    expect(events(room)).toEqual(['The session closed before Newbie was in: Builder stays.'])
  })

  it('sends nothing when nothing was cut off', () => {
    expect(open().room.messagesAfterReopen()).toEqual([])
  })
})

describe('Free: the room as an agent reads it', () => {
  it('gives what was said, who came and who left, the oldest first', () => {
    const { room } = open()
    room.messagesAfterRoomMessage(['Builder', 'Checker', 'Helper'], 'Ship it.')
    room.messagesAfterRoomMessage(['Checker'], 'Review a.ts')
    room.messagesAfterAgentTurn('Checker', DONE, 'a.ts is fine.')
    room.messagesAfterBreakStart('Helper')

    const { text } = callTool(room, 'Builder', 'read_room')

    expect(text).toBe(
      [
        '# Room',
        '',
        'All that was said, the oldest first. Times are UTC.',
        '',
        '[10:00] The user, to every agent: Ship it.',
        '',
        '[10:00] The user, to Checker: Review a.ts',
        '',
        '[10:00] Checker: a.ts is fine.',
        '',
        '[10:00] Helper is on a break.'
      ].join('\n')
    )
  })

  it('says so when nothing was said', () => {
    const { room } = open()

    expect(callTool(room, 'Builder', 'read_room').text).toContain(
      'Nothing was said in the room yet.'
    )
  })

  it('leaves out the oldest when the room is long', () => {
    const { room } = open()
    for (let turn = 0; turn < 12; turn += 1) {
      room.messagesAfterAgentTurn('Checker', DONE, `${turn} ${'y'.repeat(1000)}`)
    }

    const { text } = callTool(room, 'Builder', 'read_room')

    expect(text).toContain('what came before is left out')
    expect(text).not.toContain('Checker: 0 y')
    expect(text).toContain('Checker: 11 y')
  })
})

describe('Free: news that waits', () => {
  it('goes in one message with the other news, when the agent is in no turn any more', () => {
    const { room, work, list, textFor } = open()
    work.Checker = { ...work.Checker, working: true }
    list('Newbie')
    room.messagesAfterAddition('Newbie')
    room.messagesAfterBreakStart('Helper')
    const release = vi.fn()

    work.Checker = { ...work.Checker, working: false }
    const after = room.messagesAfterAgentTurn('Checker', DONE, 'Done.')
    release()

    const text = textFor(after, 'Checker')
    expect(text.match(/\[News of the session\]/g)).toHaveLength(1)
    expect(text).toContain('- Newbie (Grok) joined the session.\n- Helper is on a break')
  })

  it('becomes what an agent missed when it is not there any more', () => {
    const { room, work, roster, list } = open()
    work.Checker = { ...work.Checker, working: true }
    list('Newbie')
    room.messagesAfterAddition('Newbie')

    room.messagesAfterAgentTurn('Checker', FAILED, '')

    expect(roster.readMember('Checker').missed).toEqual(['- Newbie (Grok) joined the session.'])
  })
})
