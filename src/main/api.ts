import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { realpath, stat } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import {
  API_METHODS,
  channelOf,
  SNAPSHOT_CHANNEL,
  type AgentView,
  type Api,
  type Session,
  type SessionSnapshot,
  type StartRequest
} from '../shared/api'
import { listAgents } from './agents/agents'
import { readCatalog } from './agents/catalog/catalog'
import { sandboxTool } from './fence/machine'
import { emptyFolder, folderContents, listFolder, neverEmptied } from './folders'
import { forget } from './session/forget'
import { LiveSession, roadOpener } from './session/live'
import { startSession } from './session/start'
import type { SessionStore } from './session/store'
import { agentFolders, copyUploads, firstMessage, SHARED } from './session/uploads'
import type { RecentProjects } from './projects'

/** Sends a new snapshot of the session to the window. */
function publish(snapshot: SessionSnapshot): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(SNAPSHOT_CHANNEL, snapshot)
  }
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** The answers of the main process to the requests of the interface. */
export function createApi(recent: RecentProjects, store: SessionStore): Api {
  /**
   * The sessions that run, by id: several at once, but one at most for each
   * project, so that two sessions never work on one folder.
   */
  const lives = new Map<string, { session: Session; run: LiveSession }>()
  const running = (id: string): LiveSession => {
    const live = lives.get(id)
    if (live === undefined) throw new Error('This session is not running.')
    return live.run
  }

  /** Where each agent's own files are in a session, by the name of the agent. */
  function ownFolders(session: Session): Map<string, string> {
    const names = session.agents.map((agent) => agent.name)
    const folders = agentFolders(names)
    return new Map(names.map((name, index) => [name, store.uploadsOf(session, folders[index])]))
  }

  /**
   * The folders of the files an agent of a session was given, which it reads:
   * those given to every agent, and its own.
   */
  function givenTo(session: Session, name: string): string[] {
    const agent = session.agents.find((one) => one.name === name)
    return [
      ...(session.files?.length ? [store.uploadsOf(session, SHARED)] : []),
      ...(agent?.files?.length ? [ownFolders(session).get(name)!] : [])
    ]
  }

  /** The first message of an agent: the goal, with what it was given, each file by its whole path. */
  function firstOf(session: Session, agent: Session['agents'][number]): string {
    const shared = store.uploadsOf(session, SHARED)
    const own = ownFolders(session).get(agent.name)!
    return firstMessage(session.goal, {
      shared: (session.files ?? []).map((name) => join(shared, name)),
      ...(agent.context === undefined ? {} : { context: agent.context }),
      own: (agent.files ?? []).map((name) => join(own, name))
    })
  }

  /** Copies what the user gave with the goal into the session, each agent's own apart. */
  async function copyGiven(request: StartRequest, session: Session): Promise<Session> {
    const files = request.files ?? []
    const shared =
      files.length > 0 ? await copyUploads(files, store.uploadsOf(session, SHARED)) : []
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
  function begin(session: Session, kept?: Record<string, AgentView>): LiveSession {
    for (const [id, live] of [...lives]) {
      if (id === session.id || live.session.project.path === session.project.path) end(id)
    }
    const keep = (snapshot: SessionSnapshot): void =>
      store.save({ session, agents: snapshot.agents, updatedAt: new Date().toISOString() })
    const run = new LiveSession(
      session,
      (snapshot) => {
        publish(snapshot)
        keep(snapshot)
      },
      // Each CLI starts inside the fence of the project, as the user ticked it then.
      // Each agent reads the files it was given.
      roadOpener(
        () => recent.closed(session.project.path),
        (agent) => givenTo(session, agent.name)
      ),
      kept
    )
    lives.set(session.id, { session, run })
    keep(run.snapshot())
    return run
  }

  /** Stops a session that runs; it stays kept, with all that happened in it. */
  function end(id: string): void {
    const live = lives.get(id)
    if (live === undefined) return
    lives.delete(id)
    live.run.close()
    store.flush(id)
  }
  /**
   * Deletes a kept session, stopped first if it runs. The conversation of each
   * agent in its own CLI goes first: a session whose conversations could not
   * all go stays, to be deleted again. Returns why each one could not go.
   */
  async function drop(id: string): Promise<string[]> {
    end(id)
    const saved = await store.read(id)
    if (saved === undefined) return []
    const problems: string[] = []
    for (const agent of saved.session.agents) {
      const conversation = saved.agents[agent.name]?.sessionId
      if (conversation === undefined) continue
      try {
        await forget(agent.brand, conversation, saved.session.project.path)
      } catch (error) {
        problems.push(`${agent.name}: ${reason(error)}`)
      }
    }
    if (problems.length === 0) await store.remove(id)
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
      return recent.add(path)
    },
    recentProjects: () => recent.list(),
    reopenProject: (path) => recent.reopen(path),
    renameProject: (path, name) => recent.rename(path, name),
    async removeProject(path) {
      // The sessions of the project go with it, and with them the conversations of their
      // agents. A project with a session that could not go stays, to be removed again.
      const problems: string[] = []
      for (const kept of await store.list(path)) {
        for (const problem of await drop(kept.id)) problems.push(`${kept.title}: ${problem}`)
      }
      if (problems.length > 0) {
        throw new Error(`The project is kept: ${problems.join(' ')}`)
      }
      return recent.remove(path)
    },
    async projectContents(project) {
      if (!(await recent.has(project))) throw new Error('This project is not in the list.')
      return folderContents(project)
    },
    async emptyProject(project) {
      // Only the folder of a project the user opened, and never one that holds more than a project.
      if (!(await recent.has(project))) throw new Error('This project is not in the list.')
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
      if (!(await recent.has(project))) throw new Error('This project is not in the list.')
      return listFolder(project, path)
    },
    closedPaths: (project) => recent.closed(project),
    async setClosedPaths(project, closed) {
      const kept = await recent.setClosed(project, closed)
      if (kept === null) throw new Error('This project is not in the list.')
      return kept
    },
    fenceState: async () => ({
      enforced: sandboxTool() !== undefined,
      platform: process.platform
    }),
    agents: () => listAgents(),
    catalog: (name) => readCatalog(name, { name: 'aivengers', version: app.getVersion() }),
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
      const result = await startSession(request, { isOpened: (path) => recent.has(path) })
      if (!('session' in result)) return result
      // The session keeps its own copy of the files: the user may move or change them.
      let session: Session
      try {
        session = await copyGiven(request, result.session)
      } catch (error) {
        await store.discard(result.session)
        return { problems: [`The files could not be copied: ${reason(error)}`] }
      }
      begin(session).start((agent) => firstOf(session, agent))
      return { session }
    },
    say: async (session, agent, text) => running(session).say(agent, text),
    stopAgent: (session, agent) => running(session).stop(agent),
    configureAgent: (session, agent, change) => running(session).configure(agent, change),
    answerPermission: async (session, agent, id, allow) =>
      running(session).answer(agent, id, allow),
    snapshot: async (session) => lives.get(session)?.run.snapshot() ?? null,
    closeSession: async (session) => end(session),
    listSessions: (project) => store.list(project),
    async openSession(id) {
      const saved = await store.read(id)
      if (saved === undefined) throw new Error('This session is no longer kept.')
      const folder = saved.session.project.path
      const there = await stat(folder).then(
        (info) => info.isDirectory(),
        () => false
      )
      if (!there) throw new Error(`The folder of the project is not there: ${folder}`)
      begin(saved.session, saved.agents)
      return saved.session
    },
    async renameSession(id, title) {
      // The session that runs keeps the setup it started with.
      if (lives.has(id)) throw new Error('Close the session before renaming it.')
      return store.rename(id, title)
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
