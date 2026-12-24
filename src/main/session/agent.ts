import type { Activity, AgentChange, PermissionAsk } from '../../shared/api'

/**
 * The road to one agent of a session: its own CLI, running in the folder of
 * the project, as if the user opened a terminal there and typed the command.
 * Several agents on one CLI are several of these, each with its own
 * conversation; they share the user's account, settings and files.
 */
export interface AgentRoad {
  /**
   * Sends a message and waits for the agent's answer to it: one turn. What
   * the agent writes and does on the way goes to the listener the road was
   * opened with.
   */
  sendMessage(text: string): Promise<string>
  /** Stops the turn the agent is in: `send` then ends. */
  stopTurn(): Promise<void>
  /** Changes the model, effort or mode; the CLI takes them for what comes next. */
  changeSetting(change: AgentChange): Promise<void>
  /** Ends the CLI of the agent. */
  closeCli(): void
}

/** The app's tools for an agent: an MCP server on this machine, by its name. */
export interface AgentToolsServer {
  name: string
  url: string
  /** The names of its tools: the agent calls them without asking the user. */
  tools: string[]
}

/** Hears what the CLI of an agent tells. */
export interface Listener {
  /** What the agent writes and does during a turn. */
  activity: (activity: Activity) => void
  /** The id the CLI gives the conversation, as soon as it tells it. */
  session: (id: string) => void
  /**
   * Asks the user's permission for what the agent would do: true when the
   * user allows it, false when the user refuses it, undefined when nobody
   * answers any more, as the turn stopped or the session closed. The CLI
   * withdraws its question with `signal`. A road with nobody to ask refuses.
   */
  ask: (request: PermissionAsk, signal?: AbortSignal) => Promise<boolean | undefined>
}
