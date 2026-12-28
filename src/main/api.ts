import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { stat } from 'fs/promises'
import { join } from 'path'
import {
  API_METHODS,
  channelOf,
  ROOM_CHANNEL,
  SNAPSHOT_CHANNEL,
  TERMINAL_CHANNEL,
  type AgentSetting,
  type AgentView,
  type Api,
  type Note,
  type RoomState,
  type Session,
  type SessionAgent,
  type SessionSnapshot,
  type TerminalEvent
} from '../shared/api'
import { listAgents } from './agents/agents'
import { readCatalog } from './agents/catalog/catalog'
import { sandboxTool } from './fence/machine'
import { listFolder } from './folders'
import { Free, type KeptRoom } from './modes/free/free'
import type { SessionBrief } from './modes/mode'
import { Orchestrator } from './orchestrator/orchestrator'
import { Roster, type KeptRoster } from './roster/roster'
import { forgetConversation } from './session/forget'
import { LiveSession, roadOpener } from './session/live'
import { checkNewAgent, startSession } from './session/start'
import type { SessionStore } from './session/store'
import { agentFolders, copyUploads, SHARED } from './session/uploads'
import type { RecentProjects } from './projects'
import { openUserShell } from './terminal/pty'
import { Terminals } from './terminal/terminals'
import { Whiteboard } from './whiteboard/whiteboard'

/** Sends a new snapshot of the session to the window. */
function publishSnapshot(snapshot: SessionSnapshot): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(SNAPSHOT_CHANNEL, snapshot)
  }
}

/** Tells the window what changed in the room of a session. */
function publishRoom(session: string, state: RoomState): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(ROOM_CHANNEL, session, state)
  }
}

/** Tells the window what a terminal of a session wrote, or that it ended. */
function publishTerminal(session: string, terminal: string, event: TerminalEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(TERMINAL_CHANNEL, session, terminal, event)
  }
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** How long the CLI of an agent that left has to end before its conversation is deleted. */
const FORGET_AFTER_MS = 1500

/**
 * A session that runs. `run` is the side of the CLIs: what a CLI asks the
 * user, and the user's answer, go straight to it. `lead` is given `run`, and
 * all that is said to an agent goes through it. `room` is the mode: it says
 * what is said, and holds what the window shows of it. `roster` is who is in
 * the session and where each stands. `terminals` are the shells the user
 * opened in the project folder: the user's own, not the agents'.
 */
interface Running {
  session: Session
  room: Free
  roster: Roster
  run: LiveSession
  lead: Orchestrator
  terminals: Terminals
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
   * the one of every agent, and its own. None when it was given no file.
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
    const own = ownFolders(session)
    const shared = store.uploadsFolderOf(session, SHARED)
    return {
      ...(session.context === undefined ? {} : { sharedContext: session.context }),
      sharedFiles: (session.files ?? []).map((name) => join(shared, name)),
      agents: session.agents.map((agent) => ({
        name: agent.name,
        cli: agent.title,
        ...(agent.context === undefined ? {} : { privateContext: agent.context }),
        privateFiles: (agent.files ?? []).map((name) => join(own.get(agent.name)!, name))
      }))
    }
  }

  /** The room of a session as the window shows it: what was said, the notes, and each agent as it stands. */
  function roomOf(live: Running): RoomState {
    return {
      ...live.room.roomState(),
      agents: live.session.agents.map((agent) => {
        const member = live.roster.readMember(agent.name)
        return {
          ...agent,
          presence: member.presence,
          ...(member.handedTo === undefined ? {} : { handedTo: member.handedTo })
        }
      })
    }
  }

  /**
   * Takes in an agent that comes while the session runs, with the files it
   * alone is given: the session lists it, and its CLI opens with its first
   * message. Returns every reason it cannot come; none when it did.
   */
  async function takeInAgent(live: Running, setting: AgentSetting): Promise<string[]> {
    const { session } = live
    const checked = await checkNewAgent(
      setting,
      session.agents.map((agent) => agent.name)
    )
    if ('problems' in checked) return checked.problems
    let agent: SessionAgent = checked.agent
    const names = [...session.agents.map((one) => one.name), agent.name]
    const folder = store.uploadsFolderOf(session, agentFolders(names).at(-1)!)
    try {
      if (agent.files?.length) agent = { ...agent, files: await copyUploads(agent.files, folder) }
    } catch (error) {
      return [`The files could not be copied: ${errorMessage(error)}`]
    }
    // The session may have closed while the files were copied.
    if (lives.get(session.id) !== live) return ['This session is not running any more.']
    session.agents.push(agent)
    live.run.addAgent(agent.name)
    return []
  }

  /** Throws when an agent is in a turn: what changes where it stands waits for the end of it. */
  function checkIdle(live: Running, agent: string, what: string): void {
    if (live.lead.listAgentsInTurn().includes(agent)) {
      throw new Error(`${agent} is in a turn: stop it, or wait for its end, before you ${what}.`)
    }
  }

  /** Copies the files the user gave, to every agent and to each one alone, into the session. */
  async function copyGiven(session: Session): Promise<Session> {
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
    const shared = session.files ?? []
    if (shared.length === 0) return { ...session, agents }
    const files = await copyUploads(shared, store.uploadsFolderOf(session, SHARED))
    return { ...session, agents, files }
  }

  /**
   * Runs a session: each change goes to the window, and is kept. The session
   * of its project that runs, if one does, ends first.
   */
  function begin(
    session: Session,
    kept?: Record<string, AgentView>,
    keptNotes?: Note[],
    keptRoom?: KeptRoom,
    keptRoster?: KeptRoster
  ): Running {
    for (const [id, live] of [...lives]) {
      if (id === session.id || live.session.project.path === session.project.path) end(id)
    }
    // The whiteboard and the room are kept with the session: they are there after a restart.
    const keep = (snapshot: SessionSnapshot): void => {
      const { entries, notes } = room.roomState()
      store.saveSession({
        session,
        agents: snapshot.agents,
        ...(notes.length === 0 ? {} : { notes }),
        room: { entries },
        roster: roster.keepRoster(),
        updatedAt: new Date().toISOString()
      })
    }
    const whiteboard = new Whiteboard(() => keep(run.snapshot()), keptNotes)
    // Who is in the session, kept with it: an agent that left or rests is so after a restart.
    let ready = false
    const roster = new Roster(
      session.agents.map((agent) => agent.name),
      () => {
        if (ready) keep(run.snapshot())
      },
      keptRoster
    )
    /** Ends the CLI of an agent that is out for good, and deletes the conversation it had there. */
    const releaseAgent = (name: string): void => {
      const agent = session.agents.find((one) => one.name === name)
      if (agent === undefined || lives.get(session.id)?.run !== run) return
      try {
        run.closeAgentCli(name)
      } catch {
        // Its CLI is gone already, or the session closed.
      }
      const conversation = run.snapshot().agents[name]?.sessionId
      if (conversation === undefined) return
      // The CLI ends first: one that still runs may write its conversation again.
      setTimeout(() => {
        void forgetConversation(agent.brand, conversation, session.project.path).then(
          () => {
            if (lives.get(session.id)?.run === run) run.forgetAgentConversation(name)
          },
          // It stays in the CLI, and goes when the session is deleted.
          () => undefined
        )
      }, FORGET_AFTER_MS)
    }
    // The mode says what is said, to whom and when.
    const room: Free = new Free({
      agents: session.agents.map((agent) => agent.name),
      whiteboard,
      readAgentWork: (agent) => run.readAgentWork(agent),
      roster,
      readBrief: () => briefOf(session),
      releaseAgent,
      startedAt: session.startedAt,
      ...(keptRoom === undefined ? {} : { kept: keptRoom })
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
        () => recent.closedPaths(session.project.path),
        (agent) => givenTo(session, agent.name),
        (agent) => room.toolsFor(agent.name),
        // Unless the user started the session without one.
        () => session.unfenced !== true
      ),
      kept
    )
    const live: Running = {
      session,
      room,
      roster,
      run,
      lead: new Orchestrator(run, room, () => {
        // What an agent handed in, what was said: shown and kept.
        publishRoom(session.id, roomOf(live))
        keep(run.snapshot())
      }),
      terminals: new Terminals(session.project.path, openUserShell, (terminal, event) =>
        publishTerminal(session.id, terminal, event)
      )
    }
    lives.set(session.id, live)
    ready = true
    keep(run.snapshot())
    return live
  }

  /** Stops a session that runs; it stays kept, with all that happened in it. */
  function end(id: string): void {
    const live = lives.get(id)
    if (live === undefined) return
    lives.delete(id)
    live.lead.closeSession()
    live.terminals.closeAllTerminals()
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
    for (const agent of saved.session.agents) {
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
    async listFolder(project, path) {
      // Only the folders of a project the user opened.
      if (!(await recent.hasProject(project))) throw new Error('This project is not in the list.')
      return listFolder(project, path)
    },
    async showProjectFolder(project) {
      // Only the folder of a project the user opened.
      if (!(await recent.hasProject(project))) throw new Error('This project is not in the list.')
      // Electron gives the reason as text when the system could not open it.
      const problem = await shell.openPath(project)
      if (problem !== '') throw new Error(problem)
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
        session = await copyGiven(result.session)
      } catch (error) {
        await store.discardSession(result.session)
        return { problems: [`The files could not be copied: ${errorMessage(error)}`] }
      }
      begin(session).lead.sendStartMessages(briefOf(session))
      return { session }
    },
    async addAgent(session, setting) {
      const live = running(session)
      const problems = await takeInAgent(live, setting)
      if (problems.length > 0) return problems
      live.lead.sendModeMessages(live.room.messagesAfterAddition(setting.name.trim()))
      return []
    },
    async removeAgent(session, agent, handOverTo) {
      const live = running(session)
      checkIdle(live, agent, 'take it out')
      live.lead.sendModeMessages(live.room.messagesAfterRemoval(agent, handOverTo))
    },
    async swapAgent(session, agent, next, handOver) {
      const live = running(session)
      checkIdle(live, agent, 'swap it')
      // Checked before the new agent is taken in: a swap that cannot start changes nothing.
      const presence = live.roster.readPresence(agent)
      if (presence === undefined || presence === 'left' || presence === 'joining') {
        throw new Error(`${agent} is not in the session.`)
      }
      if (live.roster.findLeave(agent) !== undefined) {
        throw new Error(`${agent} is on its way out of the session already.`)
      }
      const problems = await takeInAgent(live, next)
      if (problems.length > 0) return problems
      checkIdle(live, agent, 'swap it')
      live.lead.sendModeMessages(live.room.messagesAfterSwap(agent, next.name.trim(), handOver))
      return []
    },
    async startAgentBreak(session, agent) {
      const live = running(session)
      checkIdle(live, agent, 'put it on a break')
      const messages = live.room.messagesAfterBreakStart(agent)
      // Its CLI ends and keeps the conversation: the message that calls it back opens it again.
      live.run.closeAgentCli(agent)
      live.lead.sendModeMessages(messages)
    },
    async handOverWork(session, from, to) {
      const live = running(session)
      live.lead.sendModeMessages(live.room.messagesAfterHandover(from, to))
    },
    stopAgent: (session, agent) => running(session).lead.stopAgentTurn(agent),
    async configureAgent(session, agent, change) {
      const live = running(session)
      // A turn keeps the model and the effort it started with: the window locks
      // those fields meanwhile. Its mode can change: a turn may be long, and
      // the user is not to answer each question of it for having chosen wrong.
      const now = live.run.snapshot().agents[agent]?.setting
      if (
        live.lead.listAgentsInTurn().includes(agent) &&
        (change.model !== now?.model || change.effort !== now?.effort)
      ) {
        throw new Error(`${agent} is in a turn: change its model and its effort once it has ended.`)
      }
      await live.run.configureAgent(agent, change)
    },
    answerPermission: async (session, agent, id, allow) =>
      running(session).run.answerPermission(agent, id, allow),
    sessionSnapshot: async (session) => lives.get(session)?.run.snapshot() ?? null,
    async sessionRoom(session) {
      const live = lives.get(session)
      return live === undefined ? null : roomOf(live)
    },
    async sendRoomMessage(session, agents, text) {
      const live = running(session)
      // An agent in a turn takes no message: the user is told before anything is said.
      const busy = live.lead.listAgentsInTurn().filter((agent) => agents.includes(agent))
      if (busy.length > 0) {
        throw new Error(
          `${busy.join(', ')} ${busy.length === 1 ? 'is' : 'are'} in a turn: wait, or send to the others.`
        )
      }
      live.lead.sendModeMessages(live.room.messagesAfterRoomMessage(agents, text))
    },
    openTerminal: async (session, cols, rows) =>
      running(session).terminals.openTerminal(cols, rows),
    listTerminals: async (session) => lives.get(session)?.terminals.listTerminals() ?? [],
    readTerminalOutput: async (session, terminal) =>
      running(session).terminals.findTerminal(terminal).readOutput(),
    async writeToTerminal(session, terminal, text) {
      running(session).terminals.findTerminal(terminal).writeInput(text)
    },
    async resizeTerminal(session, terminal, cols, rows) {
      running(session).terminals.findTerminal(terminal).resizeTerminal(cols, rows)
    },
    async closeTerminal(session, terminal) {
      lives.get(session)?.terminals.closeTerminal(terminal)
    },
    async writeNote(session, text) {
      const live = running(session)
      live.lead.sendModeMessages(live.room.messagesAfterUserNote(text))
    },
    async removeNote(session, note) {
      const live = running(session)
      live.lead.sendModeMessages(live.room.messagesAfterNoteRemoval(note))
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
      const live = begin(saved.session, saved.agents, saved.notes, saved.room, saved.roster)
      // What was cut off when it closed: an agent on its way out, a swap half done.
      live.lead.sendModeMessages(live.room.messagesAfterReopen())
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
