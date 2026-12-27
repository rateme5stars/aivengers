import { USER_NAME, type RoomEntry, type RoomState } from '../../../shared/api'
import { RULES_TOOL } from '../../fence/explain'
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
  freeBrief,
  noteAddedBrief,
  noteChangeBrief,
  questionBrief,
  recipientsLine,
  WHAT_YOU_DOING_TOOL,
  WRITE_NOTE_TOOL,
  type RoomToolNames
} from './brief'

/** The most characters of a message or a reply an agent is shown of another agent. */
export const MAX_SHOWN_LENGTH = 4000

/** What the room of a session was at when it was closed, to go on from there. */
export type KeptRoom = Pick<RoomState, 'entries'>

export interface FreeOptions {
  /** The names of the agents, in the order of the session. */
  agents: string[]
  whiteboard: Whiteboard
  /** What an agent is at now, read from the side of the CLIs. */
  readAgentWork: (agent: string) => AgentWork
  /** The room as it was when a kept session was closed. */
  kept?: KeptRoom
  now?: () => Date
}

const refuse = (text: string): ToolAnswer => ({ text, failed: true })

const cut = (text: string): string =>
  text.length <= MAX_SHOWN_LENGTH ? text : `${text.slice(0, MAX_SHOWN_LENGTH)}\n[… cut here]`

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
  private readonly agents: string[]
  private readonly whiteboard: Whiteboard
  private readonly readAgentWork: (agent: string) => AgentWork
  private readonly now: () => Date
  private readonly entries: RoomEntry[]
  /** What an agent is told once it is in no turn, by its name. */
  private readonly waiting = new Map<string, string[]>()
  /** What each agent handed in during the turn it is in, by a key: applied when the turn is over. */
  private readonly held = new Map<string, Map<string, () => void>>()
  /** The question each agent answers now, by the name of the agent that was asked. */
  private readonly asked = new Map<string, { from: string; answer: (answer: ToolAnswer) => void }>()
  private tellChange: () => void = () => {}
  private sendMessages: (messages: AgentMessage[]) => void = () => {}

  constructor(options: FreeOptions) {
    this.agents = [...options.agents]
    this.whiteboard = options.whiteboard
    this.readAgentWork = options.readAgentWork
    this.now = options.now ?? (() => new Date())
    this.entries = (options.kept?.entries ?? []).map((entry) => ({ ...entry }))
  }

  listenToChanges(listener: () => void): void {
    this.tellChange = listener
  }

  listenToMessages(listener: (messages: AgentMessage[]) => void): void {
    this.sendMessages = listener
  }

  /** The room, for the window to show and for the app to keep. */
  roomState(): RoomState {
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
      note: WRITE_NOTE_TOOL
    }
  }

  toolsFor(agent: string): AgentTool[] {
    const others = this.agents.filter((name) => name !== agent)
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
      }
    ]
    // An agent that is alone has nobody to ask.
    if (others.length === 0) return board
    const names = others.map((name) => `"${name}"`).join(', ')
    return [
      {
        name: WHAT_YOU_DOING_TOOL,
        title: 'Ask another agent a question',
        description: `Asks another agent of the session a question while you work: what it does, what it did, what it knows. It answers in a turn of its own and its answer is the result of this call, so the call lasts as long as the answer takes. An agent that is in a turn is not asked: you get what the app sees of its work instead. The question and the answer show in the room. The other agents: ${names}.`,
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

  /**
   * Asks another agent the question of an agent, and answers when the other
   * ended its turn. An agent that is in a turn, or answers a question
   * already, is not asked: what the app sees of its work is the answer.
   */
  private askAgent(
    agent: string,
    input: Record<string, unknown>
  ): ToolAnswer | Promise<ToolAnswer> {
    const to = this.findOther(agent, input.agent)
    if (to === undefined) {
      return refuse(
        `Name the agent you ask: no other agent of the session is called "${String(input.agent ?? '')}". The other agents: ${this.otherNames(agent)}.`
      )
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
      for (const other of this.agents) {
        if (other !== agent) {
          this.tellLater(other, noteAddedBrief(agent, `N${note.number}. ${note.text}`))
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

  /** Keeps something to tell an agent until it is in no turn. */
  private tellLater(agent: string, text: string): void {
    this.waiting.set(agent, [...(this.waiting.get(agent) ?? []), text])
  }

  /**
   * One message for each agent that has something to be told and is in no
   * turn; `ended` is the agent whose turn has just ended, which is in none.
   */
  private messagesForIdleAgents(ended?: string): AgentMessage[] {
    const messages: AgentMessage[] = []
    for (const [agent, texts] of [...this.waiting]) {
      if (agent !== ended && this.readAgentWork(agent).working) continue
      this.waiting.delete(agent)
      messages.push({ agent, text: texts.join('\n\n') })
    }
    return messages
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
    return this.messagesForIdleAgents(agent)
  }

  /**
   * Tells every agent that the user changed the whiteboard, with the note it
   * is about: none has to read the whiteboard for it. An agent in a turn is
   * told when its turn is over.
   */
  private messagesAfterBoardChange(what: string, note: string): AgentMessage[] {
    const text = noteChangeBrief(what, note)
    for (const agent of this.agents) this.tellLater(agent, text)
    this.tellChange()
    return this.messagesForIdleAgents()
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
