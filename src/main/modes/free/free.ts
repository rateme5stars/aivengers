import { randomUUID } from 'crypto'
import { USER_NAME, type HelpRequest, type RoomEntry, type RoomState } from '../../../shared/api'
import { RULES_TOOL } from '../../fence/explain'
import type { ModeFence } from '../../fence/rules'
import type { AgentWork, TurnEnd } from '../../session/live'
import { firstMessage } from '../../session/uploads'
import type { AgentTool, ToolAnswer } from '../../tools/server'
import {
  MAX_NOTE_LENGTH,
  READ_WHITEBOARD_TOOL,
  whiteboardTool,
  type Whiteboard
} from '../../whiteboard/whiteboard'
import type { AgentExpectation, AgentMessage, Mode, SessionBrief } from '../mode'
import {
  ASK_FOR_HELP_TOOL,
  freeBrief,
  helpAnswer,
  helpBrief,
  helpProblem,
  noteChangeBrief,
  noteChangeReminder,
  recipientsLine,
  WHAT_YOU_DOING_TOOL,
  WRITE_NOTE_TOOL,
  type RoomToolNames
} from './brief'

/** The most characters of a message or a reply an agent is shown of another agent. */
export const MAX_SHOWN_LENGTH = 4000

/** What a free session was at when it was closed, to go on from there. */
export type KeptRoom = Pick<RoomState, 'entries' | 'helpRequests'>

export interface FreeOptions {
  /** The names of the agents, in the order of the session. */
  agents: string[]
  whiteboard: Whiteboard
  /** What an agent is at now, read from the side of the CLIs. */
  readAgentWork: (agent: string) => AgentWork
  /** The room as it was when a kept session was closed. */
  kept?: KeptRoom
  now?: () => Date
  /** A new id for a help request. */
  newId?: () => string
}

const refuse = (text: string): ToolAnswer => ({ text, failed: true })

const cut = (text: string): string =>
  text.length <= MAX_SHOWN_LENGTH ? text : `${text.slice(0, MAX_SHOWN_LENGTH)}\n[… cut here]`

/**
 * The free mode: no workflow. The agents know of each other, share one
 * project folder and one whiteboard, and do what the user tells them, as a
 * CLI does in a terminal. The mode says who got each message of the user,
 * lets an agent look at what another is at, and carries a help request from
 * one agent to another once the user passed it on.
 *
 * As in every mode, nothing an agent hands in with a tool counts before its
 * turn is over: a help request or a note shows once the turn ended.
 */
export class Free implements Mode {
  /** The agents work on the project: they change its files. */
  readonly fence: ModeFence = { projectAccess: 'read-write' }

  private readonly agents: string[]
  private readonly whiteboard: Whiteboard
  private readonly readAgentWork: (agent: string) => AgentWork
  private readonly now: () => Date
  private readonly newId: () => string
  private readonly entries: RoomEntry[]
  /** The help requests that wait for the user, or for the agent they went to. */
  private readonly helpRequests: HelpRequest[]
  /** The request each agent works on now, by the name of the agent that helps. */
  private readonly helping = new Map<string, HelpRequest>()
  /** What an agent is told once it is in no turn, by its name, with what the last of it asks for. */
  private readonly waiting = new Map<string, { texts: string[]; expects?: AgentExpectation }>()
  /** The agents that read the whiteboard since the user last changed it. */
  private rereadBy = new Set<string>()
  /** What each agent handed in during the turn it is in, by a key: applied when the turn is over. */
  private readonly held = new Map<string, Map<string, () => void>>()
  private tellChange: () => void = () => {}

  constructor(options: FreeOptions) {
    this.agents = [...options.agents]
    this.whiteboard = options.whiteboard
    this.readAgentWork = options.readAgentWork
    this.now = options.now ?? (() => new Date())
    this.newId = options.newId ?? randomUUID
    this.entries = (options.kept?.entries ?? []).map((entry) => ({ ...entry }))
    // The agent that worked on a request stopped with the session: the user passes it on again.
    this.helpRequests = (options.kept?.helpRequests ?? []).map(
      ({ id, from, to, text }): HelpRequest => ({ id, from, to, text })
    )
  }

  listenToChanges(listener: () => void): void {
    this.tellChange = listener
  }

  /** The room, for the window to show and for the app to keep. */
  roomState(): RoomState {
    return {
      entries: this.entries.map((entry) => ({ ...entry })),
      helpRequests: this.helpRequests.map((request) => ({ ...request })),
      notes: this.whiteboard.readNotes()
    }
  }

  private toolNames(): RoomToolNames {
    return {
      server: RULES_TOOL.server,
      look: WHAT_YOU_DOING_TOOL,
      help: ASK_FOR_HELP_TOOL,
      read: READ_WHITEBOARD_TOOL,
      note: WRITE_NOTE_TOOL
    }
  }

  toolsFor(agent: string): AgentTool[] {
    const others = this.agents.filter((name) => name !== agent)
    const read = whiteboardTool(
      this.whiteboard,
      'The whiteboard of the session, which the user and every agent see: the notes they left for everyone. Call it when you are told the user changed it, and whenever you need what was noted or decided.'
    )
    const board: AgentTool[] = [
      {
        ...read,
        call: (input) => {
          this.rereadBy.add(agent)
          return read.call(input)
        }
      },
      {
        name: WRITE_NOTE_TOOL,
        title: 'Write a note on the whiteboard',
        description: `Writes a note on the whiteboard, for the user and every agent to read later: a decision, a finding, a file you own for now. One note for each call, ${MAX_NOTE_LENGTH} characters at most. It shows once your turn is over.`,
        inputSchema: {
          type: 'object',
          properties: { text: { type: 'string', description: 'The note.' } },
          required: ['text']
        },
        call: (input) => this.takeNote(agent, input)
      }
    ]
    // An agent that is alone has nobody to look at or to ask.
    if (others.length === 0) return board
    const names = others.map((name) => `"${name}"`).join(', ')
    return [
      {
        name: WHAT_YOU_DOING_TOOL,
        title: 'See what another agent is at',
        description: `Shows what another agent of the session is at: whether it works now, the last message it got, and what it wrote since. The app answers from what it sees; the other agent is not disturbed and does not know you looked. Without a name, it shows every other agent. The other agents: ${names}.`,
        inputSchema: {
          type: 'object',
          properties: {
            agent: { type: 'string', description: 'The name of the agent to look at.' }
          }
        },
        call: (input) => this.showAgentWork(agent, input)
      },
      {
        name: ASK_FOR_HELP_TOOL,
        title: 'Ask another agent for help',
        description: `Asks another agent of the session to do something for you. The user sees the request once your turn is over and decides whether it is passed on; the answer of the other agent comes back to you in a later message. One request for each agent at a time. The other agents: ${names}.`,
        inputSchema: {
          type: 'object',
          properties: {
            agent: { type: 'string', description: 'The name of the agent you ask.' },
            request: {
              type: 'string',
              description:
                'What you need from it, with all it must know to do it: it has not read your conversation.'
            }
          },
          required: ['agent', 'request']
        },
        call: (input) => this.takeHelpRequest(agent, input)
      },
      ...board
    ]
  }

  /** The agent of the session an agent named, among the others; undefined when it named none of them. */
  private findOther(agent: string, named: unknown): string | undefined {
    if (typeof named !== 'string') return undefined
    const wanted = named.trim().toLowerCase()
    return this.agents.find((name) => name !== agent && name.toLowerCase() === wanted)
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

  private showAgentWork(agent: string, input: Record<string, unknown>): ToolAnswer {
    const named = input.agent
    const asked = typeof named === 'string' && named.trim() !== ''
    const other = this.findOther(agent, named)
    if (asked && other === undefined) {
      return refuse(
        `No other agent of the session is called "${String(named)}". The other agents: ${this.otherNames(agent)}.`
      )
    }
    const shown = other === undefined ? this.agents.filter((name) => name !== agent) : [other]
    return {
      text: [
        'This is what the app sees of the other side; the agent was not asked and does not know you looked.',
        ...shown.map((name) => this.describeWork(name))
      ].join('\n\n')
    }
  }

  private takeHelpRequest(agent: string, input: Record<string, unknown>): ToolAnswer {
    const to = this.findOther(agent, input.agent)
    if (to === undefined) {
      return refuse(
        `Name the agent you ask: no other agent of the session is called "${String(input.agent ?? '')}". The other agents: ${this.otherNames(agent)}.`
      )
    }
    const text = typeof input.request === 'string' ? input.request.trim() : ''
    if (text === '') return refuse('The request is empty: say what you need from the other agent.')
    if (this.helpRequests.some((one) => one.from === agent && one.to === to)) {
      return refuse(
        `Your earlier request to ${to} still waits: one request for each agent at a time. You get a message when it is answered or declined.`
      )
    }
    // A later request to the same agent in the turn takes the place of the earlier one.
    this.holdUntilTurnEnd(agent, `help:${to}`, () => {
      this.helpRequests.push({ id: this.newId(), from: agent, to, text })
    })
    return {
      text: `Taken. The user sees the request once your turn is over and decides whether ${to} gets it. Do not wait for it in this turn: you get a message when ${to} has answered, or when the user declined.`
    }
  }

  private takeNote(agent: string, input: Record<string, unknown>): ToolAnswer {
    const text = typeof input.text === 'string' ? input.text.trim() : ''
    if (text === '') return refuse('The note is empty: write what the others should read.')
    if (text.length > MAX_NOTE_LENGTH) {
      return refuse(`The note is too long: write ${MAX_NOTE_LENGTH} characters at most.`)
    }
    // Each note of a turn is kept: none takes the place of another.
    const key = `note:${this.held.get(agent)?.size ?? 0}`
    this.holdUntilTurnEnd(agent, key, () => this.whiteboard.writeNote(agent, text))
    return { text: 'Taken. The note is on the whiteboard once your turn is over.' }
  }

  /**
   * Keeps what an agent handed in until its turn is over. A later one of the
   * same key in the turn takes the place of the earlier one.
   */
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
        shared: brief.sharedFiles ?? [],
        context: agent.privateContext ?? '',
        own: agent.privateFiles ?? []
      })
    }))
  }

  /**
   * The messages to send when the user tells agents something, by their
   * names. Each is told who else got it; an agent that is alone in the
   * session gets the words of the user as they are. Throws when no agent is
   * named, one is unknown, or nothing is said.
   */
  messagesAfterRoomMessage(to: string[], text: string): AgentMessage[] {
    const said = text.trim()
    if (said === '') throw new Error('Write the message first.')
    const names = this.agents.filter((name) => to.includes(name))
    const unknown = to.filter((name) => !this.agents.includes(name))
    if (unknown.length > 0) throw new Error(`No agent of the session is called ${unknown[0]}.`)
    if (names.length === 0) throw new Error('Choose the agents the message is for.')
    this.entries.push({ kind: 'user', to: names, text: said, time: this.now().toISOString() })
    this.tellChange()
    const everyAgent = names.length === this.agents.length
    return names.map((agent) => ({
      agent,
      text:
        this.agents.length === 1 ? said : `${recipientsLine(agent, names, everyAgent)}\n\n${said}`
    }))
  }

  /**
   * The messages to send when the user passes a help request on, or declines
   * it. Throws when the request does not wait, or the agent it is for is in a turn.
   */
  messagesAfterHelpAnswer(id: string, passOn: boolean): AgentMessage[] {
    const request = this.helpRequests.find((one) => one.id === id && !one.passedOn)
    if (request === undefined) throw new Error('This help request does not wait any more.')
    if (!passOn) {
      this.removeHelpRequest(request)
      this.tellLater(
        request.from,
        helpProblem(request.to, request.text, 'The user did not pass your request on.')
      )
      this.tellChange()
      return this.messagesForIdleAgents()
    }
    if (this.readAgentWork(request.to).working) {
      throw new Error(
        `${request.to} is in a turn: wait until it has ended, then pass the request on.`
      )
    }
    request.passedOn = true
    this.helping.set(request.to, request)
    this.tellChange()
    return [{ agent: request.to, text: helpBrief(request.from, request.text) }]
  }

  private removeHelpRequest(request: HelpRequest): void {
    const at = this.helpRequests.indexOf(request)
    if (at >= 0) this.helpRequests.splice(at, 1)
  }

  /** Keeps something to tell an agent until it is in no turn, with what it asks for, if anything. */
  private tellLater(agent: string, text: string, expects?: AgentExpectation): void {
    const kept = this.waiting.get(agent)
    this.waiting.set(agent, {
      texts: [...(kept?.texts ?? []), text],
      // Of two things asked, the later holds: it is asked of the whiteboard as it is now.
      ...(expects !== undefined
        ? { expects }
        : kept?.expects !== undefined
          ? { expects: kept.expects }
          : {})
    })
  }

  /**
   * One message for each agent that has something to be told and is in no
   * turn; `ended` is the agent whose turn has just ended, which is in none.
   */
  private messagesForIdleAgents(ended?: string): AgentMessage[] {
    const messages: AgentMessage[] = []
    for (const [agent, { texts, expects }] of [...this.waiting]) {
      if (agent !== ended && this.readAgentWork(agent).working) continue
      this.waiting.delete(agent)
      messages.push({
        agent,
        text: texts.join('\n\n'),
        ...(expects === undefined ? {} : { expects })
      })
    }
    return messages
  }

  messagesAfterAgentTurn(agent: string, end: TurnEnd, reply: string): AgentMessage[] {
    this.applyHeld(agent)
    if (reply.trim() !== '') {
      this.entries.push({ kind: 'agent', by: agent, text: reply, time: this.now().toISOString() })
    }
    // The turn that ended was the one on a help request: the agent that asked is told.
    const request = this.helping.get(agent)
    if (request !== undefined) {
      this.helping.delete(agent)
      this.removeHelpRequest(request)
      this.tellLater(
        request.from,
        end.outcome === 'done'
          ? helpAnswer(agent, request.text, reply)
          : helpProblem(
              agent,
              request.text,
              end.outcome === 'stopped'
                ? `${agent} was stopped before it answered.`
                : `${agent} could not answer: ${end.error ?? 'its turn failed.'}`
            )
      )
    }
    this.tellChange()
    return this.messagesForIdleAgents(agent)
  }

  messagesAfterEveryAgentTurn(): AgentMessage[] {
    return []
  }

  /**
   * Tells every agent that the user changed the whiteboard: each is to read
   * it again, and is reminded once when it does not. An agent in a turn is
   * told when its turn is over.
   */
  private messagesAfterBoardChange(what: string, note: string): AgentMessage[] {
    // Each change is read anew: who read the whiteboard before has not read this one.
    const reread = new Set<string>()
    this.rereadBy = reread
    const text = noteChangeBrief(what, note, this.toolNames())
    for (const agent of this.agents) {
      this.tellLater(agent, text, {
        // A later change asks anew, with its own message.
        hasAgentAnswered: () => this.rereadBy !== reread || reread.has(agent),
        reminder: noteChangeReminder(this.toolNames())
      })
    }
    this.tellChange()
    return this.messagesForIdleAgents()
  }

  /**
   * The messages to send when the user writes a note on the whiteboard: every
   * agent is told to read it. Throws when the note is empty or too long.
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
