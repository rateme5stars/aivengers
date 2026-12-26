import { createHash } from 'crypto'
import { mkdirSync, renameSync, writeFileSync } from 'fs'
import { readdir, readFile, rm, rmdir } from 'fs/promises'
import { join } from 'path'
import type {
  AgentView,
  AnsweredQuestion,
  Note,
  QnaState,
  QuestionForUser,
  RoomState,
  Session,
  SessionInfo
} from '../../shared/api'

// Where the sessions are kept: in the app's own data folder, a folder for each
// project and in it one for each session:
//
//   <data>/<project>/<session id>/session.json
//   <data>/<project>/<session id>/uploads/shared/   the files every agent was given
//   <data>/<project>/<session id>/uploads/<agent>/  the files only that agent was given
//
// Nothing goes into the project folder.

/** A kept session: how it was set up, and what each agent was sent and did. */
export interface Saved {
  session: Session
  agents: Record<string, AgentView>
  /**
   * What is on the whiteboard beside the goal: the questions the user
   * answered, round by round. Absent in a session kept before it had one.
   */
  answeredRounds?: AnsweredQuestion[][]
  /**
   * Where the questions of the agents were: what each handed in for the round,
   * and the list that waits for the user with what the user wrote and did not send.
   */
  qna?: QnaState
  /** The notes on the whiteboard; absent in a session without any. */
  notes?: Note[]
  /** The room of a free session: what was said in it, and the help requests that waited. */
  room?: Pick<RoomState, 'entries' | 'helpRequests'>
  /** The list that waited, in a session kept before the app kept `qna`. */
  waitingQuestions?: {
    round: number
    questions: QuestionForUser[]
    problem?: string
    draftAnswers?: string[]
  }
  updatedAt: string
}

/** An id the app made: anything else is never a file name. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The longest name of a session, in characters. */
export const TITLE_MAX = 80

/** The name of a session: the one the user gave it, or the first line of its goal. */
export function sessionTitle(session: Session): string {
  // A free session starts without a goal: it is named for what it is.
  return session.title || session.goal.split('\n', 1)[0].trim() || 'Free session'
}

/** How long a change waits for the next before the session is written. */
const WAIT_MS = 300

/** The file of a session, in its folder. */
const FILE = 'session.json'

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
      const folder = this.sessionFolderOf(waiting.saved.session)
      mkdirSync(folder, { recursive: true, mode: PRIVATE })
      // A whole file or none: a file half written would lose the session.
      const file = join(folder, FILE)
      writeFileSync(`${file}.tmp`, JSON.stringify(waiting.saved))
      renameSync(`${file}.tmp`, file)
    }
  }

  async readSession(id: string): Promise<Saved | undefined> {
    const key = this.checkedId(id)
    const waiting = this.waiting.get(key)
    if (waiting !== undefined) return waiting.saved
    const folder = await this.findSessionFolder(key)
    return folder === undefined ? undefined : this.readSessionIn(folder)
  }

  /** The kept sessions of a project, the most recent first. */
  async listSessions(project: string): Promise<SessionInfo[]> {
    this.writePending()
    const folder = join(this.dir, projectFolder(project))
    const infos: SessionInfo[] = []
    for (const id of await entryNames(folder)) {
      if (!ID.test(id)) continue
      // A file that cannot be read is not shown, and the others still are.
      const saved = await this.readSessionIn(join(folder, id)).catch(() => undefined)
      // Another path may give the same folder: its sessions are not this project's.
      if (saved === undefined || saved.session.project.path !== project) continue
      infos.push(this.sessionInfoOf(id, saved))
    }
    return infos.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  /**
   * Names a session, on one line and at most TITLE_MAX characters; an empty
   * name goes back to the first line of its goal. It is written at once.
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
    const folder = await this.findSessionFolder(key)
    if (folder !== undefined) await removeFolder(folder)
  }

  /** Deletes what a session that never started left: its files, given before it was kept. */
  async discardSession(session: Session): Promise<void> {
    clearTimeout(this.waiting.get(session.id)?.timer)
    this.waiting.delete(session.id)
    await removeFolder(this.sessionFolderOf(session))
  }

  private sessionInfoOf(id: string, saved: Saved): SessionInfo {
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

  private checkedId(id: string): string {
    if (!ID.test(id)) throw new Error(`There is no session ${id}.`)
    return id
  }

  /** The folder of a session's files for `scope`: every agent, or one. */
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

  private async readSessionIn(folder: string): Promise<Saved | undefined> {
    try {
      return JSON.parse(await readFile(join(folder, FILE), 'utf8')) as Saved
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }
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
