import { mkdir, readFile, stat, writeFile } from 'fs/promises'
import { basename, dirname } from 'path'
import type { ClosedPath, Project } from '../shared/api'

/** How many projects the list keeps. */
export const MAX_RECENT = 10

/** The longest name the user can give a project. */
export const MAX_NAME = 60

/** The longest reason the user can give for a closed path. */
export const MAX_WHY = 200

/** A project as the file keeps it: its folder, the name the user gave it, and what it closed. */
interface Entry {
  path: string
  name?: string
  closed?: ClosedPath[]
}

/**
 * The projects the user opened, the most recent first. They are kept in a
 * JSON file in the data folder of the app.
 */
export class RecentProjects {
  constructor(private readonly file: string) {}

  /** The projects whose folder still exists. */
  async listProjects(): Promise<Project[]> {
    const entries = await this.readEntries()
    const present = await Promise.all(entries.map((entry) => isFolder(entry.path)))
    return entries.filter((_, i) => present[i]).map(projectOf)
  }

  /** Puts a folder at the top of the list: once only, and within the limit. */
  async addProject(path: string): Promise<Project> {
    const entries = await this.readEntries()
    const entry = entries.find((one) => one.path === path) ?? { path }
    await this.writeEntries([entry, ...entries.filter((one) => one !== entry)].slice(0, MAX_RECENT))
    return projectOf(entry)
  }

  /** Whether a folder is in the list. */
  async hasProject(path: string): Promise<boolean> {
    return (await this.readEntries()).some((one) => one.path === path)
  }

  /** Opens a project of the list again. Null for a path not in the list or a folder gone. */
  async reopenProject(path: string): Promise<Project | null> {
    if (!(await this.hasProject(path)) || !(await isFolder(path))) return null
    return this.addProject(path)
  }

  /**
   * Gives a project of the list a name of its own. An empty name gives it back
   * the name of its folder. Null for a path not in the list.
   */
  async renameProject(path: string, name: string): Promise<Project | null> {
    const entries = await this.readEntries()
    const entry = entries.find((one) => one.path === path)
    if (entry === undefined) return null
    const given = name.trim().slice(0, MAX_NAME)
    if (given === '') delete entry.name
    else entry.name = given
    await this.writeEntries(entries)
    return projectOf(entry)
  }

  /** The paths of a project closed to the agents. None for a path not in the list. */
  async closedPaths(path: string): Promise<ClosedPath[]> {
    return (await this.readEntries()).find((one) => one.path === path)?.closed ?? []
  }

  /**
   * Closes these paths of a project to the agents, in place of the ones
   * before: each once, and none inside a folder closed already. Null for a
   * path not in the list.
   */
  async setClosedPaths(path: string, closed: ClosedPath[]): Promise<ClosedPath[] | null> {
    const entries = await this.readEntries()
    const entry = entries.find((one) => one.path === path)
    if (entry === undefined) return null
    const clean = new Map<string, ClosedPath>()
    for (const one of closed) {
      const parts = one.path.split(/[\\/]/).filter((part) => part !== '' && part !== '.')
      if (parts.length === 0 || parts.includes('..')) {
        throw new Error(`“${one.path}” is not a path inside the project.`)
      }
      const why = one.why?.trim().slice(0, MAX_WHY)
      const inside = parts.join('/')
      clean.set(inside, why ? { path: inside, why } : { path: inside })
    }
    const kept = [...clean.values()].filter(
      (one) => ![...clean.keys()].some((other) => one.path.startsWith(other + '/'))
    )
    if (kept.length === 0) delete entry.closed
    else entry.closed = kept
    await this.writeEntries(entries)
    return kept
  }

  /** Takes a project off the list. Its folder is not touched. Returns the list left. */
  async removeProject(path: string): Promise<Project[]> {
    await this.writeEntries((await this.readEntries()).filter((one) => one.path !== path))
    return this.listProjects()
  }

  private async readEntries(): Promise<Entry[]> {
    try {
      const value: unknown = JSON.parse(await readFile(this.file, 'utf8'))
      return Array.isArray(value) ? value.filter(isProjectEntry) : []
    } catch {
      // No file yet, or one that cannot be read: no project.
      return []
    }
  }

  private async writeEntries(entries: Entry[]): Promise<void> {
    // Only the user can open the app's data.
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 })
    await writeFile(this.file, JSON.stringify(entries, null, 2))
  }
}

function projectOf(entry: Entry): Project {
  return { name: entry.name ?? basename(entry.path), path: entry.path }
}

function isProjectEntry(value: unknown): value is Entry {
  if (typeof value !== 'object' || value === null) return false
  const { path, name, closed } = value as Record<string, unknown>
  return (
    typeof path === 'string' &&
    (name === undefined || typeof name === 'string') &&
    (closed === undefined || (Array.isArray(closed) && closed.every(isClosedPath)))
  )
}

function isClosedPath(value: unknown): value is ClosedPath {
  if (typeof value !== 'object' || value === null) return false
  const { path, why } = value as Record<string, unknown>
  return typeof path === 'string' && (why === undefined || typeof why === 'string')
}

async function isFolder(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}
