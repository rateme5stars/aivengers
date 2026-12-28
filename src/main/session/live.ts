import type {
  Activity,
  AgentChange,
  AgentView,
  ClosedPath,
  PermissionAsk,
  Session,
  SessionAgent,
  SessionSnapshot,
  TurnUsage
} from '../../shared/api'
import { AGENTS, locateAgents } from '../agents/agents'
import { posix } from 'path'
import {
  fenceNote,
  fenceRules,
  pathRuleText,
  writeNoFenceNote,
  writeNoFenceRules
} from '../fence/explain'
import { buildFence, thisMachine, NEEDS, sandboxTool } from '../fence/machine'
import type { Fence } from '../fence/rules'
import { appTools, type AgentTool, type AppTools, type ToolsEndpoint } from '../tools/server'
import { NeedsNewStart, type AgentRoad, type Listener } from './agent'
import { openAgy } from './agy'
import { openClaude } from './claude'
import { openCodex } from './codex'
import { openGrok } from './grok'
import { addUsage } from './usage'

/**
 * Opens the road to an agent in the folder of the project, or says why it
 * cannot. `resume` is the conversation it goes on with, as its CLI named it.
 */
export type Opener = (
  agent: SessionAgent,
  cwd: string,
  listen: Listener,
  resume?: string
) => Promise<AgentRoad>

/**
 * The road, whose first message carries `note` before the user's words when
 * there is one, and whose `closing` goes with it when it closes.
 */
export function withFirstNote(road: AgentRoad, note?: string, closing?: () => void): AgentRoad {
  let first = note !== undefined
  return {
    sendMessage: (text) => {
      const sent = first ? `${note}\n\nThe user's message:\n${text}` : text
      first = false
      return road.sendMessage(sent)
    },
    stopTurn: () => road.stopTurn(),
    changeSetting: (change) => road.changeSetting(change),
    closeCli: () => {
      road.closeCli()
      closing?.()
    }
  }
}

/** The app's tools for an agent inside `fence`: the rules of it, and `more`, the tools only it has. */
export function fenceTools(
  fence: Fence,
  tools: AppTools = appTools,
  more: AgentTool[] = []
): Promise<ToolsEndpoint> {
  const real = thisMachine().realPath
  return tools.openEndpoint({
    more,
    rules: (path) =>
      // A path the agent names is from the project, behind every link, as the system sees it.
      path === undefined
        ? fenceRules(fence)
        : pathRuleText(fence, real(posix.resolve(fence.project, path)))
  })
}

/**
 * The app's tools for an agent no fence holds: the tools only it has, and
 * rules that say so, with the paths the user closed and asks it to leave.
 */
export function openToolsWithoutFence(
  project: string,
  closed: ClosedPath[],
  tools: AppTools = appTools,
  more: AgentTool[] = []
): Promise<ToolsEndpoint> {
  const paths = closed.map((one) => one.path)
  return tools.openEndpoint({ more, rules: () => writeNoFenceRules(project, paths) })
}

/** The fence, with `folders` opened to read: they hold the files the user gave the agent. */
export function withGivenFolders(
  fence: Fence,
  folders: string[],
  real = thisMachine().realPath
): Fence {
  if (folders.length === 0) return fence
  const given = folders.map((path) => ({ path: real(path), write: false, given: true }))
  return { ...fence, open: [...fence.open, ...given] }
}

/**
 * The road to each CLI the app can reach. Where the system has a sandbox,
 * the CLI starts inside the fence of the project: `closedOf` gives the paths
 * the user closed, as they are when it starts, and `givenOf` the folders of
 * the files the user gave the agent, which it reads. A new conversation
 * inside the fence starts with the note of the fence; one that goes on has
 * it already. `toolsOf` gives the tools only that agent has, beside the rules.
 * Where `fenced` says no, for the user started the session so, or where the
 * system has no sandbox, the CLI runs as in a terminal: it has the same
 * tools, and its note and its rules say that nothing holds it.
 */
export function roadOpener(
  closedOf: () => Promise<ClosedPath[]> = async () => [],
  givenOf: (agent: SessionAgent) => string[] = () => [],
  toolsOf: (agent: SessionAgent) => AgentTool[] = () => [],
  fenced: () => boolean = () => true
): Opener {
  return async (agent, cwd, listen, resume) => {
    const { road, fence, closed, tools } = await openAgentCli(
      agent,
      cwd,
      listen,
      closedOf,
      givenOf,
      toolsOf,
      fenced(),
      resume
    )
    const note =
      resume !== undefined
        ? undefined
        : fence === undefined
          ? writeNoFenceNote(closed.map((one) => one.path))
          : fenceNote()
    return withFirstNote(road, note, tools.closeEndpoint)
  }
}

/** The road to the CLI of one agent, and the fence it runs in. */
async function openAgentCli(
  agent: SessionAgent,
  cwd: string,
  listen: Listener,
  closedOf: () => Promise<ClosedPath[]>,
  givenOf: (agent: SessionAgent) => string[],
  toolsOf: (agent: SessionAgent) => AgentTool[],
  fenced: boolean,
  resume?: string
): Promise<{ road: AgentRoad; fence?: Fence; closed: ClosedPath[]; tools: ToolsEndpoint }> {
  const located = (await locateAgents()).get(agent.brand)
  if (located === undefined) {
    const binary = AGENTS.find((one) => one.name === agent.brand)?.binary ?? agent.brand
    throw new Error(`${agent.title}: the “${binary}” command is not installed.`)
  }
  const needs = NEEDS[agent.brand]
  const given = givenOf(agent)
  const closed = await closedOf()
  const fence =
    !fenced || needs === undefined || sandboxTool() === undefined
      ? undefined
      : withGivenFolders(buildFence(cwd, closed, needs, [located.file], located.env), given)
  // With a fence or without, the agent can ask the app for its rules, and has the tools the mode gives it.
  const tools =
    fence === undefined
      ? await openToolsWithoutFence(cwd, closed, appTools, toolsOf(agent))
      : await fenceTools(fence, appTools, toolsOf(agent))
  const ways = {
    listen,
    ...(resume === undefined ? {} : { resume }),
    ...(fence === undefined ? {} : { fence }),
    tools: { name: tools.name, url: tools.url, tools: tools.tools },
    ...(given.length === 0 ? {} : { given })
  }
  const open = (): AgentRoad | Promise<AgentRoad> => {
    switch (agent.brand) {
      case 'claude':
        return openClaude(located, agent, cwd, ways)
      case 'codex':
        return openCodex(located, agent, cwd, ways)
      case 'agy':
        return openAgy(located, agent, cwd, ways)
      case 'grok':
        return openGrok(located, agent, cwd, ways)
      default:
        throw new Error(`The app cannot reach ${agent.title} agents yet.`)
    }
  }
  try {
    return {
      road: await open(),
      ...(fence === undefined ? {} : { fence }),
      closed,
      tools
    }
  } catch (error) {
    tools.closeEndpoint()
    throw error
  }
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * How a turn of an agent ended. `done`: its CLI finished it. `failed`: the
 * CLI could not open, or broke off, with why. `stopped`: it was stopped.
 */
export interface TurnEnd {
  outcome: 'done' | 'failed' | 'stopped'
  /** Why it failed, in the words of the app or of the CLI. */
  error?: string
  /**
   * The CLI could not go on with the conversation the agent had, and started
   * a new one in this turn: the agent remembers nothing of what came before.
   */
  newConversation?: boolean
}

/** What an agent is at, at one moment. */
export interface AgentWork {
  /** Whether it is in a turn now. */
  working: boolean
  /** The last message it got; empty before the first. */
  lastMessage: string
  /** All it wrote since that message: so far, while it works. */
  lastReply: string
  /** Whether its CLI named a conversation to go on with: without one, its next turn starts a new one. */
  hasConversation: boolean
}

/** One agent of a session that runs, for the one that talks to it. */
export interface LiveAgent {
  /**
   * Sends the agent a message: it answers in a turn of its own. Its CLI
   * opens with the first one. A CLI takes one turn at a time: an agent that
   * is in one takes no message. Gives how the turn ended, when it did.
   */
  sendMessage(text: string): Promise<TurnEnd>
  /** Stops the turn the agent is in: what it asked permission for is not answered any more. */
  stopTurn(): Promise<void>
}

/**
 * The session that runs, on the side of the CLIs: the road to each agent,
 * what each was sent and did, and what each asks the user's permission for.
 * Each change goes to `publish`.
 *
 * It talks to no agent itself: `agent` gives an agent to the one that does.
 * What a CLI asks the user, and the user's answer, go through it.
 */
export class LiveSession {
  private readonly views: Record<string, AgentView> = {}
  private readonly roads = new Map<string, Promise<AgentRoad>>()
  /** The agents whose turn the user stopped. */
  private readonly stopped = new Set<string>()
  /** The turn each agent is in, by its name: when it started, and the tokens its CLI counted so far. */
  private readonly turns = new Map<
    string,
    { startedAt: number; usage?: TurnUsage; context?: number }
  >()
  /** What the agents wait for the user's permission for, by the id of each request. */
  private readonly asked = new Map<
    string,
    { agent: string; settle: (allowed: boolean | undefined) => void }
  >()
  /** The number of the last request: each has its own id in the session. */
  private requests = 0
  private closed = false
  /** The number of the last change. */
  private version = 0

  /**
   * `kept` is what each agent was sent and did when the session was open
   * last: the agents go on with their conversations.
   */
  constructor(
    private readonly session: Session,
    private readonly publish: (snapshot: SessionSnapshot) => void,
    private readonly open: Opener,
    kept: Record<string, AgentView> = {}
  ) {
    for (const { name, model, effort, mode } of session.agents) {
      const view = kept[name]
      if (view === undefined) {
        this.views[name] = { status: 'waiting', activity: [], setting: { model, effort, mode } }
        continue
      }
      // Its questions went with the CLI that asked them; a turn that failed is still its last.
      const again: AgentView = {
        ...structuredClone(view),
        status: view.status === 'failed' ? 'failed' : 'waiting'
      }
      delete again.permissions
      this.views[name] = again
    }
  }

  /** What the window shows, as it is now. */
  snapshot(): SessionSnapshot {
    return { session: this.session.id, version: this.version, agents: structuredClone(this.views) }
  }

  /**
   * All an agent wrote in its last turn, in order, with an empty line between
   * two pieces. The last turn starts at the last message the agent was sent:
   * while the agent still works, it is what the agent wrote so far. Empty
   * when the agent wrote nothing, or had no turn yet.
   */
  readLastTurnReply(name: string): string {
    const view = this.views[name]
    if (view === undefined) throw new Error(`No agent of the session is called ${name}.`)
    const lastSent = view.activity.findLastIndex((entry) => entry.kind === 'sent')
    return view.activity
      .slice(lastSent + 1)
      .flatMap((entry) => (entry.kind === 'text' ? [entry.text] : []))
      .join('\n\n')
  }

  /**
   * What an agent is at now: whether it works, the last message it got, and
   * all it wrote since, as `readLastTurnReply` gives it. Throws when no agent
   * has the name.
   */
  readAgentWork(name: string): AgentWork {
    const view = this.views[name]
    if (view === undefined) throw new Error(`No agent of the session is called ${name}.`)
    const lastSent = view.activity.findLast((entry) => entry.kind === 'sent')
    return {
      working: view.status === 'working',
      lastMessage: lastSent?.kind === 'sent' ? lastSent.text : '',
      lastReply: this.readLastTurnReply(name),
      hasConversation: view.sessionId !== undefined
    }
  }

  /**
   * Takes in an agent that comes while the session runs: the session lists
   * it already. Its CLI opens with its first message.
   */
  addAgent(name: string): void {
    const { model, effort, mode } = this.findAgent(name)
    if (this.views[name] !== undefined) throw new Error(`${name} is in the session already.`)
    this.views[name] = { status: 'waiting', activity: [], setting: { model, effort, mode } }
    this.publishChange()
  }

  /**
   * Ends the CLI of an agent that is in no turn: what it asked permission for
   * goes with it. Its conversation is kept: its next message opens a CLI
   * that goes on with it.
   */
  closeAgentCli(name: string): void {
    this.findAgent(name)
    if (this.views[name].status === 'working') {
      throw new Error(`${name} is still working on its turn.`)
    }
    this.withdrawPermissions(name)
    this.dropAgentRoad(name)
  }

  /**
   * Forgets the conversation an agent has in its CLI: its next turn would
   * start a new one. Returns the id the CLI gave it, when it gave one.
   */
  forgetAgentConversation(name: string): string | undefined {
    this.findAgent(name)
    const id = this.views[name].sessionId
    if (id === undefined) return undefined
    delete this.views[name].sessionId
    this.publishChange()
    return id
  }

  /** Tells the window of a change. */
  private publishChange(): void {
    this.version += 1
    this.publish(this.snapshot())
  }

  /** An agent of the session, by its name, to talk to. */
  agent(name: string): LiveAgent {
    const agent = this.findAgent(name)
    return {
      sendMessage: (text) => {
        this.findAgent(name)
        if (text.trim() === '') throw new Error('The message is empty.')
        if (this.views[name].status === 'working') {
          throw new Error(`${name} is still working on its turn.`)
        }
        this.views[name].status = 'working'
        this.addActivity(name, { kind: 'sent', text })
        return this.runTurn(agent, text)
      },
      stopTurn: async () => {
        this.findAgent(name)
        const road = this.roads.get(name)
        if (road === undefined || this.views[name].status !== 'working') return
        this.stopped.add(name)
        this.withdrawPermissions(name)
        await (await road).stopTurn()
      }
    }
  }

  /** The user's answer to what an agent asks permission for. */
  answerPermission(name: string, id: string, allow: boolean): void {
    this.findAgent(name)
    const request = this.asked.get(id)
    if (request?.agent !== name)
      throw new Error(`${name} does not wait for this permission any more.`)
    request.settle(allow)
  }

  /** Puts what an agent asks permission for to the user, until the user answers or it is withdrawn. */
  private askPermission(
    name: string,
    asked: PermissionAsk,
    signal?: AbortSignal
  ): Promise<boolean | undefined> {
    if (this.closed || signal?.aborted) return Promise.resolve(undefined)
    this.requests += 1
    const id = String(this.requests)
    const view = this.views[name]
    return new Promise((resolve) => {
      const withdrawn = (): void => settle(undefined)
      const settle = (allowed: boolean | undefined): void => {
        if (!this.asked.delete(id)) return
        signal?.removeEventListener('abort', withdrawn)
        view.permissions = (view.permissions ?? []).filter((request) => request.id !== id)
        if (view.permissions.length === 0) delete view.permissions
        if (!this.closed) this.publishChange()
        resolve(allowed)
      }
      signal?.addEventListener('abort', withdrawn, { once: true })
      this.asked.set(id, { agent: name, settle })
      view.permissions = [...(view.permissions ?? []), { id, ...asked }]
      this.publishChange()
    })
  }

  /** Withdraws what agents ask permission for: those of one agent, or of every one. */
  private withdrawPermissions(name?: string): void {
    for (const request of [...this.asked.values()]) {
      if (name === undefined || request.agent === name) request.settle(undefined)
    }
  }

  /** Changes the model, effort or mode of an agent: its CLI takes them for its next turn. */
  async configureAgent(name: string, change: AgentChange): Promise<void> {
    this.findAgent(name)
    const road = this.roads.get(name)
    // A CLI that is not open yet opens with them.
    if (road !== undefined) {
      try {
        await (await road).changeSetting(change)
      } catch (error) {
        if (!(error instanceof NeedsNewStart)) throw error
        // A turn would end with its CLI.
        if (this.views[name].status === 'working') {
          throw new Error(
            `${name} takes this change only when its CLI starts again: make it once its turn has ended.`,
            { cause: error }
          )
        }
        // Its CLI ends here: the next message opens it with the change, on the same conversation.
        this.dropAgentRoad(name)
      }
    }
    if (this.closed) return
    this.views[name].setting = { ...change }
    this.publishChange()
  }

  /**
   * Ends the session: the CLI of every agent stops, and nothing is published
   * any more. A turn that runs ends here, and says so.
   */
  stopAllClis(): void {
    if (this.closed) return
    this.withdrawPermissions()
    let ended = false
    for (const view of Object.values(this.views)) {
      if (view.status !== 'working') continue
      view.status = 'waiting'
      view.activity.push(
        { kind: 'error', text: 'The session closed during this turn.' },
        this.endTurn(this.nameOf(view))
      )
      ended = true
    }
    if (ended) this.publishChange()
    this.closed = true
    for (const road of this.roads.values())
      road.then(
        (open) => open.closeCli(),
        () => {}
      )
    this.roads.clear()
  }

  private findAgent(name: string): SessionAgent {
    if (this.closed) throw new Error('The session is closed.')
    const agent = this.session.agents.find((one) => one.name === name)
    if (agent === undefined) throw new Error(`No agent of the session is called ${name}.`)
    return agent
  }

  private addActivity(name: string, activity: Activity): void {
    if (this.closed) return
    this.views[name].activity.push(activity)
    this.publishChange()
  }

  /** One turn: the message goes, the agent works, and the turn ends, well or not. */
  private async runTurn(agent: SessionAgent, text: string): Promise<TurnEnd> {
    const { name } = agent
    const conversation = this.views[name].sessionId
    this.turns.set(name, { startedAt: Date.now() })
    let end: TurnEnd = { outcome: 'done' }
    try {
      const road = await this.openAgentRoad(agent)
      await road.sendMessage(text)
    } catch (error) {
      end = { outcome: 'failed', error: errorMessage(error) }
    }
    // A turn that was stopped is no failure, whatever the CLI says of it.
    if (this.stopped.delete(name)) end = { outcome: 'stopped' }
    // A session that closed ended its turns itself, and said so.
    if (this.closed) return { outcome: 'failed', error: 'The session closed during this turn.' }
    // What the agent asked permission for went with its turn, however it ended.
    this.withdrawPermissions(name)
    if (end.outcome === 'failed') {
      this.addActivity(name, { kind: 'error', text: end.error! })
      // Whatever failed, the CLI is not trusted any more: the next message starts a new one.
      this.dropAgentRoad(name)
    }
    if (end.outcome === 'stopped')
      this.addActivity(name, { kind: 'error', text: 'You stopped this turn.' })
    this.views[name].status = end.outcome === 'failed' ? 'failed' : 'waiting'
    this.addActivity(name, this.endTurn(name, end.outcome === 'failed'))
    // The CLI names another conversation than the one it was to go on with: it started anew.
    if (conversation !== undefined && this.views[name].sessionId !== conversation) {
      end = { ...end, newConversation: true }
    }
    return end
  }

  /** The name of the agent a view is of. */
  private nameOf(view: AgentView): string {
    return Object.keys(this.views).find((name) => this.views[name] === view) ?? ''
  }

  /** The entry that ends the turn an agent is in: how long it ran, the tokens its CLI counted, how many its conversation holds, and whether it failed. */
  private endTurn(name: string, failed = false): Extract<Activity, { kind: 'turn_end' }> {
    const turn = this.turns.get(name)
    this.turns.delete(name)
    return {
      kind: 'turn_end',
      ...(turn === undefined ? {} : { ms: Date.now() - turn.startedAt }),
      ...(turn?.usage === undefined ? {} : { usage: turn.usage }),
      ...(turn?.context === undefined ? {} : { context: turn.context }),
      ...(failed ? { failed: true as const } : {})
    }
  }

  /**
   * Ends the CLI of an agent and forgets its road: the next message opens a
   * new one, which goes on with the conversation the agent had.
   */
  private dropAgentRoad(name: string): void {
    const road = this.roads.get(name)
    this.roads.delete(name)
    road?.then(
      (open) => {
        try {
          open.closeCli()
        } catch {
          // It is gone already.
        }
      },
      () => {}
    )
  }

  private openAgentRoad(agent: SessionAgent): Promise<AgentRoad> {
    let road = this.roads.get(agent.name)
    if (road === undefined) {
      const view = this.views[agent.name]
      road = this.open(
        { ...agent, ...view.setting },
        this.session.project.path,
        {
          activity: (activity) => this.addActivity(agent.name, activity),
          usage: (usage) => {
            const turn = this.turns.get(agent.name)
            if (turn !== undefined) turn.usage = addUsage(turn.usage, usage)
          },
          context: (tokens) => {
            const turn = this.turns.get(agent.name)
            if (turn !== undefined) turn.context = tokens
          },
          setting: (change) => {
            if (this.closed) return
            view.setting = { ...view.setting, ...change }
            this.publishChange()
          },
          session: (id) => {
            if (this.closed || view.sessionId === id) return
            view.sessionId = id
            this.publishChange()
          },
          ask: (asked, signal) => this.askPermission(agent.name, asked, signal)
        },
        view.sessionId
      )
      this.roads.set(agent.name, road)
      // A road that could not open is tried again with the next message.
      road.catch(() => this.roads.delete(agent.name))
    }
    return road
  }
}
