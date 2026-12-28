import { posix } from 'path'
import type { AgentChange, PermissionAsk, TurnUsage } from '../../shared/api'
import { asList, asObject, asText } from '../agents/catalog/collect'
import type { Rpc } from '../agents/json-lines'
import { isInside, type Fence } from '../fence/rules'
import type { AgentRoad, AgentToolsServer, Listener } from './agent'
import { acpContext } from './usage'

// Antigravity and Grok are reached through the Agent Client Protocol:
// JSON-RPC over the standard input and output of the CLI. Each message is a
// `session/prompt`, answered when the turn ends; what the agent does on the
// way comes as `session/update`. What differs is how each takes a setting.

/** A tool call in one line: what the tool is, and what it works on. */
export function acpTool(call: unknown): { tool: string; detail: string } {
  const given = asObject(call)
  const input = asObject(given.rawInput)
  const path = asList(given.locations)
    .map((location) => asText(asObject(location).path))
    .find((value) => value !== undefined)
  const command = asText(input.CommandLine) ?? asText(input.command)
  return {
    tool: asText(given.name) ?? asText(given.kind) ?? 'tool',
    detail: asText(given.title) ?? path ?? (command === undefined ? '' : command.split('\n', 1)[0])
  }
}

/** What a tool call asks permission for: the tool, its whole command and its files. */
export function acpAsk(call: unknown): PermissionAsk {
  const given = asObject(call)
  const input = asObject(given.rawInput)
  const command = asText(input.CommandLine) ?? asText(input.command)
  const paths = asList(given.locations).flatMap((location) => asText(asObject(location).path) ?? [])
  return {
    ...acpTool(call),
    ...(command === undefined ? {} : { command }),
    ...(paths.length > 0 ? { paths } : {})
  }
}

/**
 * Whether a tool call is one of the app's own tools, on the server named
 * `server`: Antigravity names the server and the tool, Grok joins them.
 */
export function callsAppTool(call: unknown, server: string, tools: string[]): boolean {
  const input = asObject(asObject(call).rawInput)
  return tools.some(
    (tool) =>
      (input.ServerName === server && input.ToolName === tool) ||
      (input.variant === 'MCPTool' && input.tool_name === `${server}__${tool}`)
  )
}

/**
 * Whether a tool call only reads, and only in `folders`: the files the user
 * gave the agent, which it reads without asking.
 */
export function readsGiven(call: unknown, folders: string[]): boolean {
  const given = asObject(call)
  const paths = asList(given.locations).map((location) => asText(asObject(location).path))
  return (
    given.kind === 'read' &&
    paths.length > 0 &&
    paths.every(
      (path) =>
        path !== undefined &&
        posix.isAbsolute(path) &&
        folders.some((folder) => isInside(folder, posix.resolve(path)))
    )
  )
}

/** A conversation as the CLI opened it. */
export interface AcpSession {
  rpc: Rpc
  id: string
  /** What `session/new` or `session/resume` answered. */
  opened: Record<string, unknown>
}

/** What one CLI does its own way. */
export interface AcpCli {
  /** Its product name, in what the app says. */
  title: string
  /**
   * Tells the CLI the setting of the agent: once when the conversation
   * opens, with no `before`, then at each change.
   */
  applySetting: (session: AcpSession, change: AgentChange, before?: AgentChange) => Promise<void>
  /**
   * Whether the app says Allow to what the CLI asks now, without asking the
   * user: for a mode the app runs on behalf of the CLI.
   */
  allows?: () => boolean
  /** The tokens of a turn, from the answer that ends it, when the CLI counts them. */
  readUsage?: (answer: unknown) => TurnUsage | undefined
}

/** What opening an agent of the protocol needs besides its CLI. */
export interface AcpWays {
  /** The conversation to go on with, as the CLI named it. */
  resume?: string
  listen?: Partial<Listener>
  /** What the agent can reach on this machine; without it, what the user can. */
  fence?: Fence
  /** The app's tools for the agent. */
  tools?: AgentToolsServer
  /** The folders of the files the user gave the agent: it reads them without asking. */
  given?: string[]
}

/** Opens a conversation over `rpc`, in `cwd`, with the setting of the agent. */
export async function openAcp(
  rpc: Rpc,
  cwd: string,
  cli: AcpCli,
  setting: AgentChange,
  { resume, listen = {}, tools, given: folders = [] }: AcpWays = {}
): Promise<AgentRoad> {
  /** What the agent writes comes in pieces: they make one text until it does something else. */
  let words = ''
  /** The last text of the agent in the turn. */
  let said = ''
  const flush = (): void => {
    if (words.trim() === '') return
    said = words.trim()
    listen.activity?.({ kind: 'text', text: said })
    words = ''
  }

  rpc.onRequest(async (method, params) => {
    if (method !== 'session/request_permission') throw new Error('Not supported')
    const given = asObject(params)
    flush()
    const asked = acpAsk(given.toolCall)
    // The app's own tools only tell, and the files the user gave are there to
    // be read: they need nobody's leave.
    const allowed =
      cli.allows?.() === true ||
      (tools !== undefined && callsAppTool(given.toolCall, tools.name, tools.tools)) ||
      readsGiven(given.toolCall, folders)
        ? true
        : listen.ask === undefined
          ? false
          : await listen.ask(asked)
    if (allowed === false)
      listen.activity?.({ kind: 'refused', tool: asked.tool, detail: asked.detail })
    // Once, either way: the next time, the CLI asks again.
    const option = asList(given.options)
      .map(asObject)
      .find((one) => one.kind === (allowed ? 'allow_once' : 'reject_once'))
    const optionId = asText(option?.optionId)
    return {
      outcome:
        allowed === undefined || optionId === undefined
          ? { outcome: 'cancelled' }
          : { outcome: 'selected', optionId }
    }
  })
  rpc.onNotification((method, params) => {
    if (method !== 'session/update') return
    const update = asObject(asObject(params).update)
    const held = acpContext(params)
    if (held !== undefined) listen.context?.(held)
    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        // A piece may be only a space or a line break: it is kept, or the words around it join.
        const piece = asObject(update.content).text
        if (typeof piece === 'string') words += piece
        break
      }
      case 'tool_call': {
        flush()
        const id = asText(update.toolCallId)
        listen.activity?.({ kind: 'tool', ...acpTool(update), ...(id ? { toolId: id } : {}) })
        break
      }
      case 'tool_call_update': {
        const id = asText(update.toolCallId)
        if (id === undefined || (update.status !== 'completed' && update.status !== 'failed')) break
        listen.activity?.({ kind: 'tool_done', toolId: id, failed: update.status === 'failed' })
        break
      }
    }
  })

  try {
    await rpc.sendRequest('initialize', { protocolVersion: 1, clientCapabilities: {} }, 60_000)
    // The app's tools, over HTTP, which the CLI says it can reach.
    const mcpServers =
      tools === undefined ? [] : [{ type: 'http', name: tools.name, url: tools.url, headers: [] }]
    const where = { cwd, mcpServers }
    let opened: unknown
    let id: string | undefined
    if (resume !== undefined) {
      try {
        opened = await rpc.sendRequest('session/resume', { ...where, sessionId: resume }, 60_000)
        id = resume
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        listen.activity?.({
          kind: 'error',
          text: `${cli.title} could not go on with conversation ${resume} (${reason}): a new one starts.`
        })
      }
    }
    if (id === undefined) {
      opened = await rpc.sendRequest('session/new', where, 60_000)
      id = asText(asObject(opened).sessionId)
    }
    if (id === undefined) throw new Error(`${cli.title} started no conversation.`)
    const session: AcpSession = { rpc, id, opened: asObject(opened) }
    listen.session?.(id)

    let now: AgentChange = { model: setting.model, effort: setting.effort, mode: setting.mode }
    await cli.applySetting(session, now)

    return {
      async sendMessage(message) {
        words = ''
        said = ''
        const answer = asObject(
          await rpc.sendRequest(
            'session/prompt',
            { sessionId: id, prompt: [{ type: 'text', text: message }] },
            // A turn takes as long as the work does.
            0
          )
        )
        flush()
        const usage = cli.readUsage?.(answer)
        if (usage !== undefined) listen.usage?.(usage)
        if (answer.stopReason === 'refusal') throw new Error(`${cli.title} refused to answer.`)
        return said
      },
      async stopTurn() {
        rpc.sendNotification('session/cancel', { sessionId: id })
      },
      async changeSetting(change) {
        await cli.applySetting(session, change, now)
        now = { ...change }
      },
      closeCli: () => rpc.closeConnection()
    }
  } catch (error) {
    rpc.closeConnection()
    throw error
  }
}
