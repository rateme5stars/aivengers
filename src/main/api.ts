import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { stat } from 'fs/promises'
import {
  API_METHODS,
  channelOf,
  SNAPSHOT_CHANNEL,
  type AgentView,
  type Api,
  type Session,
  type SessionSnapshot
} from '../shared/api'
import { listAgents } from './agents/agents'
import { readCatalog } from './agents/catalog/catalog'
import { sandboxTool } from './fence/machine'
import { listFolder } from './folders'
import { forget } from './session/forget'
import { LiveSession, roadOpener } from './session/live'
import { startSession } from './session/start'
import type { SessionStore } from './session/store'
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
  /** The session that runs, if one does. */
  let live: { session: Session; run: LiveSession } | undefined
  const running = (): LiveSession => {
    if (live === undefined) throw new Error('No session is running.')
    return live.run
  }

  /** Runs a session: each change goes to the window, and is kept. */
  function begin(session: Session, kept?: Record<string, AgentView>): LiveSession {
    end()
    const keep = (snapshot: SessionSnapshot): void =>
      store.save({ session, agents: snapshot.agents, updatedAt: new Date().toISOString() })
    const run = new LiveSession(
      session,
      (snapshot) => {
        publish(snapshot)
        keep(snapshot)
      },
      // Each CLI starts inside the fence of the project, as the user ticked it then.
      roadOpener(() => recent.closed(session.project.path)),
      kept
    )
    live = { session, run }
    keep(run.snapshot())
    return run
  }

  /** Stops the session that runs; it stays kept, with all that happened in it. */
  function end(): void {
    if (live === undefined) return
    live.run.close()
    store.flush(live.session.id)
    live = undefined
  }
  // The agents do not outlive the app, and nothing of the session is lost.
  app.on('will-quit', end)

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
    removeProject: (path) => recent.remove(path),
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
    async startSession(request) {
      const result = await startSession(request, { isOpened: (path) => recent.has(path) })
      if ('session' in result) begin(result.session).start()
      return result
    },
    say: async (agent, text) => running().say(agent, text),
    stopAgent: (agent) => running().stop(agent),
    configureAgent: (agent, change) => running().configure(agent, change),
    answerPermission: async (agent, id, allow) => running().answer(agent, id, allow),
    snapshot: async () => live?.run.snapshot() ?? null,
    closeSession: async () => end(),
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
      if (live?.session.id === id) throw new Error('Close the session before renaming it.')
      return store.rename(id, title)
    },
    async deleteSession(id) {
      if (live?.session.id === id) end()
      const saved = await store.read(id)
      if (saved === undefined) return
      // The conversation of each agent in its own CLI goes first: a session
      // whose conversations could not all go stays, to be deleted again.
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
      if (problems.length > 0) {
        throw new Error(`The session is kept: ${problems.join(' ')}`)
      }
      await store.remove(id)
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
