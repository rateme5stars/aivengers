import { posix } from 'path'
import type { AgentChange, PermissionAsk } from '../../shared/api'
import { list, object, text } from '../agents/catalog/collect'
import type { Rpc } from '../agents/json-lines'
import { RULES_TOOL } from '../fence/explain'
import { within, type Fence } from '../fence/rules'
import type { AgentRoad, AgentToolsServer, Listener } from './agent'

// Antigravity and Grok are reached through the Agent Client Protocol:
// JSON-RPC over the standard input and output of the CLI. Each message is a
// `session/prompt`, answered when the turn ends; what the agent does on the
// way comes as `session/update`. What differs is how each takes a setting.

/** A tool call in one line: what the tool is, and what it works on. */
export function acpTool(call: unknown): { tool: string; detail: string } {
  const given = object(call)
  const input = object(given.rawInput)
  const path = list(given.locations)
    .map((location) => text(object(location).path))
    .find((value) => value !== undefined)
  const command = text(input.CommandLine) ?? text(input.command)
  return {
    tool: text(given.name) ?? text(given.kind) ?? 'tool',
    detail: text(given.title) ?? path ?? (command === undefined ? '' : command.split('\n', 1)[0])
  }
}

/** What a tool call asks permission for: the tool, its whole command and its files. */
export function acpAsk(call: unknown): PermissionAsk {
  const given = object(call)
  const input = object(given.rawInput)
  const command = text(input.CommandLine) ?? text(input.command)
  const paths = list(given.locations).flatMap((location) => text(object(location).path) ?? [])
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
export function callsAppTool(call: unknown, server: string): boolean {
  const input = object(object(call).rawInput)
  const tool = RULES_TOOL.name
  return (
    (input.ServerName === server && input.ToolName === tool) ||
    (input.variant === 'MCPTool' && input.tool_name === `${server}__${tool}`)
  )
}

/**
 * Whether a tool call only reads, and only in `folders`: the files the user
 * gave the agent, which it reads without asking.
 */
export function readsGiven(call: unknown, folders: string[]): boolean {
  const given = object(call)
  const paths = list(given.locations).map((location) => text(object(location).path))
  return (
    given.kind === 'read' &&
    paths.length > 0 &&
    paths.every(
      (path) =>
        path !== undefined &&
        posix.isAbsolute(path) &&
        folders.some((folder) => within(folder, posix.resolve(path)))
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
  apply: (session: AcpSession, change: AgentChange, before?: AgentChange) => Promise<void>
  /**
   * Whether the app says Allow to what the CLI asks now, without asking the
   * user: for a mode the app runs on behalf of the CLI.
   */
  allows?: () => boolean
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
    const given = object(params)
    flush()
    const asked = acpAsk(given.toolCall)
    // The app's own tools only tell, and the files the user gave are there to
    // be read: they need nobody's leave.
    const allowed =
      cli.allows?.() === true ||
      (tools !== undefined && callsAppTool(given.toolCall, tools.name)) ||
      readsGiven(given.toolCall, folders)
        ? true
        : listen.ask === undefined
          ? false
          : await listen.ask(asked)
    if (allowed === false)
      listen.activity?.({ kind: 'refused', tool: asked.tool, detail: asked.detail })
    // Once, either way: the next time, the CLI asks again.
    const option = list(given.options)
      .map(object)
      .find((one) => one.kind === (allowed ? 'allow_once' : 'reject_once'))
    const optionId = text(option?.optionId)
    return {
      outcome:
        allowed === undefined || optionId === undefined
          ? { outcome: 'cancelled' }
          : { outcome: 'selected', optionId }
    }
  })
  rpc.onNotification((method, params) => {
    if (method !== 'session/update') return
    const update = object(object(params).update)
    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        // A piece may be only a space or a line break: it is kept, or the words around it join.
        const piece = object(update.content).text
        if (typeof piece === 'string') words += piece
        break
      }
      case 'tool_call': {
        flush()
        const id = text(update.toolCallId)
        listen.activity?.({ kind: 'tool', ...acpTool(update), ...(id ? { toolId: id } : {}) })
        break
      }
      case 'tool_call_update': {
        const id = text(update.toolCallId)
        if (id === undefined || (update.status !== 'completed' && update.status !== 'failed')) break
        listen.activity?.({ kind: 'tool_done', toolId: id, failed: update.status === 'failed' })
        break
      }
    }
  })

  try {
    await rpc.request('initialize', { protocolVersion: 1, clientCapabilities: {} }, 60_000)
    // The app's tools, over HTTP, which the CLI says it can reach.
    const mcpServers =
      tools === undefined ? [] : [{ type: 'http', name: tools.name, url: tools.url, headers: [] }]
    const where = { cwd, mcpServers }
    let opened: unknown
    let id: string | undefined
    if (resume !== undefined) {
      try {
        opened = await rpc.request('session/resume', { ...where, sessionId: resume }, 60_000)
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
      opened = await rpc.request('session/new', where, 60_000)
      id = text(object(opened).sessionId)
    }
    if (id === undefined) throw new Error(`${cli.title} started no conversation.`)
    const session: AcpSession = { rpc, id, opened: object(opened) }
    listen.session?.(id)

    let now: AgentChange = { model: setting.model, effort: setting.effort, mode: setting.mode }
    await cli.apply(session, now)

    return {
      async send(message) {
        words = ''
        said = ''
        const answer = object(
          await rpc.request(
            'session/prompt',
            { sessionId: id, prompt: [{ type: 'text', text: message }] },
            // A turn takes as long as the work does.
            0
          )
        )
        flush()
        if (answer.stopReason === 'refusal') throw new Error(`${cli.title} refused to answer.`)
        return said
      },
      async stop() {
        rpc.notify('session/cancel', { sessionId: id })
      },
      async configure(change) {
        await cli.apply(session, change, now)
        now = { ...change }
      },
      close: () => rpc.close()
    }
  } catch (error) {
    rpc.close()
    throw error
  }
}
