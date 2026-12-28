import { createHash } from 'crypto'
import { appendFileSync, mkdirSync, renameSync, writeFileSync } from 'fs'
import { readdir, readFile, rm, rmdir } from 'fs/promises'
import { join } from 'path'
import type {
  Activity,
  AgentView,
  Note,
  RoomEntry,
  RoomState,
  Session,
  SessionInfo
} from '../../shared/api'
import type { KeptRoster } from '../roster/roster'
import { agentFolders } from './uploads'

// Where the sessions are kept: in the app's own data folder, a folder for each
// project and in it one for each session:
//
//   <data>/<project>/<session id>/session.json         how it was set up, and each agent as it is now
//   <data>/<project>/<session id>/whiteboard.json      the notes
//   <data>/<project>/<session id>/room.jsonl           what was said in the room, a line for each entry
//   <data>/<project>/<session id>/agents/<agent>.jsonl what an agent was sent and did, a line for each entry
//   <data>/<project>/<session id>/uploads/<agent>/     the files only that agent was given
//
// What only grows, the room and what each agent did, is a file of lines: a
// new entry is one more line at its end, however long the session is. What
// is small and changes in place, the session and the notes, is written whole.
// A session kept before, all in session.json, is read as it is, and written
// in these files the next time it is kept.
//
// Nothing goes into the project folder.

/** A kept session: how it was set up, and what each agent was sent and did. */
export interface Saved {
  session: Session
  agents: Record<string, AgentView>
  /** The notes on the whiteboard; absent in a session without any. */
  notes?: Note[]
  /** The room: what was said in it. */
  room?: Pick<RoomState, 'entries'>
  /** Where each agent stands, and what waits for those that are not there; absent in a session kept before. */
  roster?: KeptRoster
  updatedAt: string
}

/** An id the app made: anything else is never a file name. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The longest name of a session, in characters. */
export const TITLE_MAX = 80

/** The name a session has until the user gives it one. */
const UNNAMED = 'Free session'

/** The name of a session: the one the user gave it, or the one every session starts with. */
export function sessionTitle(session: Session): string {
  return session.title || UNNAMED
}

/** How long a change waits for the next before the session is written. */
const WAIT_MS = 300

/** The file of a session, in its folder: there is no session without it. */
const FILE = 'session.json'
/** The notes on the whiteboard. */
const BOARD_FILE = 'whiteboard.json'
/** What was said in the room, a line for each entry. */
const ROOM_FILE = 'room.jsonl'
/** The folder of the files of what each agent did. */
const AGENTS_DIR = 'agents'

/** What session.json holds: the session, and each agent without what it did. */
interface Head {
  session: Session
  agents: Record<string, Omit<AgentView, 'activity'>>
  roster?: KeptRoster
  updatedAt: string
}

/** What is on disk of a session: how many lines each file of lines has, and the notes as written. */
interface Written {
  room: number
  agents: Record<string, number>
  notes: string
}

/** The file of what each agent of a session did, by the name of the agent. */
function activityFiles(session: Session): Map<string, string> {
  const names = session.agents.map((agent) => agent.name)
  const folders = agentFolders(names)
  return new Map(names.map((name, index) => [name, join(AGENTS_DIR, `${folders[index]}.jsonl`)]))
}

/** The longest name of a project's folder, in characters: far below what a system takes. */
const FOLDER_MAX = 200

/**
 * The folder of a project in the data folder: its path, with every character
 * but a letter or a digit of English as "-", as Claude Code names the folders
 * of its projects. "/Users/ann/shop" is "-Users-ann-shop". Two paths may give
 * the same name: each session is in a folder of its own all the same.
 */
export function projectFolder(path: string): string {
  const name = path.replace(/[^A-Za-z0-9]/g, '-')
  if (name.length <= FOLDER_MAX) return name
  // A very long path keeps its start, and a hash of the whole tells it apart.
  const hash = createHash('sha256').update(path).digest('hex').slice(0, 8)
  return `${name.slice(0, FOLDER_MAX - 9)}-${hash}`
}

/** A folder of the app's data: only the user can open it. */
const PRIVATE = 0o700

export class SessionStore {
  /** The changes not written yet, by session. */
  private readonly waiting = new Map<string, { saved: Saved; timer: NodeJS.Timeout }>()
  /**
   * What is on disk of each session this store read or wrote. A session it
   * knows nothing of has its files written whole the first time.
   */
  private readonly written = new Map<string, Written>()

  /** @param dir The app's data folder. */
  constructor(readonly dir: string) {}

  /** Keeps a session. Changes come often while agents work: they are written together. */
  saveSession(saved: Saved): void {
    const id = this.checkedId(saved.session.id)
    clearTimeout(this.waiting.get(id)?.timer)
    this.waiting.set(id, { saved, timer: setTimeout(() => this.writePending(id), WAIT_MS) })
  }

  /** Writes now what waits, so that nothing is lost when the session or the app closes. */
  writePending(id?: string): void {
    for (const key of id === undefined ? [...this.waiting.keys()] : [id]) {
      const waiting = this.waiting.get(key)
      if (waiting === undefined) continue
      clearTimeout(waiting.timer)
      this.waiting.delete(key)
      this.writeSession(key, waiting.saved)
    }
  }

  /** Writes a session: the new lines of what grew, and whole what changed in place. */
  private writeSession(key: string, saved: Saved): void {
    const folder = this.sessionFolderOf(saved.session)
    mkdirSync(join(folder, AGENTS_DIR), { recursive: true, mode: PRIVATE })
    const known = this.written.get(key)
    const next: Written = { room: 0, agents: {}, notes: JSON.stringify(saved.notes ?? []) }
    next.room = writeLines(join(folder, ROOM_FILE), saved.room?.entries ?? [], known?.room)
    const head: Head = {
      session: saved.session,
      agents: {},
      ...(saved.roster === undefined ? {} : { roster: saved.roster }),
      updatedAt: saved.updatedAt
    }
    const files = activityFiles(saved.session)
    for (const [name, { activity, ...view }] of Object.entries(saved.agents)) {
      head.agents[name] = view
      const file = files.get(name)
      // Only an agent of the session has a file.
      if (file === undefined) continue
      next.agents[name] = writeLines(join(folder, file), activity, known?.agents[name])
    }
    if (next.notes !== known?.notes) writeWhole(join(folder, BOARD_FILE), next.notes)
    // Last: the session is there once this file is.
    writeWhole(join(folder, FILE), JSON.stringify(head))
    this.written.set(key, next)
  }

  async readSession(id: string): Promise<Saved | undefined> {
    const key = this.checkedId(id)
    const waiting = this.waiting.get(key)
    if (waiting !== undefined) return waiting.saved
    const folder = await this.findSessionFolder(key)
    return folder === undefined ? undefined : this.readSessionIn(key, folder)
  }

  /** The kept sessions of a project, the most recent first. */
  async listSessions(project: string): Promise<SessionInfo[]> {
    this.writePending()
    const folder = join(this.dir, projectFolder(project))
    const infos: SessionInfo[] = []
    for (const id of await entryNames(folder)) {
      if (!ID.test(id)) continue
      // A file that cannot be read is not shown, and the others still are. The list
      // needs the session only: what was said and done in it is not read.
      const saved = await readHead(join(folder, id)).catch(() => undefined)
      // Another path may give the same folder: its sessions are not this project's.
      if (saved === undefined || saved.session.project.path !== project) continue
      // A session of a way to work the app does not have is kept, and not shown.
      if (saved.session.mode !== 'free') continue
      infos.push(this.sessionInfoOf(id, saved))
    }
    return infos.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  /**
   * Names a session, on one line and at most TITLE_MAX characters; an empty
   * name goes back to the one it started with. It is written at once.
   */
  async renameSession(id: string, title: string): Promise<SessionInfo> {
    const key = this.checkedId(id)
    const saved = await this.readSession(key)
    if (saved === undefined) throw new Error(`There is no session ${id}.`)
    const name = title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX)
    const session: Session = { ...saved.session, title: name }
    if (name === '') delete session.title
    const renamed = { ...saved, session }
    this.saveSession(renamed)
    this.writePending(key)
    return this.sessionInfoOf(key, renamed)
  }

  /** Deletes a session with all its folder holds. */
  async removeSession(id: string): Promise<void> {
    const key = this.checkedId(id)
    clearTimeout(this.waiting.get(key)?.timer)
    this.waiting.delete(key)
    this.written.delete(key)
    const folder = await this.findSessionFolder(key)
    if (folder !== undefined) await removeFolder(folder)
  }

  /** Deletes what a session that never started left: its files, given before it was kept. */
  async discardSession(session: Session): Promise<void> {
    clearTimeout(this.waiting.get(session.id)?.timer)
    this.waiting.delete(session.id)
    this.written.delete(session.id)
    await removeFolder(this.sessionFolderOf(session))
  }

  private sessionInfoOf(id: string, saved: Pick<Saved, 'session' | 'updatedAt'>): SessionInfo {
    const { agents, startedAt } = saved.session
    return {
      id,
      title: sessionTitle(saved.session),
      agents: agents.map(({ brand, name, title }) => ({ brand, name, title })),
      startedAt,
      updatedAt: saved.updatedAt
    }
  }

  private checkedId(id: string): string {
    if (!ID.test(id)) throw new Error(`There is no session ${id}.`)
    return id
  }

  /** The folder of the files one agent of a session was given; `scope` is the folder of the agent. */
  uploadsFolderOf(session: Session, scope: string): string {
    return join(this.sessionFolderOf(session), 'uploads', scope)
  }

  private sessionFolderOf(session: Session): string {
    return join(this.dir, projectFolder(session.project.path), this.checkedId(session.id))
  }

  /** The folder of a session that is written, whatever its project. */
  private async findSessionFolder(id: string): Promise<string | undefined> {
    for (const project of await entryNames(this.dir)) {
      const folder = join(this.dir, project, id)
      if ((await entryNames(folder)).includes(FILE)) return folder
    }
    return undefined
  }

  /** Reads a session from its files, and notes what is on disk of it. */
  private async readSessionIn(key: string, folder: string): Promise<Saved | undefined> {
    const head = await readHead(folder)
    if (head === undefined) return undefined
    // A session kept before, all in this one file: its files are written whole the next time.
    if (isWhole(head)) {
      this.written.delete(key)
      return head
    }
    const room = await readLines<RoomEntry>(join(folder, ROOM_FILE))
    const written: Written = { room: room.entries.length, agents: {}, notes: '[]' }
    let sound = room.sound
    const agents: Record<string, AgentView> = {}
    const files = activityFiles(head.session)
    for (const [name, view] of Object.entries(head.agents)) {
      const file = files.get(name)
      const did =
        file === undefined
          ? { entries: [], sound: true }
          : await readLines<Activity>(join(folder, file))
      agents[name] = { ...view, activity: did.entries }
      written.agents[name] = did.entries.length
      sound &&= did.sound
    }
    const notes = await readNotes(join(folder, BOARD_FILE))
    written.notes = JSON.stringify(notes)
    // A file with a line cut short is written whole the next time, without that line.
    if (sound) this.written.set(key, written)
    else this.written.delete(key)
    return {
      session: head.session,
      agents,
      ...(notes.length === 0 ? {} : { notes }),
      ...(room.entries.length === 0 ? {} : { room: { entries: room.entries } }),
      ...(head.roster === undefined ? {} : { roster: head.roster }),
      updatedAt: head.updatedAt
    }
  }
}

/** Whether what session.json holds is a whole session, as it was kept before. */
function isWhole(head: Head | Saved): head is Saved {
  return (
    'room' in head ||
    'notes' in head ||
    Object.values(head.agents).some((agent) => 'activity' in agent)
  )
}

/** What session.json of a folder holds; nothing when it is not there. */
async function readHead(folder: string): Promise<Head | Saved | undefined> {
  try {
    return JSON.parse(await readFile(join(folder, FILE), 'utf8')) as Head | Saved
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/** The text of a file; empty when it is not there. */
async function readText(file: string): Promise<string> {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw error
  }
}

/**
 * The entries of a file of lines. A line that is no entry, as the last one of
 * a file the app was cut off writing, is left out: the file is then not sound.
 */
async function readLines<Entry>(file: string): Promise<{ entries: Entry[]; sound: boolean }> {
  const text = await readText(file)
  const entries: Entry[] = []
  let sound = text === '' || text.endsWith('\n')
  for (const line of text.split('\n')) {
    if (line === '') continue
    try {
      entries.push(JSON.parse(line) as Entry)
    } catch {
      sound = false
    }
  }
  return { entries, sound }
}

/** The notes of a whiteboard file; none when it is not there. */
async function readNotes(file: string): Promise<Note[]> {
  const text = await readText(file)
  return text === '' ? [] : (JSON.parse(text) as Note[])
}

/** Writes a file whole or not at all: a file half written would lose what it held. */
function writeWhole(file: string, text: string): void {
  writeFileSync(`${file}.tmp`, text)
  renameSync(`${file}.tmp`, file)
}

/**
 * Writes the entries of a file of lines, of which `known` are on disk already:
 * only the new ones, at its end. With nothing known of the file, or fewer
 * entries than it holds, the file is written whole. Returns how many it holds.
 */
function writeLines(file: string, entries: unknown[], known: number | undefined): number {
  const lines = (from: number): string =>
    entries
      .slice(from)
      .map((entry) => `${JSON.stringify(entry)}\n`)
      .join('')
  if (known === undefined || known > entries.length) writeWhole(file, lines(0))
  else if (known < entries.length) appendFileSync(file, lines(known))
  return entries.length
}

/** Deletes the folder of a session, and the folder of its project with its last session. */
async function removeFolder(folder: string): Promise<void> {
  await rm(folder, { recursive: true, force: true })
  await rmdir(join(folder, '..')).catch(() => undefined)
}

/** The names in a folder; none when it is not there or is not a folder. */
async function entryNames(folder: string): Promise<string[]> {
  try {
    return await readdir(folder)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return []
    throw error
  }
}
