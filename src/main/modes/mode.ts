import type { QuestionsForUser } from '../../shared/api'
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

/** A message for one agent: it opens a turn of that agent. */
export interface AgentMessage {
  /** The name of the agent the message is for. */
  agent: string
  text: string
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
   * failed, or it was stopped. `reply` is all it wrote in that turn.
   */
  messagesAfterAgentTurn(agent: string, end: TurnEnd, reply: string): AgentMessage[]
  /**
   * The messages to send when no agent that discusses is in a turn any more.
   * `lastReplies` is all each of them wrote in its last turn, by the name of
   * the agent. An agent with a role of its own, such as the secretary, is not
   * among them, and the end of its turn does not bring this moment.
   */
  messagesAfterEveryAgentTurn(lastReplies: ReadonlyMap<string, string>): AgentMessage[]
  /** The questions of the agents that wait for the user; undefined while none do. */
  questionsForUser(): QuestionsForUser | undefined
  /**
   * Keeps what the user wrote so far for the questions that wait, without
   * sending it. Nothing is kept when no question waits.
   */
  keepDraftAnswers(answers: string[]): void
  /**
   * The messages to send when the user answered the questions that wait: one
   * answer for each, in their order, an empty one for a question left without
   * an answer. Throws when no question waits, or the answers do not match.
   */
  messagesAfterUserAnswers(answers: string[]): AgentMessage[]
}
