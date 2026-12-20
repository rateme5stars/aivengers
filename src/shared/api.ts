// The contract between the interface and the main process: the only requests
// the interface can make. The preload turns each method into an IPC call, and
// the main process answers it. Both sides import this file.

/** A folder on this computer that the user opened in the app. */
export interface Project {
  /** The name the user gave the project, or else the name of its folder. */
  name: string
  path: string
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

/** The fewest agents a session runs with: the agents work together, so one is not enough. */
export const MIN_AGENTS = 2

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
}

/** What the form sends when the user presses Start session. */
export interface StartRequest {
  project: Project
  /** What the user wants, as typed. */
  goal: string
  /** The agents, with what the user chose for each. */
  agents: AgentSetting[]
}

/** A session that started. For now it lives in the window only, and no agent runs. */
export interface Session {
  project: Project
  goal: string
  /** Each with the product name of its CLI. */
  agents: (AgentSetting & { title: string })[]
  /** When it started, as an ISO time. */
  startedAt: string
}

/** The session, or every reason it could not start, in words for the user. */
export type StartResult = { session: Session } | { problems: string[] }

export interface Api {
  /** Asks the user for a folder and opens it. Null when the user cancels. */
  openProject(): Promise<Project | null>
  /** The projects opened before, the most recent first. */
  recentProjects(): Promise<Project[]>
  /** Opens a project of the recent list again. Null when it is no longer there. */
  reopenProject(path: string): Promise<Project | null>
  /** Gives a project a name of its own; an empty name goes back to the folder's. */
  renameProject(path: string, name: string): Promise<Project | null>
  /** Takes a project off the list; its folder is not touched. Returns the list left. */
  removeProject(path: string): Promise<Project[]>
  /** The entries of a folder of an open project; the empty path is the project folder. */
  listFolder(project: string, path: string): Promise<FolderEntry[]>
  /** The agents, and whether the CLI of each one is installed on this computer. */
  agents(): Promise<AgentRef[]>
  /** What the CLI of an agent offers: its models, its modes and the usage of the plan. */
  catalog(name: string): Promise<AgentCatalog>
  /** Checks again what a session needs, then starts it. */
  startSession(request: StartRequest): Promise<StartResult>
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
  agents: true,
  catalog: true,
  startSession: true
}

export const API_METHODS = Object.keys(METHODS) as (keyof Api)[]

/** The IPC channel of a method. */
export function channelOf(method: keyof Api): string {
  return `api:${method}`
}
