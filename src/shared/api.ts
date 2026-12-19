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
}

// Types vanish when the code is built, so the names are listed once more for
// the code that runs. The type makes this list exactly the methods of Api.
const METHODS: Record<keyof Api, true> = {
  openProject: true,
  recentProjects: true,
  reopenProject: true,
  renameProject: true,
  removeProject: true,
  listFolder: true
}

export const API_METHODS = Object.keys(METHODS) as (keyof Api)[]

/** The IPC channel of a method. */
export function channelOf(method: keyof Api): string {
  return `api:${method}`
}
