import type { AnswerChange, QnaState } from '../../shared/api'
import type { ModeFence } from '../fence/rules'
import type { TurnEnd } from '../session/live'
import type { AgentTool } from '../tools/server'

/** What one agent alone is given when the session starts. */
export interface AgentBrief {
  /** The name of the agent in the session. */
  name: string
  /** The CLI behind the agent, as the user knows it: "Claude Code". */
  cli: string
  /** What only this agent is told; the others do not see it. */
  privateContext?: string
  /** The files only this agent was given, each by its whole path. */
  privateFiles?: string[]
}

/** What the user gave when the session starts. */
export interface SessionBrief {
  /** What the user wants, as typed: every agent gets it. */
  goal: string
  /** The files every agent was given, each by its whole path. */
  sharedFiles?: string[]
  /** What each agent alone is given. */
  agents: AgentBrief[]
}

/**
 * What a message asks an agent to do in a way the code can check: the agent
 * says it did by calling a tool of the app, and the mode knows whether the
 * call came. The orchestrator asks when the turn of the agent ended.
 */
export interface AgentExpectation {
  /** Whether the agent did what the message asks; asked when its turn ended. */
  hasAgentAnswered(): boolean
  /** What the agent is told, once, when its turn ended well and it did not. */
  reminder: string
}

/** A message for one agent: it opens a turn of that agent. */
export interface AgentMessage {
  /** The name of the agent the message is for. */
  agent: string
  text: string
  /** What the agent owes by the end of the turn, when the message asks for something. */
  expects?: AgentExpectation
}

/**
 * A way to work in a session, such as Greenfield Discuss: the rules of the game. A mode
 * decides what is said, to whom and when; it sends nothing itself. The
 * orchestrator asks it at each moment below and sends what it answers.
 */
export interface Mode {
  /** What the mode chooses of the fence the CLIs run in. */
  readonly fence: ModeFence
  /**
   * The tools one agent has beside the rules of the fence, by the name of the
   * agent: a mode gives a role its own tools this way.
   */
  toolsFor(agent: string): AgentTool[]
  /** The messages that start the session. */
  messagesAtStart(brief: SessionBrief): AgentMessage[]
  /**
   * The messages to send when one agent ended its turn: it is done, it
   * failed, or it was stopped. `reply` is all it wrote in that turn. A turn
   * that ended well without what its message expected is not told here at
   * once: the agent is reminded first, and the turn told is that of the reminder.
   */
  messagesAfterAgentTurn(agent: string, end: TurnEnd, reply: string): AgentMessage[]
  /**
   * The messages to send when no agent that discusses is in a turn any more.
   * `lastReplies` is all each of them wrote in its last turn, by the name of
   * the agent. An agent with a role of its own, such as the secretary, is not
   * among them, and the end of its turn does not bring this moment.
   */
  messagesAfterEveryAgentTurn(lastReplies: ReadonlyMap<string, string>): AgentMessage[]
  /**
   * Calls `listener` each time something the window shows of the mode
   * changed, such as when an agent handed its questions in with a tool. The
   * orchestrator listens: every event of the session goes through it.
   */
  listenToChanges(listener: () => void): void
}

/** A mode in which the agents ask the user questions, round after round. */
export interface QnaMode extends Mode {
  /** Where the questions of the agents are, for the window to show. */
  qnaState(): QnaState
  /**
   * The messages to send when the user asked for the questions handed in so
   * far to be gathered into one list. Throws when there is none to gather.
   */
  messagesAfterMergeRequest(): AgentMessage[]
  /**
   * The messages to send when the user left questions of the list that waits
   * to the secretary, by their place in the list, from 0, with what the user
   * wrote so far for the list. Throws when that cannot be done now.
   */
  messagesAfterDecideRequest(questions: number[], answers: string[]): AgentMessage[]
  /**
   * Keeps what the user wrote so far for the questions that wait, without
   * sending it. Nothing is kept when no question waits.
   */
  keepDraftAnswers(answers: string[]): void
  /**
   * The messages to send when the user answered the questions that wait: one
   * answer for each, in their order. Throws when no question waits, the
   * answers do not match, or one is empty.
   */
  messagesAfterUserAnswers(answers: string[]): AgentMessage[]
  /**
   * The messages to send when the user hands in changes to answers that are
   * on the whiteboard. Throws when they cannot be taken.
   */
  messagesAfterChangeRequest(changes: AnswerChange[]): AgentMessage[]
  /** The messages to send when the user has the changes that wait written as they are. */
  messagesAfterSaveRequest(): AgentMessage[]
  /** Drops the changes that wait. Throws when there are none, or they are being checked. */
  dropAnswerChanges(): void
}

/** Whether a mode has rounds of questions. */
export const isQnaMode = (mode: Mode): mode is QnaMode => 'qnaState' in mode
