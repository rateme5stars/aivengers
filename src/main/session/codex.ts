import type { AgentChange, AgentSetting, PermissionAsk } from '../../shared/api'
import type { Located } from '../agents/agents'
import { asList, asObject, asText } from '../agents/catalog/collect'
import { JsonLines, type Rpc } from '../agents/json-lines'
import type { Fence } from '../fence/rules'
import { NeedsNewStart, type AgentRoad, type AgentToolsServer, type Listener } from './agent'
import { codexContext, codexUsage } from './usage'

// Codex is reached through its app server, `codex app-server`: JSON-RPC over
// its standard input and output. A conversation is a thread; each message
// starts a turn, which ends with `turn/completed`.

/** The first line of a text: a command can be long. */
const firstLine = (value: string): string => value.split('\n', 1)[0].trim()

/** The permission profile through which Codex's own sandbox holds its commands to the fence. */
export const FENCE_PROFILE = 'aivengers-fence'

/** The profile without Codex's own sandbox: the app's fence then holds Codex itself. */
export const FULL_ACCESS = ':danger-full-access'

/**
 * The fence in the rules of Codex's own sandbox, which holds every command
 * Codex runs: a narrower path wins over a broader one, and on one path deny
 * wins over write, and write over read.
 * https://learn.chatgpt.com/docs/permissions
 */
export function codexFilesystem(fence: Fence): Record<string, string> {
  const rules: Record<string, string> = {}
  for (const root of fence.roots) rules[root] = 'deny'
  // Only what commands read: Codex keeps its own files, its login among them, to itself.
  for (const one of fence.open) if (!one.write) rules[one.path] = 'read'
  // Read at least; the profile it extends writes there or not.
  rules[fence.project] = 'read'
  for (const one of [...fence.closed, ...fence.sockets]) rules[one.path] = 'deny'
  return rules
}

/**
 * The settings of a thread for a mode, inside the fence or not. Inside it,
 * the mode is extended with the fence; an empty mode is Codex's own default,
 * the workspace. Its commands never reach the network, whatever the mode
 * says: Codex reads the internet with its own tools, on its makers' servers.
 * Full access cannot be extended: the app's fence holds Codex instead.
 */
export function codexConfig(mode: string, fence?: Fence): Record<string, unknown> | undefined {
  if (fence === undefined || mode === FULL_ACCESS) {
    return mode ? { default_permissions: mode } : undefined
  }
  return {
    default_permissions: FENCE_PROFILE,
    permissions: {
      [FENCE_PROFILE]: {
        extends: mode || ':workspace',
        filesystem: codexFilesystem(fence),
        network: { enabled: false }
      }
    }
  }
}

/** A tool call of Codex in one line, from the item that starts it; undefined for what is no tool. */
export function codexTool(item: unknown): { tool: string; detail: string } | undefined {
  const given = asObject(item)
  switch (given.type) {
    case 'commandExecution':
      return { tool: 'shell', detail: firstLine(asText(given.command) ?? '') }
    case 'fileChange':
      return {
        tool: 'edit',
        detail: asList(given.changes)
          .map((change) => asText(asObject(change).path))
          .filter((path) => path !== undefined)
          .join(', ')
      }
    case 'mcpToolCall':
      return {
        tool: `${asText(given.server) ?? 'mcp'}.${asText(given.tool) ?? 'tool'}`,
        detail: ''
      }
    case 'webSearch':
      return { tool: 'web search', detail: asText(given.query) ?? '' }
    default:
      return undefined
  }
}

/** What Codex asks the user's permission for: a command it would run, or files it would change. */
function permissionAskOf(method: string, params: unknown): PermissionAsk | undefined {
  const given = asObject(params)
  const command = asText(given.command)
  if (method === 'item/commandExecution/requestApproval') {
    return {
      tool: 'shell',
      detail: firstLine(command ?? asText(given.reason) ?? ''),
      ...(command === undefined ? {} : { command })
    }
  }
  if (method === 'item/fileChange/requestApproval') {
    const root = asText(given.grantRoot)
    return {
      tool: 'edit',
      detail: asText(given.reason) ?? 'a change to files',
      ...(root === undefined ? {} : { paths: [root] })
    }
  }
  return undefined
}

/** What opening Codex needs besides the agent; the tests give their own. */
export interface CodexWays {
  connect?: (located: Located, cwd: string, fence?: Fence) => Rpc
  /** The thread to go on with, as Codex named it. */
  resume?: string
  listen?: Partial<Listener>
  /** Who talks to Codex: it wants to know. */
  client?: { name: string; version: string }
  /** What the agent can reach on this machine; without it, what the user can. */
  fence?: Fence
  /** The app's tools for the agent. */
  tools?: AgentToolsServer
}

/**
 * How long Codex waits for a tool of the app, in place of its minute: a call
 * that asks another agent lasts as long as the turn of that agent.
 */
export const TOOL_TIMEOUT_SECONDS = 3600

/**
 * The app's tools, beside the user's own servers, over HTTP. They are
 * approved beforehand: Codex would ask before each call, and inside its
 * sandbox, where it is never asked, it would refuse the call instead.
 */
export function codexTools(tools: AgentToolsServer): Record<string, unknown> {
  return {
    mcp_servers: {
      [tools.name]: {
        url: tools.url,
        default_tools_approval_mode: 'approve',
        tool_timeout_sec: TOOL_TIMEOUT_SECONDS
      }
    }
  }
}

/** One turn that runs: what ends it. */
interface Turn {
  id?: string
  /** The last words of the agent in the turn so far. */
  said: string
  done: (said: string) => void
  fail: (error: Error) => void
}

/**
 * Opens Codex for one agent, in `cwd`: the user's own codex with the user's
 * settings, as in a terminal, and the model, effort and mode chosen for it.
 * The mode is a permission profile of Codex.
 */
export async function openCodex(
  located: Located,
  setting: AgentSetting,
  cwd: string,
  {
    connect = (where, folder, fence) =>
      JsonLines.start(where, ['app-server'], false, folder, fence),
    resume,
    listen = {},
    client = { name: 'aivengers', version: '1' },
    fence,
    tools
  }: CodexWays = {}
): Promise<AgentRoad> {
  // With full access Codex runs its commands as they are, so the app's fence holds Codex itself;
  // else Codex's own sandbox holds them, and on macOS it cannot start inside another.
  const rpc = connect(located, cwd, setting.mode === FULL_ACCESS ? fence : undefined)
  let now: AgentChange = { model: setting.model, effort: setting.effort, mode: setting.mode }
  let turn: Turn | undefined

  rpc.onRequest(async (method, params) => {
    const what = permissionAskOf(method, params)
    if (what === undefined) throw new Error('Not supported')
    const allowed = listen.ask === undefined ? false : await listen.ask(what)
    if (allowed === false)
      listen.activity?.({ kind: 'refused', tool: what.tool, detail: what.detail })
    // Once, either way: the next time, Codex asks again.
    return { decision: allowed === undefined ? 'cancel' : allowed ? 'accept' : 'decline' }
  })
  rpc.onNotification((method, params) => {
    const given = asObject(params)
    const item = asObject(given.item)
    switch (method) {
      case 'turn/started':
        if (turn !== undefined) turn.id = asText(asObject(given.turn).id) ?? turn.id
        break
      case 'item/started': {
        const tool = codexTool(item)
        const id = asText(item.id)
        if (tool !== undefined) {
          listen.activity?.({ kind: 'tool', ...tool, ...(id === undefined ? {} : { toolId: id }) })
        }
        break
      }
      case 'item/completed': {
        if (item.type === 'agentMessage') {
          const words = asText(item.text)
          if (words === undefined) break
          if (turn !== undefined) turn.said = words
          listen.activity?.({ kind: 'text', text: words })
        } else if (codexTool(item) !== undefined && asText(item.id) !== undefined) {
          listen.activity?.({
            kind: 'tool_done',
            toolId: asText(item.id)!,
            failed: item.status === 'failed' || item.status === 'declined'
          })
        }
        break
      }
      case 'thread/tokenUsage/updated': {
        // One for each request to the model: a turn is their sum.
        const usage = codexUsage(given)
        if (usage !== undefined && turn !== undefined) listen.usage?.(usage)
        const held = codexContext(given)
        if (held !== undefined && turn !== undefined) listen.context?.(held)
        break
      }
      case 'turn/completed': {
        const ending = turn
        turn = undefined
        const problem = asText(asObject(asObject(given.turn).error).message)
        if (problem !== undefined) ending?.fail(new Error(problem))
        else ending?.done(ending.said)
        break
      }
    }
  })
  rpc.onConnectionEnd((error) => {
    turn?.fail(new Error(`Codex stopped: ${error.message}`))
    turn = undefined
  })

  try {
    await rpc.sendRequest('initialize', { clientInfo: client })
    rpc.sendNotification('initialized')
    const config =
      tools === undefined
        ? codexConfig(setting.mode, fence)
        : { ...codexConfig(setting.mode, fence), ...codexTools(tools) }
    const ownSandbox = fence !== undefined && setting.mode !== FULL_ACCESS
    const where = {
      cwd,
      ...(setting.model ? { model: setting.model } : {}),
      // The mode is a permission profile: Codex's own sandbox holds the agent to it.
      ...(config === undefined ? {} : { config }),
      // Inside its sandbox Codex asks only to run a command outside it, which would take the
      // command out of the fence: it is never asked, and what the sandbox stops stays stopped.
      ...(ownSandbox ? { approvalPolicy: 'never' } : {})
    }
    /** Codex says which profile it took: settings of the user's may set it aside. */
    const fenced = (answer: unknown): void => {
      if (!ownSandbox) return
      const taken = asText(asObject(asObject(answer).activePermissionProfile).id)
      if (taken !== FENCE_PROFILE) {
        throw new Error(
          `Codex did not take the app's fence (it runs with ${taken ?? 'no permission profile'}): its settings may choose a sandbox_mode, which sets permission profiles aside.`
        )
      }
    }
    let thread: string | undefined
    if (resume !== undefined) {
      try {
        fenced(
          await rpc.sendRequest('thread/resume', { ...where, threadId: resume, excludeTurns: true })
        )
        thread = resume
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        listen.activity?.({
          kind: 'error',
          text: `Codex could not go on with conversation ${resume} (${reason}): a new one starts.`
        })
      }
    }
    if (thread === undefined) {
      const started = await rpc.sendRequest('thread/start', where)
      fenced(started)
      thread = asText(asObject(asObject(started).thread).id)
    }
    if (thread === undefined) throw new Error('Codex started no conversation.')
    const threadId = thread
    listen.session?.(threadId)

    return {
      sendMessage(message) {
        if (turn !== undefined) return Promise.reject(new Error('Codex is in a turn already.'))
        return new Promise<string>((done, fail) => {
          turn = { said: '', done, fail }
          rpc
            .sendRequest('turn/start', {
              threadId,
              input: [{ type: 'text', text: message, text_elements: [] }],
              ...(now.model ? { model: now.model } : {}),
              ...(now.effort ? { effort: now.effort } : {})
            })
            .then((answer) => {
              if (turn !== undefined) turn.id ??= asText(asObject(asObject(answer).turn).id)
            })
            .catch((error: Error) => {
              turn = undefined
              fail(error)
            })
        })
      },
      async stopTurn() {
        if (turn?.id === undefined) return
        await rpc.sendRequest('turn/interrupt', { threadId, turnId: turn.id })
      },
      async changeSetting(change) {
        // The permission profile is set when the conversation starts.
        if (change.mode !== now.mode) {
          throw new NeedsNewStart('Codex takes another mode only in a new session.')
        }
        // The model and the effort go with the next turn.
        now = { ...change }
      },
      closeCli: () => rpc.closeConnection()
    }
  } catch (error) {
    rpc.closeConnection()
    throw error
  }
}
