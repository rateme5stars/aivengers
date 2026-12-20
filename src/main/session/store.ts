import { mkdirSync, renameSync, writeFileSync } from 'fs'
import { readdir, readFile, rm } from 'fs/promises'
import { join } from 'path'
import type { AgentView, Session, SessionInfo } from '../../shared/api'

// Where the sessions are kept: one file each, in the app's own data folder.
// Nothing goes into the project folder.

/** A kept session: how it was set up, and what each agent was sent and did. */
export interface Saved {
  session: Session
  agents: Record<string, AgentView>
  updatedAt: string
}

/** An id the app made: anything else is never a file name. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The longest name of a session, in characters. */
export const TITLE_MAX = 80

/** The name of a session: the one the user gave it, or the first line of its goal. */
export function sessionTitle(session: Session): string {
  return session.title || session.goal.split('\n', 1)[0].trim()
}

/** How long a change waits for the next before the session is written. */
const WAIT_MS = 300

export class SessionStore {
  /** The changes not written yet, by session. */
  private readonly waiting = new Map<string, { saved: Saved; timer: NodeJS.Timeout }>()

  constructor(private readonly dir: string) {}

  /** Keeps a session. Changes come often while agents work: they are written together. */
  save(saved: Saved): void {
    const id = this.idOf(saved.session.id)
    clearTimeout(this.waiting.get(id)?.timer)
    this.waiting.set(id, { saved, timer: setTimeout(() => this.flush(id), WAIT_MS) })
  }

  /** Writes now what waits, so that nothing is lost when the session or the app closes. */
  flush(id?: string): void {
    for (const key of id === undefined ? [...this.waiting.keys()] : [id]) {
      const waiting = this.waiting.get(key)
      if (waiting === undefined) continue
      clearTimeout(waiting.timer)
      this.waiting.delete(key)
      mkdirSync(this.dir, { recursive: true })
      // A whole file or none: a file half written would lose the session.
      const file = this.fileOf(key)
      writeFileSync(`${file}.tmp`, JSON.stringify(waiting.saved))
      renameSync(`${file}.tmp`, file)
    }
  }

  async read(id: string): Promise<Saved | undefined> {
    const key = this.idOf(id)
    const waiting = this.waiting.get(key)
    if (waiting !== undefined) return waiting.saved
    try {
      return JSON.parse(await readFile(this.fileOf(key), 'utf8')) as Saved
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }

  /** The kept sessions of a project, the most recent first. */
  async list(project: string): Promise<SessionInfo[]> {
    this.flush()
    let names: string[]
    try {
      names = await readdir(this.dir)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    const infos: SessionInfo[] = []
    for (const name of names) {
      const id = name.replace(/\.json$/, '')
      if (!name.endsWith('.json') || !ID.test(id)) continue
      // A file that cannot be read is not shown, and the others still are.
      const saved = await this.read(id).catch(() => undefined)
      if (saved === undefined || saved.session.project.path !== project) continue
      infos.push(this.infoOf(id, saved))
    }
    return infos.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  /**
   * Names a session, on one line and at most TITLE_MAX characters; an empty
   * name goes back to the first line of its goal. It is written at once.
   */
  async rename(id: string, title: string): Promise<SessionInfo> {
    const key = this.idOf(id)
    const saved = await this.read(key)
    if (saved === undefined) throw new Error(`There is no session ${id}.`)
    const name = title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX)
    const session: Session = { ...saved.session, title: name }
    if (name === '') delete session.title
    const renamed = { ...saved, session }
    this.save(renamed)
    this.flush(key)
    return this.infoOf(key, renamed)
  }

  async remove(id: string): Promise<void> {
    const key = this.idOf(id)
    clearTimeout(this.waiting.get(key)?.timer)
    this.waiting.delete(key)
    await rm(this.fileOf(key), { force: true })
  }

  private infoOf(id: string, saved: Saved): SessionInfo {
    const { goal, agents, startedAt } = saved.session
    return {
      id,
      title: sessionTitle(saved.session),
      goal,
      agents: agents.map(({ brand, name, title }) => ({ brand, name, title })),
      startedAt,
      updatedAt: saved.updatedAt
    }
  }

  private idOf(id: string): string {
    if (!ID.test(id)) throw new Error(`There is no session ${id}.`)
    return id
  }

  private fileOf(id: string): string {
    return join(this.dir, `${id}.json`)
  }
}
