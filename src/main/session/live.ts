import type {
  Activity,
  AgentChange,
  AgentView,
  ClosedPath,
  PermissionAsk,
  Session,
  SessionSnapshot
} from '../../shared/api'
import { AGENTS, locateAgents } from '../agents/agents'
import { posix } from 'path'
import { fenceNote, fenceRules, pathRuleText } from '../fence/explain'
import { buildFence, here, NEEDS, sandboxTool } from '../fence/machine'
import type { Fence } from '../fence/rules'
import { appTools, type AppTools, type ToolsEndpoint } from '../tools/server'
import type { AgentRoad, Listener } from './agent'
import { openAgy } from './agy'
import { openClaude } from './claude'
import { openCodex } from './codex'
import { openGrok } from './grok'

/** One agent of a session, with the product name of its CLI. */
type SessionAgent = Session['agents'][number]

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
export function told(road: AgentRoad, note?: string, closing?: () => void): AgentRoad {
  let first = note !== undefined
  return {
    send: (text) => {
      const sent = first ? `${note}\n\nThe user's message:\n${text}` : text
      first = false
      return road.send(sent)
    },
    stop: () => road.stop(),
    configure: (change) => road.configure(change),
    close: () => {
      road.close()
      closing?.()
    }
  }
}

/** The app's tools for an agent inside `fence`: the rules of it. */
export function fenceTools(fence: Fence, tools: AppTools = appTools): Promise<ToolsEndpoint> {
  const real = here().real
  return tools.endpoint({
    rules: (path) =>
      // A path the agent names is from the project, behind every link, as the system sees it.
      path === undefined
        ? fenceRules(fence)
        : pathRuleText(fence, real(posix.resolve(fence.project, path)))
  })
}

/** The fence, with `folders` opened to read: they hold the files the user gave the agent. */
export function withGiven(fence: Fence, folders: string[], real = here().real): Fence {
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
 * it already.
 */
export function roadOpener(
  closedOf: () => Promise<ClosedPath[]> = async () => [],
  givenOf: (agent: SessionAgent) => string[] = () => []
): Opener {
  return async (agent, cwd, listen, resume) => {
    const { road, fence, tools } = await openOne(agent, cwd, listen, closedOf, givenOf, resume)
    if (fence === undefined) return road
    return told(road, resume === undefined ? fenceNote(fence) : undefined, tools?.close)
  }
}

/** The road to the CLI of one agent, and the fence it runs in. */
async function openOne(
  agent: SessionAgent,
  cwd: string,
  listen: Listener,
  closedOf: () => Promise<ClosedPath[]>,
  givenOf: (agent: SessionAgent) => string[],
  resume?: string
): Promise<{ road: AgentRoad; fence?: Fence; tools?: ToolsEndpoint }> {
  const located = (await locateAgents()).get(agent.brand)
  if (located === undefined) {
    const binary = AGENTS.find((one) => one.name === agent.brand)?.binary ?? agent.brand
    throw new Error(`${agent.title}: the “${binary}” command is not installed.`)
  }
  const needs = NEEDS[agent.brand]
  const given = givenOf(agent)
  const fence =
    needs === undefined || sandboxTool() === undefined
      ? undefined
      : withGiven(buildFence(cwd, await closedOf(), needs, [located.file], located.env), given)
  // Inside the fence, the agent can ask the app for its rules.
  const tools = fence === undefined ? undefined : await fenceTools(fence)
  const ways = {
    listen,
    ...(resume === undefined ? {} : { resume }),
    ...(fence === undefined ? {} : { fence }),
    ...(tools === undefined ? {} : { tools: { name: tools.name, url: tools.url } }),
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
      ...(tools === undefined ? {} : { tools })
    }
  } catch (error) {
    tools?.close()
    throw error
  }
}

/** The road to each CLI, inside a fence that closes no path of the project. */
export const openRoad: Opener = roadOpener()

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/**
 * The session that runs: what each agent was sent and did, and the road to
 * it. The road opens with the first message to the agent. Each change goes
 * to `publish`.
 */
export class LiveSession {
  private readonly views: Record<string, AgentView> = {}
  private readonly roads = new Map<string, Promise<AgentRoad>>()
  /** The agents whose turn the user stopped. */
  private readonly stopped = new Set<string>()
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
    private readonly open: Opener = openRoad,
    kept: Record<string, AgentView> = {}
  ) {
    for (const { name, model, effort, mode } of session.agents) {
      const view = kept[name]
      if (view === undefined) {
        this.views[name] = { status: 'waiting', activity: [], setting: { model, effort, mode } }
        continue
      }
      // Its questions went with the CLI that asked them.
      const again: AgentView = { ...structuredClone(view), status: 'waiting' }
      delete again.permissions
      this.views[name] = again
    }
  }

  /**
   * Starts the session: every agent gets the goal, as the user wrote it, or
   * what `messageOf` makes of it: the goal with what came with it.
   */
  start(messageOf: (agent: SessionAgent) => string = () => this.session.goal): void {
    for (const agent of this.session.agents) this.say(agent.name, messageOf(agent))
  }

  /** What the window shows, as it is now. */
  snapshot(): SessionSnapshot {
    return { session: this.session.id, version: this.version, agents: structuredClone(this.views) }
  }

  /** Tells the window of a change. */
  private changed(): void {
    this.version += 1
    this.publish(this.snapshot())
  }

  /** Sends a message to an agent: it answers in a turn of its own. */
  say(name: string, text: string): void {
    const agent = this.agent(name)
    if (text.trim() === '') throw new Error('The message is empty.')
    if (this.views[name].status === 'working') {
      throw new Error(`${name} is still working on its turn.`)
    }
    this.views[name].status = 'working'
    this.add(name, { kind: 'sent', text })
    void this.turn(agent, text)
  }

  /** Stops the turn an agent is in: what it asked permission for is not answered any more. */
  async stop(name: string): Promise<void> {
    this.agent(name)
    const road = this.roads.get(name)
    if (road === undefined || this.views[name].status !== 'working') return
    this.stopped.add(name)
    this.withdraw(name)
    await (await road).stop()
  }

  /** The user's answer to what an agent asks permission for. */
  answer(name: string, id: string, allow: boolean): void {
    this.agent(name)
    const request = this.asked.get(id)
    if (request?.agent !== name)
      throw new Error(`${name} does not wait for this permission any more.`)
    request.settle(allow)
  }

  /** Puts what an agent asks permission for to the user, until the user answers or it is withdrawn. */
  private ask(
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
        if (!this.closed) this.changed()
        resolve(allowed)
      }
      signal?.addEventListener('abort', withdrawn, { once: true })
      this.asked.set(id, { agent: name, settle })
      view.permissions = [...(view.permissions ?? []), { id, ...asked }]
      this.changed()
    })
  }

  /** Withdraws what agents ask permission for: those of one agent, or of every one. */
  private withdraw(name?: string): void {
    for (const request of [...this.asked.values()]) {
      if (name === undefined || request.agent === name) request.settle(undefined)
    }
  }

  /** Changes the model, effort or mode of an agent: its CLI takes them for its next turn. */
  async configure(name: string, change: AgentChange): Promise<void> {
    this.agent(name)
    const road = this.roads.get(name)
    // A CLI that is not open yet opens with them.
    if (road !== undefined) await (await road).configure(change)
    if (this.closed) return
    this.views[name].setting = { ...change }
    this.changed()
  }

  /**
   * Ends the session: the CLI of every agent stops, and nothing is published
   * any more. A turn that runs ends here, and says so.
   */
  close(): void {
    if (this.closed) return
    this.withdraw()
    let ended = false
    for (const view of Object.values(this.views)) {
      if (view.status !== 'working') continue
      view.status = 'waiting'
      view.activity.push(
        { kind: 'error', text: 'The session closed during this turn.' },
        { kind: 'turn_end' }
      )
      ended = true
    }
    if (ended) this.changed()
    this.closed = true
    for (const road of this.roads.values())
      road.then(
        (open) => open.close(),
        () => {}
      )
    this.roads.clear()
  }

  private agent(name: string): SessionAgent {
    if (this.closed) throw new Error('The session is closed.')
    const agent = this.session.agents.find((one) => one.name === name)
    if (agent === undefined) throw new Error(`No agent of the session is called ${name}.`)
    return agent
  }

  private add(name: string, activity: Activity): void {
    if (this.closed) return
    this.views[name].activity.push(activity)
    this.changed()
  }

  /** One turn: the message goes, the agent works, and the turn ends, well or not. */
  private async turn(agent: SessionAgent, text: string): Promise<void> {
    try {
      const road = await this.road(agent)
      await road.send(text)
    } catch (error) {
      // A turn the user stopped is no failure, whatever the CLI says of it.
      if (!this.stopped.has(agent.name))
        this.add(agent.name, { kind: 'error', text: reason(error) })
    } finally {
      if (this.stopped.delete(agent.name)) {
        this.add(agent.name, { kind: 'error', text: 'You stopped this turn.' })
      }
      if (!this.closed) this.views[agent.name].status = 'waiting'
      this.add(agent.name, { kind: 'turn_end' })
    }
  }

  private road(agent: SessionAgent): Promise<AgentRoad> {
    let road = this.roads.get(agent.name)
    if (road === undefined) {
      const view = this.views[agent.name]
      road = this.open(
        { ...agent, ...view.setting },
        this.session.project.path,
        {
          activity: (activity) => this.add(agent.name, activity),
          session: (id) => {
            if (this.closed || view.sessionId === id) return
            view.sessionId = id
            this.changed()
          },
          ask: (asked, signal) => this.ask(agent.name, asked, signal)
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
