import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { realpath, stat } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import {
  API_METHODS,
  channelOf,
  QNA_CHANNEL,
  ROOM_CHANNEL,
  SNAPSHOT_CHANNEL,
  type AgentView,
  type AnsweredQuestion,
  type Api,
  type Note,
  type QnaState,
  type RoomState,
  type Session,
  type SessionSnapshot,
  type StartRequest
} from '../shared/api'
import { listAgents } from './agents/agents'
import { readCatalog } from './agents/catalog/catalog'
import { sandboxTool } from './fence/machine'
import { emptyFolder, folderContents, listFolder, neverEmptied } from './folders'
import { GreenfieldDiscuss } from './modes/greenfield-discuss/greenfield-discuss'
import { Free, type KeptRoom } from './modes/free/free'
import { isQnaMode, type Mode, type SessionBrief } from './modes/mode'
import { Orchestrator } from './orchestrator/orchestrator'
import { forgetConversation } from './session/forget'
import { LiveSession, roadOpener } from './session/live'
import { startSession } from './session/start'
import type { SessionStore } from './session/store'
import { agentFolders, copyUploads, SHARED } from './session/uploads'
import type { RecentProjects } from './projects'
import { Whiteboard } from './whiteboard/whiteboard'

/** Sends a new snapshot of the session to the window. */
function publishSnapshot(snapshot: SessionSnapshot): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(SNAPSHOT_CHANNEL, snapshot)
  }
}

/** The state as it is kept: the secretary does not go on with its work after a restart. */
function withoutSecretaryAtWork(state: QnaState): QnaState {
  const kept: QnaState = { ...state, merging: false }
  if (state.review?.reviewing) {
    kept.review = {
      changes: state.review.changes,
      reviewing: false,
      problem: 'The session was closed while the secretary checked the changes.'
    }
  }
  if (state.list === undefined) return kept
  const list = { ...state.list }
  delete list.deciding
  return { ...kept, list }
}

/** Tells the window where the questions of the agents are in a session. */
function publishQna(session: string, state: QnaState): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(QNA_CHANNEL, session, state)
  }
}

/** Tells the window what changed in the room of a free session. */
function publishRoom(session: string, state: RoomState): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(ROOM_CHANNEL, session, state)
  }
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * A session that runs. `run` is the side of the CLIs: what a CLI asks the
 * user, and the user's answer, go straight to it. `lead` is given `run`, and
 * all that is said to an agent goes through it. `mode` holds what the agents
 * ask the user about the project.
 */
interface Running {
  session: Session
  mode: Mode
  /** The whiteboard of the session: one, whatever the mode. */
  whiteboard: Whiteboard
  run: LiveSession
  lead: Orchestrator
}

/** The answers of the main process to the requests of the interface. */
export function createApi(recent: RecentProjects, store: SessionStore): Api {
  /**
   * The sessions that run, by id: several at once, but one at most for each
   * project, so that two sessions never work on one folder.
   */
  const lives = new Map<string, Running>()
  const running = (id: string): Running => {
    const live = lives.get(id)
    if (live === undefined) throw new Error('This session is not running.')
    return live
  }
  /** The room of a running session. Throws when it is no free session. */
  const roomOf = (live: Running): Free => {
    if (!(live.mode instanceof Free)) throw new Error('This session has no room.')
    return live.mode
  }

  /** Where each agent's own files are in a session, by the name of the agent. */
  function ownFolders(session: Session): Map<string, string> {
    const names = session.agents.map((agent) => agent.name)
    const folders = agentFolders(names)
    return new Map(
      names.map((name, index) => [name, store.uploadsFolderOf(session, folders[index])])
    )
  }

  /**
   * The folders of the files an agent of a session was given, which it reads:
   * those given to every agent, and its own.
   */
  function givenTo(session: Session, name: string): string[] {
    const agent = session.agents.find((one) => one.name === name)
    return [
      ...(session.files?.length ? [store.uploadsFolderOf(session, SHARED)] : []),
      ...(agent?.files?.length ? [ownFolders(session).get(name)!] : [])
    ]
  }

  /** What the user gave for a session, for the one that leads it: each file by its whole path. */
  function briefOf(session: Session): SessionBrief {
    const shared = store.uploadsFolderOf(session, SHARED)
    const own = ownFolders(session)
    return {
      goal: session.goal,
      sharedFiles: (session.files ?? []).map((name) => join(shared, name)),
      agents: session.agents.map((agent) => ({
        name: agent.name,
        cli: agent.title,
        ...(agent.context === undefined ? {} : { privateContext: agent.context }),
        privateFiles: (agent.files ?? []).map((name) => join(own.get(agent.name)!, name))
      }))
    }
  }

  /** Copies what the user gave with the goal into the session, each agent's own apart. */
  async function copyGiven(request: StartRequest, session: Session): Promise<Session> {
    const files = request.files ?? []
    const shared =
      files.length > 0 ? await copyUploads(files, store.uploadsFolderOf(session, SHARED)) : []
    const folders = ownFolders(session)
    const agents: Session['agents'] = []
    for (const agent of session.agents) {
      const own = agent.files ?? []
      agents.push(
        own.length > 0
          ? { ...agent, files: await copyUploads(own, folders.get(agent.name)!) }
          : agent
      )
    }
    return { ...session, ...(shared.length > 0 ? { files: shared } : {}), agents }
  }

  /**
   * Runs a session: each change goes to the window, and is kept. The session
   * of its project that runs, if one does, ends first.
   */
  function begin(
    session: Session,
    kept?: Record<string, AgentView>,
    keptRounds?: AnsweredQuestion[][],
    keptQna?: QnaState,
    keptNotes?: Note[],
    keptRoom?: KeptRoom
  ): Running {
    for (const [id, live] of [...lives]) {
      if (id === session.id || live.session.project.path === session.project.path) end(id)
    }
    // The whiteboard and the questions that wait are kept with the session: what the user
    // answered, and what the user wrote and did not send, are there after a restart.
    const keep = (snapshot: SessionSnapshot): void => {
      store.saveSession({
        session,
        agents: snapshot.agents,
        answeredRounds: whiteboard.readAnsweredRounds(),
        ...(whiteboard.readNotes().length === 0 ? {} : { notes: whiteboard.readNotes() }),
        ...(isQnaMode(mode) ? { qna: withoutSecretaryAtWork(mode.qnaState()) } : {}),
        ...(mode instanceof Free
          ? {
              room: {
                entries: mode.roomState().entries,
                helpRequests: mode.roomState().helpRequests
              }
            }
          : {}),
        updatedAt: new Date().toISOString()
      })
    }
    const whiteboard: Whiteboard = new Whiteboard(
      session.goal,
      keptRounds,
      () => keep(run.snapshot()),
      keptNotes
    )
    // The mode says what the fence lets the agents do, and what is said. A session kept
    // before the app had modes is a Greenfield Discuss one.
    const mode: Mode =
      session.mode === 'free'
        ? new Free({
            agents: session.agents.map((agent) => agent.name),
            whiteboard,
            readAgentWork: (agent) => run.readAgentWork(agent),
            ...(keptRoom === undefined ? {} : { kept: keptRoom })
          })
        : new GreenfieldDiscuss({
            agents: session.agents.map((agent) => agent.name),
            whiteboard,
            sharedFiles: briefOf(session).sharedFiles ?? [],
            ...(session.limits === undefined ? {} : { limits: session.limits }),
            ...(session.secretary === undefined ? {} : { secretary: session.secretary.name }),
            ...(keptQna === undefined ? {} : { kept: keptQna })
          })
    const run: LiveSession = new LiveSession(
      session,
      (snapshot) => {
        publishSnapshot(snapshot)
        keep(snapshot)
      },
      // Each CLI starts inside the fence of the project, as the user ticked it then.
      // Each agent reads the files it was given.
      roadOpener(
        mode.fence,
        () => recent.closedPaths(session.project.path),
        (agent) => givenTo(session, agent.name),
        (agent) => mode.toolsFor(agent.name)
      ),
      kept
    )
    const live: Running = {
      session,
      mode,
      whiteboard,
      run,
      lead: new Orchestrator(run, mode, () => {
        // What an agent handed in, a list that waits, what the user wrote: shown and kept.
        if (isQnaMode(mode)) publishQna(session.id, mode.qnaState())
        if (mode instanceof Free) publishRoom(session.id, mode.roomState())
        keep(run.snapshot())
      })
    }
    lives.set(session.id, live)
    keep(run.snapshot())
    return live
  }

  /** Stops a session that runs; it stays kept, with all that happened in it. */
  function end(id: string): void {
    const live = lives.get(id)
    if (live === undefined) return
    lives.delete(id)
    live.lead.closeSession()
    store.writePending(id)
  }
  /**
   * Deletes a kept session, stopped first if it runs. The conversation of each
   * agent in its own CLI goes first: a session whose conversations could not
   * all go stays, to be deleted again. Returns why each one could not go.
   */
  async function drop(id: string): Promise<string[]> {
    end(id)
    const saved = await store.readSession(id)
    if (saved === undefined) return []
    const problems: string[] = []
    const { agents, secretary } = saved.session
    for (const agent of [...agents, ...(secretary === undefined ? [] : [secretary])]) {
      const conversation = saved.agents[agent.name]?.sessionId
      if (conversation === undefined) continue
      try {
        await forgetConversation(agent.brand, conversation, saved.session.project.path)
      } catch (error) {
        problems.push(`${agent.name}: ${errorMessage(error)}`)
      }
    }
    if (problems.length === 0) await store.removeSession(id)
    return problems
  }
  // The agents do not outlive the app, and nothing of a session is lost.
  app.on('will-quit', () => {
    for (const id of [...lives.keys()]) end(id)
  })

  return {
    async openProject() {
      const options: Electron.OpenDialogOptions = {
        title: 'Open project',
        properties: ['openDirectory', 'createDirectory']
      }
      const window = BrowserWindow.getFocusedWindow()
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      const [path] = result.filePaths
      if (result.canceled || path === undefined) return null
      return recent.addProject(path)
    },
    recentProjects: () => recent.listProjects(),
    reopenProject: (path) => recent.reopenProject(path),
    renameProject: (path, name) => recent.renameProject(path, name),
    async removeProject(path) {
      // The sessions of the project go with it, and with them the conversations of their
      // agents. A project with a session that could not go stays, to be removed again.
      const problems: string[] = []
      for (const kept of await store.listSessions(path)) {
        for (const problem of await drop(kept.id)) problems.push(`${kept.title}: ${problem}`)
      }
      if (problems.length > 0) {
        throw new Error(`The project is kept: ${problems.join(' ')}`)
      }
      return recent.removeProject(path)
    },
    async projectContents(project) {
      if (!(await recent.hasProject(project))) throw new Error('This project is not in the list.')
      return folderContents(project)
    },
    async emptyProject(project) {
      // Only the folder of a project the user opened, and never one that holds more than a project.
      if (!(await recent.hasProject(project))) throw new Error('This project is not in the list.')
      if ([...lives.values()].some((live) => live.session.project.path === project)) {
        throw new Error('Close the session of the project before its folder is emptied.')
      }
      const folder = await realpath(project)
      const kept = neverEmptied(folder, {
        platform: process.platform,
        home: await realpath(homedir()),
        data: await realpath(store.dir)
      })
      if (kept !== undefined) throw new Error(kept)
      // To the Trash: the user can take back what was there.
      const problems = await emptyFolder(folder, (path) => shell.trashItem(path))
      if (problems.length > 0) throw new Error(`Not all could go: ${problems.join(' ')}`)
    },
    async listFolder(project, path) {
      // Only the folders of a project the user opened.
      if (!(await recent.hasProject(project))) throw new Error('This project is not in the list.')
      return listFolder(project, path)
    },
    closedPaths: (project) => recent.closedPaths(project),
    async setClosedPaths(project, closed) {
      const kept = await recent.setClosedPaths(project, closed)
      if (kept === null) throw new Error('This project is not in the list.')
      return kept
    },
    fenceState: async () => ({
      enforced: sandboxTool() !== undefined,
      platform: process.platform
    }),
    listAgents: () => listAgents(),
    readCatalog: (name) => readCatalog(name, { name: 'aivengers', version: app.getVersion() }),
    async pickFiles() {
      const options: Electron.OpenDialogOptions = {
        title: 'Attach files',
        properties: ['openFile', 'multiSelections']
      }
      const window = BrowserWindow.getFocusedWindow()
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      return result.canceled ? [] : result.filePaths
    },
    async startSession(request) {
      const result = await startSession(request, { isOpened: (path) => recent.hasProject(path) })
      if (!('session' in result)) return result
      // The session keeps its own copy of the files: the user may move or change them.
      let session: Session
      try {
        session = await copyGiven(request, result.session)
      } catch (error) {
        await store.discardSession(result.session)
        return { problems: [`The files could not be copied: ${errorMessage(error)}`] }
      }
      begin(session).lead.sendStartMessages(briefOf(session))
      return { session }
    },
    sendUserMessage: async (session, agent, text) =>
      running(session).lead.sendUserMessage(agent, text),
    stopAgent: (session, agent) => running(session).lead.stopAgentTurn(agent),
    configureAgent: (session, agent, change) => running(session).run.configureAgent(agent, change),
    answerPermission: async (session, agent, id, allow) =>
      running(session).run.answerPermission(agent, id, allow),
    sessionSnapshot: async (session) => lives.get(session)?.run.snapshot() ?? null,
    sessionWhiteboard: async (session) => lives.get(session)?.whiteboard.readAsView() ?? null,
    async sessionQna(session) {
      const mode = lives.get(session)?.mode
      return mode !== undefined && isQnaMode(mode) ? mode.qnaState() : null
    },
    mergeQuestions: async (session) => running(session).lead.sendMergeRequest(),
    decideQuestions: async (session, questions, answers) =>
      running(session).lead.sendDecideRequest(questions, answers),
    async keepDraftAnswers(session, answers) {
      const mode = lives.get(session)?.mode
      if (mode !== undefined && isQnaMode(mode)) mode.keepDraftAnswers(answers)
    },
    answerQuestions: async (session, answers) => running(session).lead.sendUserAnswers(answers),
    reviewAnswerChanges: async (session, changes) =>
      running(session).lead.sendChangeRequest(changes),
    saveAnswerChanges: async (session) => running(session).lead.sendSaveRequest(),
    dropAnswerChanges: async (session) => running(session).lead.dropAnswerChanges(),
    async sessionRoom(session) {
      const mode = lives.get(session)?.mode
      return mode instanceof Free ? mode.roomState() : null
    },
    async sendRoomMessage(session, agents, text) {
      const live = running(session)
      const room = roomOf(live)
      // An agent in a turn takes no message: the user is told before anything is said.
      const busy = live.lead.listAgentsInTurn().filter((agent) => agents.includes(agent))
      if (busy.length > 0) {
        throw new Error(
          `${busy.join(', ')} ${busy.length === 1 ? 'is' : 'are'} in a turn: wait, or send to the others.`
        )
      }
      live.lead.sendModeMessages(room.messagesAfterRoomMessage(agents, text))
    },
    async answerHelpRequest(session, id, passOn) {
      const live = running(session)
      live.lead.sendModeMessages(roomOf(live).messagesAfterHelpAnswer(id, passOn))
    },
    async writeNote(session, text) {
      const live = running(session)
      live.lead.sendModeMessages(roomOf(live).messagesAfterUserNote(text))
    },
    async removeNote(session, note) {
      const live = running(session)
      live.lead.sendModeMessages(roomOf(live).messagesAfterNoteRemoval(note))
    },
    closeSession: async (session) => end(session),
    listSessions: (project) => store.listSessions(project),
    async openSession(id) {
      const saved = await store.readSession(id)
      if (saved === undefined) throw new Error('This session is no longer kept.')
      const folder = saved.session.project.path
      const there = await stat(folder).then(
        (info) => info.isDirectory(),
        () => false
      )
      if (!there) throw new Error(`The folder of the project is not there: ${folder}`)
      const old = saved.waitingQuestions
      const keptQna: QnaState | undefined =
        saved.qna ??
        (old === undefined
          ? undefined
          : {
              round: old.round,
              signals: {},
              readBy: [],
              merging: false,
              list: {
                questions: old.questions,
                ...(old.problem === undefined ? {} : { problem: old.problem }),
                ...(old.draftAnswers === undefined ? {} : { draftAnswers: old.draftAnswers })
              }
            })
      begin(saved.session, saved.agents, saved.answeredRounds, keptQna, saved.notes, saved.room)
      return saved.session
    },
    async renameSession(id, title) {
      // The session that runs keeps the setup it started with.
      if (lives.has(id)) throw new Error('Close the session before renaming it.')
      return store.renameSession(id, title)
    },
    async deleteSession(id) {
      const problems = await drop(id)
      if (problems.length > 0) {
        throw new Error(`The session is kept: ${problems.join(' ')}`)
      }
    }
  }
}

/** Answers each request of the interface on its IPC channel. */
export function registerApi(api: Api): void {
  for (const method of API_METHODS) {
    const answer = api[method] as (...args: unknown[]) => Promise<unknown>
    ipcMain.handle(channelOf(method), (_event, ...args: unknown[]) => answer(...args))
  }
}
