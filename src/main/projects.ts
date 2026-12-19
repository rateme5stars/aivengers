import { mkdir, readFile, stat, writeFile } from 'fs/promises'
import { basename, dirname } from 'path'
import type { Project } from '../shared/api'

/** How many projects the list keeps. */
export const MAX_RECENT = 10

/** The longest name the user can give a project. */
export const MAX_NAME = 60

/** A project as the file keeps it: its folder, and the name the user gave it, if any. */
interface Entry {
  path: string
  name?: string
}

/**
 * The projects the user opened, the most recent first. They are kept in a
 * JSON file in the data folder of the app.
 */
export class RecentProjects {
  constructor(private readonly file: string) {}

  /** The projects whose folder still exists. */
  async list(): Promise<Project[]> {
    const entries = await this.read()
    const present = await Promise.all(entries.map((entry) => isFolder(entry.path)))
    return entries.filter((_, i) => present[i]).map(projectOf)
  }

  /** Puts a folder at the top of the list: once only, and within the limit. */
  async add(path: string): Promise<Project> {
    const entries = await this.read()
    const entry = entries.find((one) => one.path === path) ?? { path }
    await this.write([entry, ...entries.filter((one) => one !== entry)].slice(0, MAX_RECENT))
    return projectOf(entry)
  }

  /** Whether a folder is in the list. */
  async has(path: string): Promise<boolean> {
    return (await this.read()).some((one) => one.path === path)
  }

  /** Opens a project of the list again. Null for a path not in the list or a folder gone. */
  async reopen(path: string): Promise<Project | null> {
    if (!(await this.has(path)) || !(await isFolder(path))) return null
    return this.add(path)
  }

  /**
   * Gives a project of the list a name of its own. An empty name gives it back
   * the name of its folder. Null for a path not in the list.
   */
  async rename(path: string, name: string): Promise<Project | null> {
    const entries = await this.read()
    const entry = entries.find((one) => one.path === path)
    if (entry === undefined) return null
    const given = name.trim().slice(0, MAX_NAME)
    if (given === '') delete entry.name
    else entry.name = given
    await this.write(entries)
    return projectOf(entry)
  }

  /** Takes a project off the list. Its folder is not touched. Returns the list left. */
  async remove(path: string): Promise<Project[]> {
    await this.write((await this.read()).filter((one) => one.path !== path))
    return this.list()
  }

  private async read(): Promise<Entry[]> {
    try {
      const value: unknown = JSON.parse(await readFile(this.file, 'utf8'))
      return Array.isArray(value) ? value.filter(isEntry) : []
    } catch {
      // No file yet, or one that cannot be read: no project.
      return []
    }
  }

  private async write(entries: Entry[]): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true })
    await writeFile(this.file, JSON.stringify(entries, null, 2))
  }
}

function projectOf(entry: Entry): Project {
  return { name: entry.name ?? basename(entry.path), path: entry.path }
}

function isEntry(value: unknown): value is Entry {
  if (typeof value !== 'object' || value === null) return false
  const { path, name } = value as Record<string, unknown>
  return typeof path === 'string' && (name === undefined || typeof name === 'string')
}

async function isFolder(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}
