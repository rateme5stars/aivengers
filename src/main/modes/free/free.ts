import { USER_NAME, type Presence, type RoomEntry, type RoomState } from '../../../shared/api'
import { RULES_TOOL } from '../../fence/explain'
import { Roster, type Leave } from '../../roster/roster'
import type { AgentWork, TurnEnd } from '../../session/live'
import { firstMessage } from '../../session/uploads'
import type { AgentTool, ToolAnswer } from '../../tools/server'
import {
  MAX_NOTE_LENGTH,
  READ_WHITEBOARD_TOOL,
  whiteboardTool,
  type Whiteboard
} from '../../whiteboard/whiteboard'
import type { AgentMessage, Mode, SessionBrief } from '../mode'
import {
  absentAnswer,
  freeBrief,
  handoverBlock,
  handoverBrief,
  joinBrief,
  leaveBrief,
  leaveReminder,
  news,
  newsBrief,
  notAloneBrief,
  noteAddedBrief,
  noteChangeBrief,
  questionBrief,
  READ_ROOM_TOOL,
  recipientsLine,
  replaceBrief,
  returnBrief,
  startAgainBrief,
  stayBrief,
  WHAT_YOU_DOING_TOOL,
  WRITE_NOTE_TOOL,
  type RoomToolNames
} from './brief'

/** The most characters of a message or a reply an agent is shown of another agent. */
export const MAX_SHOWN_LENGTH = 4000

/** The most characters of what an agent wrote for the one that goes on with its work. */
export const MAX_HANDOVER_LENGTH = 20000

/** The most characters of the room an agent reads at once. */
export const MAX_ROOM_LENGTH = 6000

/** The most characters of one thing said, in a line of news or of the room. */
const MAX_LINE_LENGTH = 1500

/** What the room of a session was at when it was closed, to go on from there. */
export type KeptRoom = Pick<RoomState, 'entries'>

export interface FreeOptions {
  /** The names of the agents, in the order of the session. */
  agents: string[]
  whiteboard: Whiteboard
  /** What an agent is at now, read from the side of the CLIs. */
  readAgentWork: (agent: string) => AgentWork
  /** Who is in the session and where each stands; without one, every agent named is there. */
  roster?: Roster
  /**
   * What the user gave for the session, as it is now: an agent that comes
   * later is told what the others were told at the start. Without it, the
   * agents are known by their names alone.
   */
  readBrief?: () => SessionBrief
  /** Ends the CLI of an agent that is out for good, and deletes the conversation it had there. */
  releaseAgent?: (agent: string) => void
  /** When the session started, as an ISO time. */
  startedAt?: string
  /** The room as it was when a kept session was closed. */
  kept?: KeptRoom
  now?: () => Date
}

const refuse = (text: string): ToolAnswer => ({ text, failed: true })

const cut = (text: string, most = MAX_SHOWN_LENGTH): string =>
  text.length <= most ? text : `${text.slice(0, most)}\n[… cut here]`

/** On one line, and cut: for a line of news. */
const inLine = (text: string): string => cut(text.replace(/\s+/g, ' ').trim(), MAX_LINE_LENGTH)

/** The last of `texts` that fit in `most` characters, the oldest first, and whether some were left out. */
function fitLast(texts: string[], most: number): { kept: string[]; cut: boolean } {
  const kept: string[] = []
  let length = 0
  for (const text of [...texts].reverse()) {
    if (kept.length > 0 && length + text.length > most) return { kept, cut: true }
    kept.unshift(text)
    length += text.length
  }
  return { kept, cut: false }
}

/**
 * Something to tell an agent once it is in no turn. `line` is what it reads
 * of it later when it is not there to be told. `news` is a line of news:
 * those that wait together go in one message. `handover` is the id of the
 * work the text hands over.
 */
interface Told {
  text: string
  line?: string
  news?: boolean
  handover?: number
}

/**
 * The free mode: no workflow. The agents know of each other, share one
 * project folder and one whiteboard, and do what the user tells them, as a
 * CLI does in a terminal. The mode says who got each message of the user,
 * and lets an agent ask another one a question while it works: the other
 * answers in a turn of its own, and both show in the room.
 *
 * Nothing an agent hands in with a tool counts before its turn is over: a
 * note shows once the turn ended. A question is no hand-in: it goes at once,
 * since the agent that asks waits for the answer in its turn.
 */
export class Free implements Mode {
  private readonly roster: Roster
  private readonly whiteboard: Whiteboard
  private readonly readAgentWork: (agent: string) => AgentWork
  private readonly readBrief: () => SessionBrief
  private readonly releaseAgent: (agent: string) => void
  private readonly startedAt: string
  private readonly now: () => Date
  private readonly entries: RoomEntry[]
  /** What an agent is told once it is in no turn, by its name. */
  private readonly waiting = new Map<string, Told[]>()
  /** The messages that go at once, with those of the agents that wait: sent with the next answer. */
  private readonly outgoing: AgentMessage[] = []
  /** The work handed over in the turn each agent is in, by the name of the agent that got it. */
  private readonly carried = new Map<string, number[]>()
  /** What each agent handed in during the turn it is in, by a key: applied when the turn is over. */
  private readonly held = new Map<string, Map<string, () => void>>()
  /** The question each agent answers now, by the name of the agent that was asked. */
  private readonly asked = new Map<string, { from: string; answer: (answer: ToolAnswer) => void }>()
  private tellChange: () => void = () => {}
  private sendMessages: (messages: AgentMessage[]) => void = () => {}

  constructor(options: FreeOptions) {
    this.roster = options.roster ?? new Roster(options.agents)
    this.whiteboard = options.whiteboard
    this.readAgentWork = options.readAgentWork
    this.readBrief =
      options.readBrief ??
      (() => ({ agents: this.roster.listNames().map((name) => ({ name, cli: '' })) }))
    this.releaseAgent = options.releaseAgent ?? (() => {})
    this.now = options.now ?? (() => new Date())
    this.startedAt = options.startedAt ?? this.now().toISOString()
    this.entries = (options.kept?.entries ?? []).map((entry) => ({ ...entry }))
  }

  listenToChanges(listener: () => void): void {
    this.tellChange = listener
  }

  listenToMessages(listener: (messages: AgentMessage[]) => void): void {
    this.sendMessages = listener
  }

  /** What was said in the room and the notes, for the window to show and for the app to keep. */
  roomState(): Pick<RoomState, 'entries' | 'notes'> {
    return {
      entries: this.entries.map((entry) => ({ ...entry })),
      notes: this.whiteboard.readNotes()
    }
  }

  private toolNames(): RoomToolNames {
    return {
      server: RULES_TOOL.server,
      ask: WHAT_YOU_DOING_TOOL,
      read: READ_WHITEBOARD_TOOL,
      note: WRITE_NOTE_TOOL,
      room: READ_ROOM_TOOL
    }
  }

  /** The agents in the session now: there, on a break or away. */
  private get agents(): string[] {
    return this.roster.listInSession()
  }

  private presenceOf(name: string): Presence | undefined {
    return this.roster.readPresence(name)
  }

  /** Adds to the room something that happened to the agents of the session. */
  private addEvent(text: string, failed = false): void {
    this.entries.push({
      kind: 'event',
      text,
      time: this.now().toISOString(),
      ...(failed ? { failed: true } : {})
    })
  }

  /** What was said in the room lately, as an agent reads it: the last entries that fit. */
  private readRoomAsText(): string {
    const lines = this.entries.map((entry) => {
      const at = `[${entry.time.slice(11, 16)}]`
      switch (entry.kind) {
        case 'user':
          return `${at} The user, to ${entry.everyone ? 'every agent' : entry.to.join(', ')}: ${cut(entry.text, MAX_LINE_LENGTH)}`
        case 'agent':
          return `${at} ${entry.by}: ${cut(entry.text, MAX_LINE_LENGTH)}`
        case 'question':
          return `${at} ${entry.by} asked ${entry.to}: ${cut(entry.text, MAX_LINE_LENGTH)}`
        case 'failed':
          return `${at} The turn of ${entry.by} failed: ${cut(entry.text, MAX_LINE_LENGTH)}`
        case 'event':
          return `${at} ${entry.text}`
      }
    })
    const { kept, cut: left } = fitLast(lines, MAX_ROOM_LENGTH)
    return [
      '# Room',
      '',
      kept.length === 0
        ? 'Nothing was said in the room yet.'
        : left
          ? 'What was said lately, the oldest first; what came before is left out. Times are UTC.'
          : 'All that was said, the oldest first. Times are UTC.',
      ...kept.flatMap((line) => ['', line])
    ].join('\n')
  }

  toolsFor(agent: string): AgentTool[] {
    const board: AgentTool[] = [
      whiteboardTool(this.whiteboard),
      {
        name: WRITE_NOTE_TOOL,
        title: 'Write a note on the whiteboard',
        description: `Writes a note on the whiteboard, for the user and every agent: a decision, a finding, a file you own for now. One note for each call, ${MAX_NOTE_LENGTH} characters at most. It shows once your turn is over, and every other agent is sent it then.`,
        inputSchema: {
          type: 'object',
          properties: { text: { type: 'string', description: 'The note.' } },
          required: ['text']
        },
        call: (input) => this.takeNote(agent, input)
      },
      {
        name: READ_ROOM_TOOL,
        title: 'Read the room',
        description:
          'What was said in the room of the session lately: what the user told the agents, what each agent wrote at the end of a turn, who came, who left and who is on a break. Call it when you come into a session that runs already, when you are back after a while, and whenever you need to know what the others were told.',
        inputSchema: { type: 'object', properties: {} },
        call: () => ({ text: this.readRoomAsText() })
      }
    ]
    // Every agent has the tool that asks another: one that is alone may get company later.
    return [
      {
        name: WHAT_YOU_DOING_TOOL,
        title: 'Ask another agent a question',
        description: `Asks another agent of the session a question while you work: what it does, what it did, what it knows. It answers in a turn of its own and its answer is the result of this call, so the call lasts as long as the answer takes. An agent that is in a turn is not asked: you get what the app sees of its work instead. The question and the answer show in the room. An agent that is on a break, away or gone is not asked: you are told so. The other agents are named in your first message and in the news of the session.`,
        inputSchema: {
          type: 'object',
          properties: {
            agent: { type: 'string', description: 'The name of the agent you ask.' },
            question: {
              type: 'string',
              description:
                'What you want to know, with all it must know to answer: it has not read your conversation.'
            }
          },
          required: ['agent', 'question']
        },
        call: (input) => this.askAgent(agent, input)
      },
      ...board
    ]
  }

  /**
   * The agent an agent named, among all that are or were in the session but
   * itself; undefined when it named none of them.
   */
  private findOther(agent: string, named: unknown): string | undefined {
    if (typeof named !== 'string') return undefined
    const wanted = named.trim().toLowerCase()
    return this.roster.listNames().find((name) => name !== agent && name.toLowerCase() === wanted)
  }

  private otherNames(agent: string): string {
    return this.agents.filter((name) => name !== agent).join(', ')
  }

  /** What one agent is at, as another agent reads it. */
  private describeWork(name: string): string {
    const work = this.readAgentWork(name)
    const lines = [
      work.working
        ? `${name} is in a turn now: it works on the message below.`
        : `${name} is in no turn now: it waits for a message.`
    ]
    if (work.lastMessage === '') return [...lines, 'It got no message yet.'].join('\n')
    lines.push(
      'The last message it got:',
      '<message>',
      cut(work.lastMessage),
      '</message>',
      work.working ? 'What it wrote so far:' : 'What it wrote in that turn:',
      '<reply>',
      work.lastReply === '' ? '(nothing)' : cut(work.lastReply),
      '</reply>'
    )
    return lines.join('\n')
  }

  /**
   * Asks another agent the question of an agent, and answers when the other
   * ended its turn. An agent that is in a turn, or answers a question
   * already, is not asked: what the app sees of its work is the answer.
   */
  private askAgent(
    agent: string,
    input: Record<string, unknown>
  ): ToolAnswer | Promise<ToolAnswer> {
    if (this.otherNames(agent) === '') {
      return refuse('You are the only agent of the session now: there is nobody to ask.')
    }
    const to = this.findOther(agent, input.agent)
    if (to === undefined) {
      return refuse(
        `Name the agent you ask: no other agent of the session is called "${String(input.agent ?? '')}". The other agents: ${this.otherNames(agent)}.`
      )
    }
    const presence = this.presenceOf(to)
    if (presence !== 'present') {
      return refuse(absentAnswer(to, presence ?? 'left', this.roster.readMember(to).handedTo))
    }
    const question = typeof input.question === 'string' ? input.question.trim() : ''
    if (question === '') return refuse('The question is empty: say what you want to know.')
    if (this.asked.has(to) || this.readAgentWork(to).working) {
      return {
        text: [
          `${to} is in a turn now, so it was not asked. This is what the app sees of its work; ask again once it has ended if you still need its answer.`,
          this.describeWork(to)
        ].join('\n\n')
      }
    }
    this.entries.push({
      kind: 'question',
      by: agent,
      to,
      text: question,
      time: this.now().toISOString()
    })
    this.tellChange()
    return new Promise((answer) => {
      // Kept before the message goes: one that cannot go is told as a turn that failed.
      this.asked.set(to, { from: agent, answer })
      this.sendMessages([{ agent: to, text: questionBrief(agent, question) }])
    })
  }

  private takeNote(agent: string, input: Record<string, unknown>): ToolAnswer {
    const text = typeof input.text === 'string' ? input.text.trim() : ''
    if (text === '') return refuse('The note is empty: write what the others should read.')
    if (text.length > MAX_NOTE_LENGTH) {
      return refuse(`The note is too long: write ${MAX_NOTE_LENGTH} characters at most.`)
    }
    // Each note of a turn is kept: none takes the place of another.
    const key = `note:${this.held.get(agent)?.size ?? 0}`
    this.holdUntilTurnEnd(agent, key, () => {
      const note = this.whiteboard.writeNote(agent, text)
      // The others are sent the note itself: none has to read the whiteboard for it.
      const said = `N${note.number}. ${note.text}`
      for (const other of this.agents) {
        if (other !== agent) {
          this.tellLater(other, {
            text: noteAddedBrief(agent, said),
            line: news.noteAdded(agent, said)
          })
        }
      }
    })
    return {
      text: 'Taken. The note is on the whiteboard once your turn is over, and every other agent is sent it then.'
    }
  }

  /** Keeps what an agent handed in until its turn is over, by a key of its own. */
  private holdUntilTurnEnd(agent: string, key: string, apply: () => void): void {
    const own = this.held.get(agent) ?? new Map<string, () => void>()
    own.set(key, apply)
    this.held.set(agent, own)
  }

  /** Applies what an agent handed in during the turn that ended, in the order it came. */
  private applyHeld(agent: string): void {
    const own = this.held.get(agent)
    this.held.delete(agent)
    for (const apply of own?.values() ?? []) apply()
  }

  messagesAtStart(brief: SessionBrief): AgentMessage[] {
    return brief.agents.map((agent) => ({
      agent: agent.name,
      text: firstMessage(freeBrief(agent, brief, this.toolNames()), {
        sharedContext: brief.sharedContext ?? '',
        shared: brief.sharedFiles ?? [],
        context: agent.privateContext ?? '',
        own: agent.privateFiles ?? []
      })
    }))
  }

  /** The words of the standing of the other agents, for the brief of one that comes later. */
  private standingOf(): Record<string, string> {
    const standing: Record<string, string> = {}
    for (const name of this.agents) {
      const presence = this.presenceOf(name)
      if (presence === 'break') standing[name] = 'on a break'
      if (presence === 'away') standing[name] = 'away: its last turn failed'
    }
    return standing
  }

  /** The CLI of an agent, as the user knows it. */
  private cliOf(name: string): string {
    return this.readBrief().agents.find((one) => one.name === name)?.cli ?? ''
  }

  /**
   * The brief of the start for one agent, as the session is now: the agents
   * in it, what the user gave every agent, and what it alone was given.
   * `ready` ends it with the line that asks the agent to say it is ready.
   */
  private startBriefOf(agent: string, ready: boolean): string {
    const brief = this.readBrief()
    const inSession = new Set([...this.agents, agent])
    const own = brief.agents.find((one) => one.name === agent) ?? { name: agent, cli: '' }
    const agents = brief.agents.filter((one) => inSession.has(one.name))
    return firstMessage(
      freeBrief(own, { ...brief, agents }, this.toolNames(), {
        ready,
        standing: this.standingOf()
      }),
      {
        sharedContext: brief.sharedContext ?? '',
        shared: brief.sharedFiles ?? [],
        context: own.privateContext ?? '',
        own: own.privateFiles ?? []
      }
    )
  }

  /** What the user told an agent in the room, the oldest first: the last messages that fit. */
  private userMessagesTo(agent: string): string[] {
    const said = this.entries.flatMap((entry) =>
      entry.kind === 'user' && entry.to.includes(agent) ? [cut(entry.text)] : []
    )
    const { kept, cut: left } = fitLast(said, MAX_HANDOVER_LENGTH)
    return left ? ['[… older messages are left out]', ...kept] : kept
  }

  /** What the user gave an agent alone at the start. */
  private privateOf(agent: string): { privateContext?: string; privateFiles?: string[] } {
    const own = this.readBrief().agents.find((one) => one.name === agent)
    return {
      ...(own?.privateContext === undefined ? {} : { privateContext: own.privateContext }),
      ...(own?.privateFiles === undefined ? {} : { privateFiles: own.privateFiles })
    }
  }

  /**
   * The work of an agent for the one that goes on with it. With `note`, what
   * the agent wrote for it; a note that is `partial` was cut off, and what
   * the app kept of the work follows it. Without a note, what the app kept.
   */
  private buildHandover(old: string, note?: string, partial = false): string {
    const whole = note !== undefined && !partial
    const work = this.readAgentWork(old)
    return handoverBlock({
      old,
      ...(note === undefined ? {} : { note: cut(note, MAX_HANDOVER_LENGTH), partial }),
      ...(whole
        ? {}
        : {
            messages: this.userMessagesTo(old),
            // What it wrote while it wrote the handover is the note, not its work.
            work: partial
              ? { lastMessage: '', lastReply: '' }
              : { lastMessage: cut(work.lastMessage), lastReply: cut(work.lastReply) }
          }),
      ...this.privateOf(old)
    })
  }

  /**
   * What an agent is owed before the words of the user: the work handed over
   * to it that no turn of it took, and, when it comes back or was never told
   * of the session, what it must know first.
   */
  private owedBefore(agent: string): string[] {
    const member = this.roster.readMember(agent)
    const tools = this.toolNames()
    const parts: string[] = []
    const owed = this.roster.listOwedHandovers(agent)
    for (const handover of owed) {
      const from = this.roster.readMember(handover.from)
      parts.push(handoverBrief(handover.from, handover.reason, handover.body, from.error))
    }
    if (owed.length > 0)
      this.carried.set(
        agent,
        owed.map((handover) => handover.id)
      )
    const missed = fitLast(member.missed ?? [], MAX_SHOWN_LENGTH)
    if (member.owesIntro) {
      parts.unshift(joinBrief(this.startBriefOf(agent, false), this.startedAt, tools, false))
      if (missed.kept.length > 0) {
        parts.push(['[News of the session]', '', ...missed.kept].join('\n'))
      }
      return parts
    }
    if (member.presence !== 'break' && member.presence !== 'away') return parts
    const work = this.readAgentWork(agent)
    // An agent whose CLI named no conversation starts a new one, and remembers nothing.
    const again =
      member.presence === 'away' && !work.hasConversation && work.lastMessage !== ''
        ? { start: this.startBriefOf(agent, false), messages: this.userMessagesTo(agent) }
        : undefined
    parts.push(
      returnBrief(
        {
          reason: member.presence === 'break' ? 'break' : 'failed',
          ...(member.since === undefined ? {} : { since: member.since }),
          ...(member.error === undefined ? {} : { error: member.error }),
          missed: missed.kept,
          cut: missed.cut || member.missedCut === true,
          ...(member.handedTo === undefined ? {} : { handedTo: member.handedTo }),
          ...(again === undefined ? {} : { again })
        },
        tools
      )
    )
    return parts
  }

  /**
   * The messages to send when the user tells agents something, by their
   * names. Each is told who else got it; an agent that is alone in the
   * session gets the words of the user as they are. An agent that comes back
   * with this message, from a break or after a turn that failed, is told
   * first what it missed. Throws when no agent is named, one is unknown or
   * gone, or nothing is said.
   */
  messagesAfterRoomMessage(to: string[], text: string): AgentMessage[] {
    const said = text.trim()
    if (said === '') throw new Error('Write the message first.')
    const all = this.roster.listNames()
    const unknown = to.filter((name) => !all.includes(name))
    if (unknown.length > 0) throw new Error(`No agent of the session is called ${unknown[0]}.`)
    const names = all.filter((name) => to.includes(name))
    if (names.length === 0) throw new Error('Choose the agents the message is for.')
    for (const name of names) {
      const presence = this.presenceOf(name)
      if (presence === 'left') throw new Error(`${name} left the session: it takes no message.`)
      if (presence === 'joining') throw new Error(`${name} is not in the session yet.`)
    }
    const inSession = this.agents
    // Read before the message is in the room: what an agent is told again does not hold this message.
    const owed = new Map(names.map((agent) => [agent, this.owedBefore(agent)]))
    // A message for everyone goes to every agent but those on a break: they read it when they are back.
    const resting = inSession.filter((name) => this.presenceOf(name) === 'break')
    const everyAgent = inSession
      .filter((name) => !resting.includes(name))
      .every((name) => names.includes(name))
    this.entries.push({
      kind: 'user',
      to: names,
      text: said,
      time: this.now().toISOString(),
      ...(everyAgent ? { everyone: true } : {})
    })
    if (everyAgent) {
      for (const name of resting) {
        if (!names.includes(name)) this.roster.addMissedLine(name, news.toldEveryone(inLine(said)))
      }
    }
    this.tellChange()
    return names.map((agent) => {
      const before = owed.get(agent) ?? []
      const words =
        inSession.length === 1 ? said : `${recipientsLine(agent, names, everyAgent)}\n\n${said}`
      return { agent, text: [...before, words].join('\n\n') }
    })
  }

  /**
   * Keeps something to tell an agent until it is in no turn. An agent that
   * is on a break or away is not told: it reads the line of it when it is back.
   */
  private tellLater(agent: string, told: Told): void {
    const presence = this.presenceOf(agent)
    if (presence === 'present') {
      this.waiting.set(agent, [...(this.waiting.get(agent) ?? []), told])
    } else if ((presence === 'break' || presence === 'away') && told.line !== undefined) {
      this.roster.addMissedLine(agent, told.line)
    }
  }

  /** Tells every agent of the session a line of news, but those of `except`. */
  private tellOthers(line: string, except: string[]): void {
    for (const agent of this.agents) {
      if (!except.includes(agent)) this.tellLater(agent, { text: line, line, news: true })
    }
  }

  /**
   * One message for each agent that has something to be told and is in no
   * turn; `ended` is the agent whose turn has just ended, which is in none.
   * What waited for an agent that is not there any more becomes what it missed.
   */
  private messagesForIdleAgents(ended?: string): AgentMessage[] {
    const messages: AgentMessage[] = []
    for (const [agent, waiting] of [...this.waiting]) {
      const presence = this.presenceOf(agent)
      if (presence !== 'present') {
        this.waiting.delete(agent)
        if (presence === 'break' || presence === 'away') {
          for (const told of waiting) {
            if (told.line !== undefined) this.roster.addMissedLine(agent, told.line)
          }
        }
        continue
      }
      if (agent !== ended && this.readAgentWork(agent).working) continue
      this.waiting.delete(agent)
      const parts: string[] = []
      let lines: string[] = []
      const closeNews = (): void => {
        if (lines.length > 0) parts.push(newsBrief(lines))
        lines = []
      }
      const handed: number[] = []
      for (const told of waiting) {
        if (told.news) {
          lines.push(told.text)
          continue
        }
        // Work that a turn of the agent took already is not handed over twice.
        if (told.handover !== undefined) {
          if (this.roster.readHandover(told.handover)?.received !== false) continue
          handed.push(told.handover)
        }
        closeNews()
        parts.push(told.text)
      }
      closeNews()
      if (parts.length === 0) continue
      if (handed.length > 0) this.carried.set(agent, handed)
      messages.push({ agent, text: parts.join('\n\n') })
    }
    return messages
  }

  /** The messages that go now: those made for one agent at once, then those of the agents that waited. */
  private takeMessages(ended?: string): AgentMessage[] {
    const first = this.outgoing.splice(0)
    return [...first, ...this.messagesForIdleAgents(ended)]
  }

  /** Takes an agent out of the session for good: its CLI ends and its conversation there goes. */
  private leaveSession(agent: string): void {
    this.roster.changeMember(agent, {
      presence: 'left',
      since: undefined,
      error: undefined,
      missed: undefined,
      missedCut: undefined,
      owesIntro: undefined
    })
    this.waiting.delete(agent)
    this.carried.delete(agent)
    this.releaseAgent(agent)
  }

  /**
   * An agent is out of the session: the room says so, the agent that goes on
   * with its work is handed it, and the others are told.
   */
  private finishRemoval(agent: string, to?: string, body?: string): void {
    this.leaveSession(agent)
    this.roster.endLeave(agent)
    this.addEvent(`${agent} left the session.${to === undefined ? '' : ` Its work went to ${to}.`}`)
    if (to !== undefined && body !== undefined) {
      const handover = this.roster.addHandover({ from: agent, to, reason: 'left', body })
      this.roster.changeMember(agent, { handedTo: to })
      this.tellLater(to, { text: handoverBrief(agent, 'left', body), handover: handover.id })
    }
    this.tellOthers(news.left(agent, to), to === undefined ? [] : [to])
    const left = this.agents
    if (left.length === 1) {
      this.tellLater(left[0], { text: news.alone(), line: news.alone(), news: true })
    }
  }

  /** Starts the agent that takes the place of another: it is told of the session, and of the work when it gets it. */
  private startNewcomer(leave: Leave): void {
    const next = leave.swap!
    this.outgoing.push({
      agent: next,
      text: replaceBrief(
        this.startBriefOf(next, false),
        { name: leave.agent, cli: this.cliOf(leave.agent) },
        this.toolNames(),
        leave.to === undefined ? undefined : leave.body
      )
    })
  }

  /**
   * The turn in which an agent was to write its handover ended. What it
   * wrote is the handover; when its turn failed or it wrote nothing, the app
   * puts the handover together, after what the agent did write. An agent
   * that is taken out leaves now; one that is swapped stays until the new one is in.
   */
  private takeHandoverNote(leave: Leave, end: TurnEnd, reply: string): void {
    const { agent } = leave
    const note = reply.trim()
    const body =
      end.outcome === 'done' && note !== ''
        ? this.buildHandover(agent, note)
        : note !== ''
          ? this.buildHandover(agent, note, true)
          : this.buildHandover(agent)
    if (leave.swap === undefined) {
      this.finishRemoval(agent, leave.to, body)
      return
    }
    this.roster.changeLeave(agent, { asked: false, body })
    // Until the new one is in, the old one is an agent of the session as any other.
    if (end.outcome === 'failed') this.markAway(agent, end.error)
    this.startNewcomer({ ...leave, asked: false, body })
  }

  /**
   * The first turn of an agent that takes the place of another ended. Done:
   * it is in, and the old one leaves. Otherwise it could not start: it is
   * out, the old one stays, and is told so when it was told it would leave.
   */
  private endSwap(leave: Leave, end: TurnEnd): void {
    const next = leave.swap!
    const old = leave.agent
    this.roster.endLeave(old)
    if (end.outcome === 'done') {
      this.roster.changeMember(next, { presence: 'present' })
      this.leaveSession(old)
      const withWork = leave.to !== undefined
      if (withWork) this.roster.changeMember(old, { handedTo: next })
      this.addEvent(
        `${next} took the place of ${old}, which left the session.${withWork ? ` It has its work.` : ''}`
      )
      this.tellOthers(news.replaced(next, this.cliOf(next), old, withWork), [next])
      return
    }
    this.leaveSession(next)
    const why =
      end.outcome === 'stopped' ? 'its first turn was stopped' : (end.error ?? 'its turn failed')
    this.addEvent(`${next} could not take the place of ${old} (${why}): ${old} stays.`, true)
    if (leave.told) {
      this.tellLater(old, { text: stayBrief(`${next} could not start.`) })
    }
  }

  /** The turn of an agent failed: it is away until a turn of it does not, and the others are told. */
  private markAway(agent: string, error?: string): void {
    const member = this.roster.readMember(agent)
    if (member.presence === 'left' || member.presence === 'joining') return
    this.roster.changeMember(agent, {
      presence: 'away',
      error: error ?? 'Its turn failed.',
      since: member.presence === 'present' ? this.now().toISOString() : member.since
    })
    if (member.presence !== 'away') this.tellOthers(news.away(agent), [agent])
  }

  /**
   * A turn of an agent ended without failing. An agent that was on a break
   * or away is back, and the others are told. What was handed over to it in
   * that turn is taken: an agent that is away reads later what was done of its work.
   */
  private markBack(agent: string, carried: number[], reply: string): void {
    const member = this.roster.readMember(agent)
    if (member.presence === 'break' || member.presence === 'away') {
      this.roster.changeMember(agent, {
        presence: 'present',
        since: undefined,
        error: undefined,
        missed: undefined,
        missedCut: undefined,
        handedTo: undefined
      })
      if (member.presence === 'break') this.addEvent(`${agent} is back from its break.`)
      this.tellOthers(member.presence === 'break' ? news.backFromBreak(agent) : news.back(agent), [
        agent
      ])
    }
    if (member.owesIntro) {
      this.roster.changeMember(agent, { owesIntro: undefined, missed: undefined })
    }
    for (const id of carried) {
      const handover = this.roster.readHandover(id)
      if (handover === undefined || handover.received) continue
      this.roster.markHandoverReceived(id)
      if (handover.reason === 'away' && this.presenceOf(handover.from) === 'away') {
        this.roster.addMissedLine(
          handover.from,
          news.workedOnYours(agent, reply.trim() === '' ? '(it wrote nothing)' : inLine(reply))
        )
      }
    }
  }

  messagesAfterAgentTurn(agent: string, end: TurnEnd, reply: string): AgentMessage[] {
    this.applyHeld(agent)
    if (reply.trim() !== '') {
      this.entries.push({ kind: 'agent', by: agent, text: reply, time: this.now().toISOString() })
    }
    if (end.outcome === 'failed') {
      this.entries.push({
        kind: 'failed',
        by: agent,
        text: end.error ?? 'Its turn failed.',
        time: this.now().toISOString()
      })
    }
    const carried = this.carried.get(agent) ?? []
    this.carried.delete(agent)
    const leave = this.roster.findLeave(agent)
    if (leave?.agent === agent && leave.asked) this.takeHandoverNote(leave, end, reply)
    else if (leave?.swap === agent && this.presenceOf(agent) === 'joining') this.endSwap(leave, end)
    else if (end.outcome === 'failed') this.markAway(agent, end.error)
    else this.markBack(agent, carried, reply)
    // Its CLI started a new conversation: it is told again what it was told.
    if (end.newConversation && this.presenceOf(agent) === 'present') {
      this.tellLater(agent, {
        text: startAgainBrief(this.startBriefOf(agent, false), this.userMessagesTo(agent))
      })
    }
    // The turn that ended was the one on a question: the agent that asked gets its answer.
    const question = this.asked.get(agent)
    if (question !== undefined) {
      this.asked.delete(agent)
      question.answer(
        end.outcome === 'done'
          ? {
              text: [
                `${agent} answered:`,
                '<reply>',
                reply.trim() === '' ? '(it wrote nothing)' : cut(reply),
                '</reply>'
              ].join('\n')
            }
          : refuse(
              end.outcome === 'stopped'
                ? `${agent} was stopped before it answered. Go on without its answer.`
                : `${agent} could not answer: ${end.error ?? 'its turn failed.'} Go on without its answer.`
            )
      )
    }
    this.tellChange()
    return this.takeMessages(agent)
  }

  /**
   * The messages to send when the user adds an agent to the session, which
   * the session lists already: the new one is told of the session and what
   * to read, and the others that it came. Throws when the name was used.
   */
  messagesAfterAddition(agent: string): AgentMessage[] {
    const before = this.agents
    this.roster.addMember(agent, { presence: 'present', owesIntro: true })
    this.addEvent(`${agent} joined the session.`)
    this.outgoing.push({
      agent,
      text: joinBrief(this.startBriefOf(agent, false), this.startedAt, this.toolNames())
    })
    const line = news.joined(agent, this.cliOf(agent))
    // An agent that was alone was told it works alone: it is told how a room of several works.
    if (before.length === 1) {
      this.tellLater(before[0], { text: notAloneBrief(line, this.toolNames()), line })
    } else this.tellOthers(line, [agent])
    this.tellChange()
    return this.takeMessages()
  }

  /**
   * The messages to send when the user puts an agent on a break: the others
   * are told. The agent itself is told nothing now: it reads what it missed
   * when the user calls it back. Throws when it cannot rest: it is gone, or rests already.
   */
  messagesAfterBreakStart(agent: string): AgentMessage[] {
    const presence = this.roster.readMember(agent).presence
    if (presence === 'break') throw new Error(`${agent} is on a break already.`)
    if (presence !== 'present' && presence !== 'away') {
      throw new Error(`${agent} is not in the session: it cannot take a break.`)
    }
    if (this.roster.findLeave(agent) !== undefined) {
      throw new Error(`${agent} is on its way out of the session.`)
    }
    this.roster.changeMember(agent, {
      presence: 'break',
      // An agent that was away keeps the time it was last there.
      ...(presence === 'present' ? { since: this.now().toISOString(), error: undefined } : {})
    })
    this.addEvent(`${agent} is on a break.`)
    this.tellOthers(news.onBreak(agent), [agent])
    this.tellChange()
    return this.takeMessages()
  }

  /** Throws when an agent cannot leave the session now, or `to` cannot go on with its work. */
  private checkLeave(agent: string, to?: string): Presence {
    const presence = this.roster.readMember(agent).presence
    if (presence === 'left') throw new Error(`${agent} left the session already.`)
    if (presence === 'joining') throw new Error(`${agent} is not in the session yet.`)
    if (this.roster.findLeave(agent) !== undefined) {
      throw new Error(`${agent} is on its way out of the session already.`)
    }
    if (to !== undefined) {
      if (to === agent) throw new Error(`${agent} cannot hand its work over to itself.`)
      if (this.presenceOf(to) !== 'present') {
        throw new Error(`${to} cannot take work over now: it is not there.`)
      }
    }
    return presence
  }

  /** What an agent owes in its last turn: a handover that says something. */
  private handoverExpected(agent: string, target: string): AgentMessage['expects'] {
    return {
      isMet: () => this.readAgentWork(agent).lastReply.trim() !== '',
      reminder: leaveReminder(target)
    }
  }

  /**
   * The messages to send when the user takes an agent out of the session for
   * good. With `to`, that agent goes on with its work: the agent that leaves
   * writes the handover in a last turn, and leaves when that turn ended; one
   * whose CLI cannot write, on a break or away, leaves at once, and the app
   * puts the handover together. Throws when it cannot leave: it is the only
   * agent, or `to` is not there.
   */
  messagesAfterRemoval(agent: string, to?: string): AgentMessage[] {
    const presence = this.checkLeave(agent, to)
    if (this.agents.length <= 1) {
      throw new Error(
        'A session needs one agent at least: add another before you take this one out.'
      )
    }
    if (to !== undefined && presence === 'present') {
      this.roster.startLeave({ agent, to, asked: true, told: true })
      this.outgoing.push({
        agent,
        text: leaveBrief(to, false),
        expects: this.handoverExpected(agent, to)
      })
    } else {
      this.finishRemoval(agent, to, to === undefined ? undefined : this.buildHandover(agent))
    }
    this.tellChange()
    return this.takeMessages()
  }

  /**
   * The messages to send when the user puts a new agent, which the session
   * lists already, in the place of another. With `handOver`, the old one
   * writes the handover first when its CLI can. The new one is told of the
   * session then, and the old one leaves only once the first turn of the
   * new one is done. Throws when the old one cannot leave.
   */
  messagesAfterSwap(old: string, next: string, handOver: boolean): AgentMessage[] {
    const presence = this.checkLeave(old)
    this.roster.addMember(next, { presence: 'joining' })
    if (handOver && presence === 'present') {
      this.roster.startLeave({ agent: old, swap: next, to: next, asked: true, told: true })
      this.outgoing.push({
        agent: old,
        text: leaveBrief(next, true),
        expects: this.handoverExpected(old, next)
      })
    } else {
      const leave: Leave = {
        agent: old,
        swap: next,
        asked: false,
        ...(handOver ? { to: next, body: this.buildHandover(old) } : {})
      }
      this.roster.startLeave(leave)
      this.startNewcomer(leave)
    }
    this.tellChange()
    return this.takeMessages()
  }

  /**
   * The messages to send when the user hands the work of an agent that is
   * away, after a turn that failed, over to another: the other gets what the
   * app kept of the work, and the agent that is away reads of it when it is
   * back. Throws when `from` is not away, its work was handed over already,
   * or `to` is not there.
   */
  messagesAfterHandover(from: string, to: string): AgentMessage[] {
    const member = this.roster.readMember(from)
    if (member.presence !== 'away') {
      throw new Error(
        `${from} is not away: only the work of an agent whose turn failed is handed over this way.`
      )
    }
    if (member.handedTo !== undefined) {
      throw new Error(`The work of ${from} was handed over to ${member.handedTo} already.`)
    }
    if (to === from || this.presenceOf(to) !== 'present') {
      throw new Error(`${to} cannot take work over now: it is not there.`)
    }
    const body = this.buildHandover(from)
    const handover = this.roster.addHandover({ from, to, reason: 'away', body })
    this.roster.changeMember(from, { handedTo: to })
    this.roster.addMissedLine(from, news.yourWorkWent(to))
    this.addEvent(`The work of ${from} was handed over to ${to}.`)
    this.tellLater(to, {
      text: handoverBrief(from, 'away', body, member.error),
      handover: handover.id
    })
    this.tellOthers(news.handedOver(from, to), [from, to])
    this.tellChange()
    return this.takeMessages()
  }

  /**
   * The messages to send when a kept session opens again, for what was cut
   * off when it closed. An agent that was writing its handover to leave is
   * out, with the handover the app puts together after what it wrote. A swap
   * whose new agent was not in yet is undone: the old one stays.
   */
  messagesAfterReopen(): AgentMessage[] {
    for (const leave of this.roster.listLeaves()) {
      if (leave.swap !== undefined) {
        this.roster.endLeave(leave.agent)
        if (this.presenceOf(leave.swap) === 'joining') this.leaveSession(leave.swap)
        this.addEvent(`The session closed before ${leave.swap} was in: ${leave.agent} stays.`, true)
        if (leave.told) {
          this.tellLater(leave.agent, {
            text: stayBrief(`the session closed before ${leave.swap} was in.`)
          })
        }
        continue
      }
      const work = this.readAgentWork(leave.agent)
      const wrote = work.lastMessage.startsWith('[You leave the session]')
        ? work.lastReply.trim()
        : ''
      this.finishRemoval(
        leave.agent,
        leave.to,
        leave.to === undefined
          ? undefined
          : wrote === ''
            ? this.buildHandover(leave.agent)
            : this.buildHandover(leave.agent, wrote, true)
      )
    }
    // A newcomer nobody waits for any more never came in.
    for (const name of this.roster.listNames()) {
      if (this.presenceOf(name) === 'joining') this.leaveSession(name)
    }
    this.tellChange()
    return this.takeMessages()
  }

  /**
   * Tells every agent that the user changed the whiteboard, with the note it
   * is about: none has to read the whiteboard for it. An agent in a turn is
   * told when its turn is over.
   */
  private messagesAfterBoardChange(what: string, note: string): AgentMessage[] {
    const text = noteChangeBrief(what, note)
    for (const agent of this.agents) {
      this.tellLater(agent, { text, line: news.boardChanged(what, note) })
    }
    this.tellChange()
    return this.takeMessages()
  }

  /**
   * The messages to send when the user writes a note on the whiteboard: every
   * agent is sent it. Throws when the note is empty or too long.
   */
  messagesAfterUserNote(text: string): AgentMessage[] {
    const note = this.whiteboard.writeNote(USER_NAME, text)
    return this.messagesAfterBoardChange(
      'The user wrote a note on the whiteboard:',
      `N${note.number}. ${note.text}`
    )
  }

  /**
   * The messages to send when the user removes a note from the whiteboard, by
   * its number: every agent is told it holds no more. Throws when there is no such note.
   */
  messagesAfterNoteRemoval(number: number): AgentMessage[] {
    const note = this.whiteboard.readNotes().find((one) => one.number === number)
    this.whiteboard.removeNote(number)
    return this.messagesAfterBoardChange(
      'The user removed a note from the whiteboard; what it said holds no more:',
      `N${number}. By ${note!.by}: ${note!.text}`
    )
  }
}
