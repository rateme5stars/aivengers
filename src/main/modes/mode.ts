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
  /** What each agent alone is given. */
  agents: AgentBrief[]
  /** What every agent is told; absent when the user wrote nothing for all. */
  sharedContext?: string
  /** The files every agent was given, each by its whole path. */
  sharedFiles?: string[]
}

/**
 * What a message asks an agent to do in a way the code can check: the agent
 * says it did by calling a tool of the app, and the mode knows whether the
 * call came. The orchestrator asks when the turn of the agent ended.
 */
export interface AgentExpectation {
  /** Whether the agent did what the message asks; asked when its turn ended. */
  isMet(): boolean
  /** What the agent is told each time its turn ended well and it did not, a few times at most. */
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
 * A way to work in a session: the rules of the game. A mode decides what is
 * said, to whom and when; it sends nothing itself. The orchestrator asks it
 * at each moment below and sends what it answers, and sends what the mode
 * hands it between those moments.
 */
export interface Mode {
  /** The tools one agent has beside the rules of the fence, by the name of the agent. */
  toolsFor(agent: string): AgentTool[]
  /** The messages that start the session. */
  messagesAtStart(brief: SessionBrief): AgentMessage[]
  /**
   * The messages to send when one agent ended its turn: it is done, it
   * failed, or it was stopped. `reply` is all it wrote in that turn. A turn
   * that ended well without what its message expected is not told here at
   * once: the agent is reminded first, and the turn told is that of the last reminder.
   */
  messagesAfterAgentTurn(agent: string, end: TurnEnd, reply: string): AgentMessage[]
  /**
   * Calls `listener` each time something the window shows of the mode
   * changed, such as when an agent handed something in with a tool. The
   * orchestrator listens: every event of the session goes through it.
   */
  listenToChanges(listener: () => void): void
  /**
   * Calls `listener` with messages that come at no moment above, such as
   * when an agent asks another one with a tool. The orchestrator listens and
   * sends them; one that cannot go is told as a turn that failed.
   */
  listenToMessages(listener: (messages: AgentMessage[]) => void): void
}
