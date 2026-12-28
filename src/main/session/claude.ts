import {
  query as sdkQuery,
  type CanUseTool,
  type EffortLevel,
  type HookCallback,
  type Options,
  type PermissionMode,
  type Query,
  type SDKUserMessage
} from '@anthropic-ai/claude-agent-sdk'
import { spawn } from 'child_process'
import type { Activity, AgentChange, AgentSetting, PermissionAsk } from '../../shared/api'
import type { Located } from '../agents/agents'
import { asObject, asText as textOf } from '../agents/catalog/collect'
import { insideFence } from '../fence/machine'
import type { Fence } from '../fence/rules'
import type { AgentRoad, AgentToolsServer, Listener } from './agent'
import { claudeContext, claudeCostSoFar, claudeUsage } from './usage'

/** The first line of a text: a command can be long. */
const firstLine = (text: string): string => text.split('\n', 1)[0].trim()

/** A tool call in one line: its name, and what it works on. */
export function claudeTool(name: string, input: unknown): { tool: string; detail: string } {
  const given = asObject(input)
  const found =
    textOf(given.command) ??
    textOf(given.file_path) ??
    textOf(given.notebook_path) ??
    ['pattern', 'path', 'url', 'query', 'description', 'prompt']
      .map((key) => textOf(given[key]))
      .find((value) => value !== undefined)
  return { tool: name, detail: found === undefined ? '' : firstLine(found) }
}

/** What a tool call asks permission for: the tool, its whole command and its file. */
export function claudeAsk(name: string, input: unknown): PermissionAsk {
  const given = asObject(input)
  const command = textOf(given.command)
  const path = textOf(given.file_path) ?? textOf(given.notebook_path)
  return {
    ...claudeTool(name, input),
    ...(command === undefined ? {} : { command }),
    ...(path === undefined ? {} : { paths: [path] })
  }
}

/** What one message of Claude Code says of the agent's work. */
export function claudeActivity(message: unknown): Activity[] {
  const { type, message: inner } = asObject(message)
  if (type !== 'assistant' && type !== 'user') return []
  const content = asObject(inner).content
  const activity: Activity[] = []
  for (const block of Array.isArray(content) ? content.map(asObject) : []) {
    const words = textOf(block.text)
    if (block.type === 'text' && type === 'assistant' && words !== undefined) {
      activity.push({ kind: 'text', text: words })
    } else if (block.type === 'tool_use') {
      const id = textOf(block.id)
      activity.push({
        kind: 'tool',
        ...claudeTool(textOf(block.name) ?? 'tool', block.input),
        ...(id === undefined ? {} : { toolId: id })
      })
    } else if (block.type === 'tool_result' && textOf(block.tool_use_id) !== undefined) {
      activity.push({
        kind: 'tool_done',
        toolId: textOf(block.tool_use_id)!,
        failed: block.is_error === true
      })
    }
  }
  return activity
}

/** The messages for Claude Code, given one by one as the user would type them. */
function messageQueue(): {
  messages: AsyncIterable<SDKUserMessage>
  put: (text: string) => void
  end: () => void
} {
  const queued: SDKUserMessage[] = []
  const waiting: ((next: IteratorResult<SDKUserMessage>) => void)[] = []
  let ended = false
  return {
    messages: {
      [Symbol.asyncIterator]: () => ({
        next: () => {
          const message = queued.shift()
          if (message !== undefined) return Promise.resolve({ done: false, value: message })
          if (ended) return Promise.resolve({ done: true, value: undefined })
          return new Promise((resolve) => waiting.push(resolve))
        }
      })
    },
    put: (text) => {
      const message: SDKUserMessage = {
        type: 'user',
        message: { role: 'user', content: text },
        parent_tool_use_id: null
      }
      const reader = waiting.shift()
      if (reader === undefined) queued.push(message)
      else reader({ done: false, value: message })
    },
    end: () => {
      ended = true
      for (const reader of waiting.splice(0)) reader({ done: true, value: undefined })
    }
  }
}

/** What opening Claude Code needs besides the agent; the tests give their own. */
export interface ClaudeWays {
  query?: (call: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query
  /** Whether Claude Code keeps the conversation, as it does in a terminal. */
  keep?: boolean
  /** Hears what the agent does, and the id of its conversation. */
  listen?: Partial<Listener>
  /** The conversation to go on with, as Claude Code named it. */
  resume?: string
  /** What the agent can reach on this machine; without it, what the user can. */
  fence?: Fence
  /** The app's tools for the agent. */
  tools?: AgentToolsServer
  /** The folders of the files the user gave the agent: it reads them without asking. */
  given?: string[]
}

/**
 * What runs Claude Code inside the fence: the app starts it, so that the
 * system holds it and all it starts. Its own sandbox stays off: on macOS a
 * sandbox cannot start inside another.
 */
export function fencedClaude(
  fence: Fence
): Pick<Options, 'sandbox' | 'settingsDelivery' | 'spawnClaudeCodeProcess'> {
  return {
    sandbox: { enabled: false },
    // That one setting holds nothing secret: on the command line, any Claude Code takes it.
    settingsDelivery: 'argv',
    spawnClaudeCodeProcess: ({ command, args, cwd, env, signal }) => {
      const program = insideFence(fence, command, args)
      return spawn(program.file, program.args, {
        cwd,
        env,
        signal,
        stdio: ['pipe', 'pipe', 'ignore']
      })
    }
  }
}

/**
 * The app's tools, beside the user's own: always in sight of the model, never
 * behind Claude Code's search of tools, and used without asking the user.
 */
export function claudeTools(tools: AgentToolsServer): Pick<Options, 'mcpServers' | 'allowedTools'> {
  return {
    mcpServers: { [tools.name]: { type: 'http', url: tools.url, alwaysLoad: true } },
    allowedTools: tools.tools.map((tool) => `mcp__${tools.name}__${tool}`)
  }
}

/** The mode in which Claude Code asks before each change, as its `--permission-mode` names it. */
const MANUAL = 'manual'

/**
 * The mode Claude Code says it is in, from a message that tells it: the one
 * that opens a turn, and the one it sends when its mode changes. Its
 * messages call "default" the mode its `--permission-mode` calls "manual":
 * the name of the flag is given, as the user chooses among those.
 */
export function claudeMode(message: unknown): string | undefined {
  const given = asObject(message)
  if (given.type !== 'system') return undefined
  const mode = textOf(given.permissionMode)
  return mode === 'default' ? MANUAL : mode
}

/**
 * Opens Claude Code for one agent, in `cwd`: the user's own claude, with
 * Claude Code's own system prompt and the user's settings, as in a terminal,
 * and the model, effort and mode chosen for the agent.
 */
export function openClaude(
  located: Located,
  setting: AgentSetting,
  cwd: string,
  { query = sdkQuery, keep = true, listen = {}, resume, fence, tools, given = [] }: ClaudeWays = {}
): AgentRoad {
  const input = messageQueue()
  /** The id of the conversation, as Claude Code last told it. */
  let sessionId: string | undefined
  /** What Claude Code said all the turns of this process cost, at the end of the last one. */
  let costSoFar = 0
  /** What was chosen for the agent, as Claude Code has it now. */
  let now: AgentChange = { model: setting.model, effort: setting.effort, mode: setting.mode }
  /** What Claude Code asks, put to the user: once, either way, and the next time it asks again. */
  const canUseTool: CanUseTool = async (name, input, { signal }) => {
    const asked = claudeAsk(name, input)
    const allowed = await listen.ask?.(asked, signal)
    if (allowed === true) return { behavior: 'allow', updatedInput: input }
    if (allowed === false) {
      listen.activity?.({ kind: 'refused', tool: asked.tool, detail: asked.detail })
      return { behavior: 'deny', message: 'The user refused this.' }
    }
    return { behavior: 'deny', message: 'Nobody can answer: the turn stopped.', interrupt: true }
  }
  /**
   * Tells the effort a turn ran with, when it is not the one chosen: Claude
   * Code chooses one itself when none is chosen, and runs a lower one when
   * the model does not take the one chosen.
   */
  const tellEffort: HookCallback = async (ended) => {
    const effort = textOf(asObject(asObject(ended).effort).level)
    if (effort !== undefined && effort !== now.effort) {
      now = { ...now, effort }
      listen.setting?.({ effort })
    }
    return {}
  }
  const session = query({
    prompt: input.messages,
    options: {
      cwd,
      env: located.env,
      pathToClaudeCodeExecutable: located.file,
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      ...(setting.model ? { model: setting.model } : {}),
      ...(setting.effort ? { effort: setting.effort as EffortLevel } : {}),
      ...(setting.mode ? { permissionMode: setting.mode as PermissionMode } : {}),
      // Claude Code takes this mode only when told it is meant.
      ...(setting.mode === 'bypassPermissions' ? { allowDangerouslySkipPermissions: true } : {}),
      // At the end of each turn Claude Code tells the effort the turn ran with.
      hooks: { Stop: [{ hooks: [tellEffort] }] },
      // Claude Code's questions come to the app only when there is someone to ask.
      ...(listen.ask === undefined ? {} : { canUseTool }),
      ...(keep ? {} : { persistSession: false }),
      ...(resume === undefined ? {} : { resume }),
      ...(fence === undefined ? {} : fencedClaude(fence)),
      ...(tools === undefined ? {} : claudeTools(tools)),
      // Outside the project, Claude Code asks before it reads: not these.
      ...(given.length === 0 ? {} : { additionalDirectories: given })
    }
  })
  const answers = session[Symbol.asyncIterator]()

  return {
    async sendMessage(text) {
      input.put(text)
      // What the agent writes and the tools it calls on the way, until the end of the turn.
      for (;;) {
        const { done, value } = await answers.next()
        if (done) throw new Error('Claude Code ended before it answered.')
        // Every message names the conversation it is part of.
        const id = textOf(asObject(value).session_id)
        if (id !== undefined && id !== sessionId) {
          sessionId = id
          listen.session?.(id)
        }
        if (value.type !== 'result') {
          const mode = claudeMode(value)
          if (mode !== undefined && mode !== now.mode && !(mode === MANUAL && now.mode === '')) {
            now = { ...now, mode }
            listen.setting?.({ mode })
          }
          const held = claudeContext(value)
          if (held !== undefined) listen.context?.(held)
          for (const activity of claudeActivity(value)) listen.activity?.(activity)
          continue
        }
        const usage = claudeUsage(value, costSoFar)
        costSoFar = claudeCostSoFar(value) || costSoFar
        if (usage !== undefined) listen.usage?.(usage)
        if (value.subtype === 'success' && !value.is_error) return value.result
        throw new Error(
          value.subtype === 'success'
            ? value.result || 'Claude Code could not answer.'
            : value.errors.join(' ') || `Claude Code could not answer: ${value.subtype}.`
        )
      }
    },
    stopTurn: () => session.interrupt().then(() => undefined),
    async changeSetting(change) {
      // An empty field goes back to what Claude Code would choose itself.
      if (change.model !== now.model) await session.setModel(change.model || undefined)
      if (change.mode !== now.mode) {
        await session.setPermissionMode((change.mode || 'default') as PermissionMode)
      }
      if (change.effort !== now.effort) {
        await session.applyFlagSettings({ effortLevel: (change.effort || null) as EffortLevel })
      }
      now = { ...change }
    },
    closeCli() {
      input.end()
      session.close()
    }
  }
}
