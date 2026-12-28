// The contract between the interface and the main process: the only requests
// the interface can make. The preload turns each method into an IPC call, and
// the main process answers it. Both sides import this file.

/** A folder on this computer that the user opened in the app. */
export interface Project {
  /** The name the user gave the project, or else the name of its folder. */
  name: string
  path: string
}

/** A path of a project that the user closed to the agents. */
export interface ClosedPath {
  /** From the project folder, with "/" between the names. */
  path: string
  /** Why it is closed, in the user's words. */
  why?: string
}

/** Whether this system holds the agents to the paths closed to them. */
export interface FenceState {
  enforced: boolean
  platform: string
}

/** A file or a folder inside a project. */
export interface FolderEntry {
  name: string
  /** From the project folder, with "/" between the names. */
  path: string
  dir: boolean
}

/** An agent the app can drive, through its CLI. */
export interface AgentRef {
  name: string
  /** The name of its product. */
  title: string
  /** The command of its CLI. */
  binary: string
  /** False when its CLI is not installed: the agent cannot take part. */
  available: boolean
}

/** A model an agent can run on, as its CLI lists it. */
export interface ModelOption {
  id: string
  label: string
  description?: string
  /** The reasoning efforts it takes, in the CLI's order; empty when the CLI names none for it. */
  efforts: string[]
  defaultEffort?: string
  /**
   * For a CLI that lists each model once per effort, as its own model: the
   * id it takes for each effort. Without it, `id` goes with the effort.
   */
  effortIds?: Record<string, string>
  /** The model the CLI uses when none is named. */
  isDefault?: boolean
}

/** A permission mode of an agent's CLI. */
export interface ModeOption {
  id: string
  label: string
  description?: string
}

/** One limit of the user's plan, and how much of it is used. */
export interface UsageWindow {
  label: string
  usedPercent: number
  /** When it starts again, as ISO text. */
  resetsAt?: string
}

export interface Usage {
  /** The plan, as the CLI names it. */
  plan?: string
  windows: UsageWindow[]
}

/** The parts of a catalog. */
export type CatalogPart = 'models' | 'modes' | 'usage'

/**
 * What an agent's CLI offers and how much of the plan is left, each part as
 * the CLI itself reports it. A part it could not report stays empty, and the
 * reason is in `problems`.
 */
export interface AgentCatalog {
  name: string
  models: ModelOption[]
  modes: ModeOption[]
  usage: Usage
  problems: Partial<Record<CatalogPart, string>>
}

/** The fewest agents a session runs with: one alone works as its CLI does in a terminal. */
export const MIN_AGENTS = 1

/**
 * One agent of a session, as the user set it up. Several agents may run on
 * the same CLI. A field is empty only when the CLI offers nothing for it.
 */
export interface AgentSetting {
  /** The CLI it runs on: "claude", "codex"… */
  brand: string
  /** What the user calls it; no other agent of the session has the same name. */
  name: string
  model: string
  effort: string
  mode: string
  /** What only this agent is told when the session starts. */
  context?: string
  /**
   * The files only this agent gets when the session starts: where they are on this
   * computer in a start request, their names in the session's own copy after.
   */
  files?: string[]
}

/** One agent of a session, with the product name of its CLI. */
export type SessionAgent = AgentSetting & { title: string }

/**
 * Where an agent stands in a session. `present`: it takes messages.
 * `joining`: it takes the place of another agent and is not in before its
 * first turn is done. `break`: the user put it on a break; it comes back
 * with the next message the user sends it by name. `away`: its last turn
 * failed; it comes back with its next turn that does not fail. `left`: it
 * is out for good, and its name is never used again in the session.
 */
export type Presence = 'present' | 'joining' | 'break' | 'away' | 'left'

/** An agent of a session as the room knows it now. */
export interface RoomAgent extends SessionAgent {
  presence: Presence
  /** The agent its work was handed over to, while it is away. */
  handedTo?: string
}

/** What can change of an agent while the session runs. */
export type AgentChange = Pick<AgentSetting, 'model' | 'effort' | 'mode'>

/** What the form sends when the user presses Start session. */
export interface StartRequest {
  project: Project
  /** The agents, with what the user chose for each. */
  agents: AgentSetting[]
  /** What every agent is told when the session starts. */
  context?: string
  /** The files every agent gets when the session starts, where they are on this computer. */
  files?: string[]
  /**
   * True when the user chose that no fence holds the agents of this session:
   * each CLI then runs as it does in a terminal.
   */
  unfenced?: boolean
}

/**
 * A session: the agents know of each other and do what the user tells them
 * in its room. It is kept when it closes, and goes only when the user deletes it.
 */
export interface Session {
  id: string
  project: Project
  /** How it works: the app has one way for now. A kept session of another way is not shown. */
  mode: 'free'
  /** The name the user gave it. */
  title?: string
  /**
   * Every agent that is or was in it, in the order they came, each with the
   * product name of its CLI. An agent that left stays in the list.
   */
  agents: SessionAgent[]
  /** What every agent was told when it started. */
  context?: string
  /** The files every agent got when it started: their names in the session's own copy. */
  files?: string[]
  /**
   * The user started it without a fence: its agents run as in a terminal,
   * and nothing holds them to the paths closed in the project. It stays so
   * for as long as the session is kept.
   */
  unfenced?: true
  /** When it started, as an ISO time. */
  startedAt: string
}

/** A kept session, as the list of a project shows it. */
export interface SessionInfo {
  id: string
  /** Its name: the one the user gave it, or the one every session starts with. */
  title: string
  /** Each with the product name of its CLI. */
  agents: { brand: string; name: string; title: string }[]
  startedAt: string
  /** When something last happened in it, as an ISO time. */
  updatedAt: string
}

/** The session, or every reason it could not start, in words for the user. */
export type StartResult = { session: Session } | { problems: string[] }

/**
 * The tokens of one turn, as the CLI of the agent counted them. The four
 * counts do not overlap: their sum is all the turn used.
 */
export interface TurnUsage {
  /** Tokens the model read that came from no cache. */
  input: number
  /** Tokens the model wrote, with those of its reasoning. */
  output: number
  /** Tokens the model read from a cache. */
  cacheRead: number
  /** Tokens written to a cache. */
  cacheWrite: number
  /** What the CLI says the turn cost, in US dollars, when it says. */
  costUsd?: number
}

/** One thing an agent was given or did, in the order it came. */
export type Activity =
  /** A message the user sent it. */
  | { kind: 'sent'; text: string }
  /** What it wrote. */
  | { kind: 'text'; text: string }
  /** A tool it called, with what it was called on: a file, a command… */
  | { kind: 'tool'; tool: string; detail: string; toolId?: string }
  /** The end of a tool call, and whether it failed. */
  | { kind: 'tool_done'; toolId: string; failed: boolean }
  /** What the agent's CLI asked the user's permission for, and the user refused. */
  | { kind: 'refused'; tool: string; detail: string }
  /** What went wrong. */
  | { kind: 'error'; text: string }
  /**
   * The end of a turn: the agent waits for the next message. `ms` is how
   * long the turn ran, from the message to its end; `usage` the tokens its
   * CLI counted for it, when it counted; `context` how many tokens the
   * conversation of the agent holds at this end, as its CLI says; `failed` is
   * there when the turn ended failed. All absent in a session kept before.
   */
  | { kind: 'turn_end'; ms?: number; usage?: TurnUsage; context?: number; failed?: true }

/** What an agent's CLI asks the user's permission for, while its turn waits. */
export interface PermissionAsk {
  tool: string
  /** What it works on, in one line. */
  detail: string
  /** The whole command, when it would run one. */
  command?: string
  /** The files or folders it would work on. */
  paths?: string[]
}

/** A permission an agent waits for: the user allows or refuses it by its id. */
export interface PermissionRequest extends PermissionAsk {
  id: string
}

/**
 * Whether an agent waits for a message or works on one. `failed` is waiting
 * too, after a turn that failed: the agent takes its next message as any other.
 */
export type AgentStatus = 'waiting' | 'working' | 'failed'

/** One agent of the running session, as the window shows it. */
export interface AgentView {
  status: AgentStatus
  activity: Activity[]
  /** Its model, effort and mode now: the user may change them while it runs. */
  setting: AgentChange
  /**
   * The id its CLI gives the conversation, once the CLI tells it: the user can
   * go on with it in a terminal, e.g. `claude --resume <id>` in the project folder.
   */
  sessionId?: string
  /** What it asks the user's permission for, the first asked first; none when absent. */
  permissions?: PermissionRequest[]
}

/** What the window shows of a running session: each agent, by its name. */
export interface SessionSnapshot {
  /** The id of the session it shows: several sessions run at once, one for each project. */
  session: string
  /** Grows with each snapshot: of two snapshots, the one with the larger number is newer. */
  version: number
  agents: Record<string, AgentView>
}

/** A note on the whiteboard: the user or an agent wrote it for everyone to read. */
export interface Note {
  /** Its number on the whiteboard, from 1: a note that is removed leaves its number unused. */
  number: number
  /** Who wrote it: the name of an agent, or USER_NAME. */
  by: string
  text: string
}

/** What the user is called where the user and the agents are named side by side. */
export const USER_NAME = 'You'

/** One thing said in the room of a session. */
export type RoomEntry =
  /** What the user told agents, with the names of those that got it; `everyone` when all in the session did. */
  | { kind: 'user'; to: string[]; text: string; time: string; everyone?: boolean }
  /** All an agent wrote in a turn that ended. */
  | { kind: 'agent'; by: string; text: string; time: string }
  /** What one agent asked another while it worked; the answer is what the other wrote next. */
  | { kind: 'question'; by: string; to: string; text: string; time: string }
  /** A turn of an agent that failed, with why. */
  | { kind: 'failed'; by: string; text: string; time: string }
  /** What happened to the agents of the session: one came, left, rests, took work over. */
  | { kind: 'event'; text: string; time: string; failed?: boolean }

/** The room of a session: what was said in it, and what waits for the user. */
export interface RoomState {
  entries: RoomEntry[]
  /** The notes on the whiteboard, the oldest first. */
  notes: Note[]
  /** Every agent that is or was in the session, with where it stands now. */
  agents: RoomAgent[]
}

/** A terminal of a session: a shell of the user in the project folder. */
export interface TerminalInfo {
  id: string
  /** What the window calls it: "Terminal 1". */
  title: string
}

/** What a terminal tells the window: what its shell wrote, or that the shell ended by itself. */
export type TerminalEvent = { kind: 'data'; text: string } | { kind: 'exit' }

/** The channel on which the main process says what a terminal of a session wrote. */
export const TERMINAL_CHANNEL = 'session:terminal'

/** The channel on which the main process says what changed in the room of a session. */
export const ROOM_CHANNEL = 'session:room'

/** The channel on which the main process sends each new snapshot of the session. */
export const SNAPSHOT_CHANNEL = 'session:snapshot'

/** What the main process tells the window without being asked. */
export interface ApiEvents {
  /** Calls `listener` with each new snapshot of every running session; returns how to stop. */
  onSnapshot(listener: (snapshot: SessionSnapshot) => void): () => void
  /** Calls `listener` when the room of a session changes. Returns how to stop. */
  onRoom(listener: (session: string, state: RoomState) => void): () => void
  /** Calls `listener` with what a terminal of a session wrote, or that it ended. Returns how to stop. */
  onTerminal(
    listener: (session: string, terminal: string, event: TerminalEvent) => void
  ): () => void
}

/** What the bridge answers itself, without asking the main process. */
export interface ApiLocal {
  /** Where a file dropped on the page is on this computer; empty when it is no file of it. */
  filePathOf(file: File): string
}

export interface Api {
  /** Asks the user for a folder and opens it. Null when the user cancels. */
  openProject(): Promise<Project | null>
  /** The projects opened before, the most recent first. */
  recentProjects(): Promise<Project[]>
  /** Opens a project of the recent list again. Null when it is no longer there. */
  reopenProject(path: string): Promise<Project | null>
  /** Gives a project a name of its own; an empty name goes back to the folder's. */
  renameProject(path: string, name: string): Promise<Project | null>
  /**
   * Takes a project off the list, and deletes its kept sessions as
   * `deleteSession` does, with the conversation each agent has in its own CLI.
   * Its folder is not touched. Returns the list left.
   */
  removeProject(path: string): Promise<Project[]>
  /** The entries of a folder of an open project; the empty path is the project folder. */
  listFolder(project: string, path: string): Promise<FolderEntry[]>
  /** Opens the folder of an open project in the file manager of the system: Finder, Explorer… */
  showProjectFolder(project: string): Promise<void>
  /** The paths of a project that the agents cannot reach. */
  closedPaths(project: string): Promise<ClosedPath[]>
  /**
   * Closes these paths of a project to the agents, in place of the ones
   * before. An agent that runs keeps its fence until its CLI starts again.
   */
  setClosedPaths(project: string, closed: ClosedPath[]): Promise<ClosedPath[]>
  /** Whether this system holds the agents to the paths closed to them. */
  fenceState(): Promise<FenceState>
  /** The agents, and whether the CLI of each one is installed on this computer. */
  listAgents(): Promise<AgentRef[]>
  /** What the CLI of an agent offers: its models, its modes and the usage of the plan. */
  readCatalog(name: string): Promise<AgentCatalog>
  /** Asks the user for files; none when the user cancels. */
  pickFiles(): Promise<string[]>
  /**
   * Checks again what a session needs, then starts it. A session of the same
   * project that runs ends first: one project runs one session at a time.
   */
  startSession(request: StartRequest): Promise<StartResult>
  /**
   * Adds an agent to a running session: it is told of the session, and the
   * others of it. Returns every reason it cannot be added; none when it was.
   */
  addAgent(session: string, agent: AgentSetting): Promise<string[]>
  /**
   * Takes an agent out of a running session for good: its conversation in its
   * CLI is deleted. With `handOverTo`, that agent goes on with its work: the
   * agent that leaves writes the handover first, when its CLI can.
   */
  removeAgent(session: string, agent: string, handOverTo?: string): Promise<void>
  /**
   * Puts a new agent in the place of one of a running session, with its work
   * when `handOver`. The old one leaves once the new one is in; it stays when
   * the new one could not start. Returns every reason the swap cannot start.
   */
  swapAgent(
    session: string,
    agent: string,
    next: AgentSetting,
    handOver: boolean
  ): Promise<string[]>
  /**
   * Puts an agent on a break: its CLI stops and keeps its conversation. It
   * gets no message until the user sends it one by name, and is then told
   * what it missed.
   */
  startAgentBreak(session: string, agent: string): Promise<void>
  /** Hands the work of an agent whose turn failed over to another agent of the session. */
  handOverWork(session: string, from: string, to: string): Promise<void>
  /** Stops the turn an agent of a running session is in. */
  stopAgent(session: string, agent: string): Promise<void>
  /** Changes the model, effort or mode of an agent; its next turn runs with them. */
  configureAgent(session: string, agent: string, change: AgentChange): Promise<void>
  /** Allows or refuses what an agent asks permission for, by the id of its request. */
  answerPermission(session: string, agent: string, id: string, allow: boolean): Promise<void>
  /** A running session as it is now; null when it does not run. */
  sessionSnapshot(session: string): Promise<SessionSnapshot | null>
  /** The room of a running session; null when it does not run. */
  sessionRoom(session: string): Promise<RoomState | null>
  /**
   * Tells agents of a session something, by their names: each answers
   * in a turn of its own, and is told who else got it. Refused when one of
   * them is in a turn.
   */
  sendRoomMessage(session: string, agents: string[], text: string): Promise<void>
  /**
   * Opens one more terminal of a running session: a shell of the user in the
   * project folder, of the size the window shows. No fence holds it.
   */
  openTerminal(session: string, cols: number, rows: number): Promise<TerminalInfo>
  /** The terminals of a running session that are open, the oldest first. */
  listTerminals(session: string): Promise<TerminalInfo[]>
  /** The end of what a terminal wrote so far, for a window that shows it later. */
  readTerminalOutput(session: string, terminal: string): Promise<string>
  /** Sends what the user typed to a terminal. */
  writeToTerminal(session: string, terminal: string, text: string): Promise<void>
  /** Tells a terminal how many columns and rows the window shows. */
  resizeTerminal(session: string, terminal: string, cols: number, rows: number): Promise<void>
  /** Closes a terminal: its shell ends. */
  closeTerminal(session: string, terminal: string): Promise<void>
  /**
   * Writes a note of the user on the whiteboard of a session. Every
   * agent is sent the note: at once, or when its turn is over.
   */
  writeNote(session: string, text: string): Promise<void>
  /** Removes a note from the whiteboard of a session, by its number; every agent is told as for a new note. */
  removeNote(session: string, note: number): Promise<void>
  /** Ends a running session: the CLI of every agent stops. The session is kept. */
  closeSession(session: string): Promise<void>
  /** The kept sessions of a project, the most recent first. */
  listSessions(project: string): Promise<SessionInfo[]>
  /**
   * Opens a kept session again: each agent goes on with its conversation. A
   * session of the same project that runs ends first.
   */
  openSession(id: string): Promise<Session>
  /** Names a kept session; an empty name goes back to the one it started with. */
  renameSession(id: string, title: string): Promise<SessionInfo>
  /**
   * Deletes a kept session, and the conversation each of its agents has in
   * its own CLI. Nothing is deleted from the project folder.
   */
  deleteSession(id: string): Promise<void>
}

// Types vanish when the code is built, so the names are listed once more for
// the code that runs. The type makes this list exactly the methods of Api.
const METHODS: Record<keyof Api, true> = {
  openProject: true,
  recentProjects: true,
  reopenProject: true,
  renameProject: true,
  removeProject: true,
  listFolder: true,
  showProjectFolder: true,
  closedPaths: true,
  setClosedPaths: true,
  fenceState: true,
  listAgents: true,
  readCatalog: true,
  pickFiles: true,
  startSession: true,
  addAgent: true,
  removeAgent: true,
  swapAgent: true,
  startAgentBreak: true,
  handOverWork: true,
  stopAgent: true,
  configureAgent: true,
  answerPermission: true,
  sessionSnapshot: true,
  sessionRoom: true,
  sendRoomMessage: true,
  openTerminal: true,
  listTerminals: true,
  readTerminalOutput: true,
  writeToTerminal: true,
  resizeTerminal: true,
  closeTerminal: true,
  writeNote: true,
  removeNote: true,
  closeSession: true,
  listSessions: true,
  openSession: true,
  renameSession: true,
  deleteSession: true
}

export const API_METHODS = Object.keys(METHODS) as (keyof Api)[]

/** The IPC channel of a method. */
export function channelOf(method: keyof Api): string {
  return `api:${method}`
}
