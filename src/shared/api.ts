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
  /** Set for a file whose name says it holds a secret, such as ".env": the fence closes it to the agents. */
  secret?: true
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

/** The fewest agents a session runs with: the agents work together, so one is not enough. */
export const MIN_AGENTS = 2
/** A free session runs with one agent alone, as a CLI in a terminal does. */
export const MIN_AGENTS_FREE = 1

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
  /** What only this agent is told with the goal. */
  context?: string
  /**
   * The files only this agent gets with the goal: where they are on this
   * computer in a start request, their names in the session's own copy after.
   */
  files?: string[]
}

/** The name of the secretary in every session that has one; no agent takes it. */
export const SECRETARY_NAME = 'Secretary'

/**
 * The secretary of a session, as the user set it up: the CLI it runs on and
 * what was chosen for it. It is no member of the discussion: it carries what
 * the agents ask up to the user.
 */
export type SecretarySetting = Pick<AgentSetting, 'brand' | 'model' | 'effort' | 'mode'>

/** What can change of an agent while the session runs. */
export type AgentChange = Pick<AgentSetting, 'model' | 'effort' | 'mode'>

/**
 * How a session works. Greenfield: the project starts from an empty folder,
 * and the agents write its plan from the idea of the user. Free: no workflow;
 * the agents know of each other and do what the user tells them, as in a terminal.
 */
export type SessionMode = 'greenfield' | 'free'

/** What the form sends when the user presses Start session. */
export interface StartRequest {
  project: Project
  mode: SessionMode
  /** What the user wants, as typed. Empty in a free session: the user says it in the room. */
  goal: string
  /** The files every agent gets with the goal, where they are on this computer. */
  files?: string[]
  /** The agents, with what the user chose for each. */
  agents: AgentSetting[]
  /** The secretary: every session has one, except a free session, which has none. */
  secretary?: SecretarySetting
  /** The limits on the questions of the agents, when the user set some. */
  limits?: QuestionLimits
}

/**
 * The limits the user sets on the questions of the agents. Each is a whole
 * number from 1; one left out is no limit. The agents are told them, and
 * the app holds them to both.
 */
export interface QuestionLimits {
  /** The most questions an agent asks in one round. */
  maxQuestions?: number
  /** The number of rounds of questions: after the last, the agents ask nothing more. */
  maxRounds?: number
}

/**
 * A session: each agent gets the goal, as the user wrote it, when it starts.
 * It is kept when it closes, and goes only when the user deletes it.
 */
export interface Session {
  id: string
  project: Project
  /** How it works; a session kept before the app had modes has none. */
  mode?: SessionMode
  goal: string
  /** The files every agent got with the goal: their names in the session's own copy. */
  files?: string[]
  /** The name the user gave it; without one, the first line of its goal names it. */
  title?: string
  /** Each with the product name of its CLI. */
  agents: (AgentSetting & { title: string })[]
  /**
   * The secretary, named SECRETARY_NAME, and not among `agents`. Absent only
   * in a session kept before every session had one.
   */
  secretary?: AgentSetting & { title: string }
  /** The limits on the questions of the agents, when the user set some. */
  limits?: QuestionLimits
  /** When it started, as an ISO time. */
  startedAt: string
}

/** A kept session, as the list of a project shows it. */
export interface SessionInfo {
  id: string
  /** Its name: the one the user gave it, or the first line of its goal. */
  title: string
  goal: string
  /** Each with the product name of its CLI. */
  agents: { brand: string; name: string; title: string }[]
  startedAt: string
  /** When something last happened in it, as an ISO time. */
  updatedAt: string
}

/** The session, or every reason it could not start, in words for the user. */
export type StartResult = { session: Session } | { problems: string[] }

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
  /** The end of a turn: the agent waits for the next message. */
  | { kind: 'turn_end' }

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

/** Whether an agent waits for a message or works on one. */
export type AgentStatus = 'waiting' | 'working'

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

/** One question the agents ask the user, after those that ask the same were merged. */
export interface QuestionForUser {
  text: string
  /** Answers the secretary suggests: the user picks one with a click, or writes another. */
  suggestedAnswers?: string[]
  /** The agents that asked it, by name, in the order of the session. */
  askedBy: string[]
}

/** What the secretary decided for one question, in the user's place. */
export interface SecretaryDecision {
  /** The answer it decided. */
  answer: string
  /** Why, in a sentence: for the user who reviews it. It does not go on the whiteboard. */
  reason: string
}

/** The questions that wait for the user to answer, as one list. */
export interface QuestionsList {
  questions: QuestionForUser[]
  /** Why nobody merged them, when the secretary could not. */
  problem?: string
  /**
   * What the user wrote so far and did not send, one for each question: kept,
   * so that it is there when the session opens again. Absent when nothing was written.
   */
  draftAnswers?: string[]
  /**
   * What the secretary decided in the user's place, by the place of the
   * question in the list, from 0. The user can still change it before sending.
   */
  decisions?: Record<number, SecretaryDecision>
  /** The questions the secretary decides now, by their place in the list, from 0. */
  deciding?: number[]
  /** Why the secretary decided nothing, when it could not. */
  decideProblem?: string
}

/**
 * What an agent handed in for a round of questions, with a tool of the app:
 * its questions, or that it has none. An agent that handed in nothing has no
 * signal: it works still, it failed, or it did not do what it was told.
 */
/** A new answer for a question that is on the whiteboard; `round` and `question` are its places, from 0. */
export interface AnswerChange {
  round: number
  question: number
  answer: string
}

/** An answer the secretary says cannot hold beside another, once the changes of the user are written. */
export interface AnswerConflict {
  /** The places of the answer it would change, from 0. */
  round: number
  question: number
  /** The answer it conflicts with, in the secretary's words. */
  conflictsWith: string
  reason: string
  proposedAnswer: string
}

/**
 * Changes of the user to the whiteboard that are not written yet: the
 * secretary checks them first, and no agent is told before.
 */
export interface AnswerReview {
  changes: AnswerChange[]
  /** Set while the secretary checks them. */
  reviewing: boolean
  /** What the secretary found; absent when it found nothing, or said nothing. */
  conflicts?: AnswerConflict[]
  /** Why there is no word of the secretary on them. */
  problem?: string
}

export type AgentSignal = { kind: 'asked'; questions: string[] } | { kind: 'none' }

/** Where the questions of the agents are, in the round that runs. */
export interface QnaState {
  /** The number of the round, from 1. */
  round: number
  /** What each agent handed in for this round, by its name; an agent without a signal is not there. */
  signals: Record<string, AgentSignal>
  /** The agents that read the whiteboard in this round, by name. */
  readBy: string[]
  /** Whether the secretary merges the questions now. */
  merging: boolean
  /**
   * Why the questions are over, when they are. "rounds": the user answered
   * the last round the session allows, the agents ask nothing more, and
   * `round` is a round that never runs. "no-questions": every agent said it
   * has none left in this round; one that asks after all opens them again.
   */
  closed?: 'rounds' | 'no-questions'
  /** The changes to the whiteboard that wait for the secretary's check, or for the user. */
  review?: AnswerReview
  /** The questions that wait for the user, once the user had them gathered. */
  list?: QuestionsList
}

/** One question the user answered, as it is written on the whiteboard. */
export interface AnsweredQuestion {
  question: string
  /** The agents that asked it, by name. */
  askedBy: string[]
  /** What the user answered, word for word. Empty only in a session kept before every question had to be answered. */
  answer: string
  /** Set when the answer is the secretary's, which the user asked to decide and sent as it was. */
  decidedBySecretary?: true
  /** Set when the user changed the answer after it was sent; `before` is what it was until then. */
  changedByUser?: true
  before?: string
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

/** What is on the whiteboard of a session, as the window shows it. */
export interface WhiteboardView {
  /** What the user wants, as typed when the session started. */
  goal: string
  /** The questions the user answered, round by round, the first round first. */
  rounds: AnsweredQuestion[][]
  /** The notes, the oldest first; absent in a session without any. */
  notes?: Note[]
}

/** One thing said in the room of a free session. */
export type RoomEntry =
  /** What the user told agents, with the names of those that got it. */
  | { kind: 'user'; to: string[]; text: string; time: string }
  /** All an agent wrote in a turn that ended. */
  | { kind: 'agent'; by: string; text: string; time: string }

/** What one agent asks another to do, in a free session: it goes on only when the user passes it on. */
export interface HelpRequest {
  id: string
  /** The agent that asks. */
  from: string
  /** The agent that is asked. */
  to: string
  text: string
  /** Set once the user passed it on, while the agent that is asked works on it. */
  passedOn?: true
}

/** The room of a free session: what was said in it, and what waits for the user. */
export interface RoomState {
  entries: RoomEntry[]
  /** The help requests that wait for the user, or for the agent they went to, the oldest first. */
  helpRequests: HelpRequest[]
  /** The notes on the whiteboard, the oldest first. */
  notes: Note[]
}

/** The channel on which the main process says what changed in the room of a free session. */
export const ROOM_CHANNEL = 'session:room'

/** The channel on which the main process says where the questions of the agents are. */
export const QNA_CHANNEL = 'session:qna'

/** The channel on which the main process sends each new snapshot of the session. */
export const SNAPSHOT_CHANNEL = 'session:snapshot'

/** What the main process tells the window without being asked. */
export interface ApiEvents {
  /** Calls `listener` with each new snapshot of every running session; returns how to stop. */
  onSnapshot(listener: (snapshot: SessionSnapshot) => void): () => void
  /**
   * Calls `listener` when the questions of the agents change in a session: an
   * agent handed some in, the secretary merges, a list waits. Returns how to stop.
   */
  onQna(listener: (session: string, state: QnaState) => void): () => void
  /** Calls `listener` when the room of a free session changes. Returns how to stop. */
  onRoom(listener: (session: string, state: RoomState) => void): () => void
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
  /**
   * What the folder of an open project holds, by name, hidden ones too:
   * nothing when a greenfield session can start in it.
   */
  projectContents(project: string): Promise<string[]>
  /**
   * Empties the folder of an open project: all it holds goes to the Trash of
   * the system, from where the user can take it back. Refused while a session
   * of the project runs, and for a folder that holds more than one project.
   */
  emptyProject(project: string): Promise<void>
  /** The entries of a folder of an open project; the empty path is the project folder. */
  listFolder(project: string, path: string): Promise<FolderEntry[]>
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
   * Sends a message to one agent of a running session, by the session's id and
   * the agent's name: it answers in a turn of its own. Returns once the
   * message is on its way; the snapshots show the turn.
   */
  sendUserMessage(session: string, agent: string, text: string): Promise<void>
  /** Stops the turn an agent of a running session is in. */
  stopAgent(session: string, agent: string): Promise<void>
  /** Changes the model, effort or mode of an agent; its next turn runs with them. */
  configureAgent(session: string, agent: string, change: AgentChange): Promise<void>
  /** Allows or refuses what an agent asks permission for, by the id of its request. */
  answerPermission(session: string, agent: string, id: string, allow: boolean): Promise<void>
  /** A running session as it is now; null when it does not run. */
  sessionSnapshot(session: string): Promise<SessionSnapshot | null>
  /** What is on the whiteboard of a running session; null when it does not run. */
  sessionWhiteboard(session: string): Promise<WhiteboardView | null>
  /** Where the questions of the agents are in a running session; null when it does not run. */
  sessionQna(session: string): Promise<QnaState | null>
  /**
   * Gathers the questions the agents handed in so far into one list for the
   * user: the secretary merges them, when the session has one. Agents that
   * handed in nothing are left out. A list that waited is replaced.
   */
  mergeQuestions(session: string): Promise<void>
  /**
   * Leaves questions of the list that waits to the secretary, by their place
   * in the list, from 0: it decides them in one turn, and each decision shows
   * as the answer of its question, for the user to change or send. `answers`
   * is what the user wrote so far for the list: the secretary decides in
   * agreement with it.
   */
  decideQuestions(session: string, questions: number[], answers: string[]): Promise<void>
  /**
   * Keeps what the user wrote so far for the questions that wait, without
   * sending it: it is there when the session opens again.
   */
  keepDraftAnswers(session: string, answers: string[]): Promise<void>
  /**
   * Answers the questions that wait, one answer for each, in their order;
   * none may be empty. The answers go on the whiteboard, and every agent is
   * told to read them.
   */
  answerQuestions(session: string, answers: string[]): Promise<void>
  /**
   * Hands changes to answers that are on the whiteboard to the secretary,
   * which checks them for conflicts; they take the place of changes that
   * waited. Nothing is written before the secretary found no conflict, or
   * the user saves anyway. Refused while an agent is in a turn, or while
   * questions wait for the user.
   */
  reviewAnswerChanges(session: string, changes: AnswerChange[]): Promise<void>
  /** Writes the changes that wait as they are, whatever the secretary said, and tells every agent. */
  saveAnswerChanges(session: string): Promise<void>
  /** Drops the changes that wait: the whiteboard stays as it is. */
  dropAnswerChanges(session: string): Promise<void>
  /** The room of a running free session; null when it does not run, or is no free session. */
  sessionRoom(session: string): Promise<RoomState | null>
  /**
   * Tells agents of a free session something, by their names: each answers
   * in a turn of its own, and is told who else got it. Refused when one of
   * them is in a turn.
   */
  sendRoomMessage(session: string, agents: string[], text: string): Promise<void>
  /**
   * Passes a help request on to the agent it is for, or declines it: the
   * agent that asked is told either way. Passing on is refused while the
   * agent that is asked is in a turn.
   */
  answerHelpRequest(session: string, id: string, passOn: boolean): Promise<void>
  /**
   * Writes a note of the user on the whiteboard of a free session. Every
   * agent is told to read the whiteboard again: at once, or when its turn is over.
   */
  writeNote(session: string, text: string): Promise<void>
  /** Removes a note from the whiteboard of a free session, by its number; every agent is told as for a new note. */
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
  /** Names a kept session; an empty name goes back to the first line of its goal. */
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
  projectContents: true,
  emptyProject: true,
  listFolder: true,
  closedPaths: true,
  setClosedPaths: true,
  fenceState: true,
  listAgents: true,
  readCatalog: true,
  pickFiles: true,
  startSession: true,
  sendUserMessage: true,
  stopAgent: true,
  configureAgent: true,
  answerPermission: true,
  sessionSnapshot: true,
  sessionWhiteboard: true,
  sessionQna: true,
  mergeQuestions: true,
  decideQuestions: true,
  keepDraftAnswers: true,
  answerQuestions: true,
  reviewAnswerChanges: true,
  saveAnswerChanges: true,
  dropAnswerChanges: true,
  sessionRoom: true,
  sendRoomMessage: true,
  answerHelpRequest: true,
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
