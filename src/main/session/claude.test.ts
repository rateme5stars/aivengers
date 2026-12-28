import type { Options, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { ChildProcess } from 'child_process'
import { describe, expect, it, vi } from 'vitest'
import type { AgentChange, AgentSetting } from '../../shared/api'
import type { Fence } from '../fence/rules'
import { claudeActivity, claudeMode, claudeTool, fencedClaude, openClaude } from './claude'

const LOCATED = { file: '/bin/claude', env: { PATH: '/bin' } }
const SETTING: AgentSetting = {
  brand: 'claude',
  name: 'Planner',
  model: 'opus',
  effort: 'high',
  mode: 'plan'
}

/**
 * A Claude Code that answers each message with what `answer` gives, and
 * what it was opened with.
 */
function fake(answer: (text: string) => Partial<SDKMessage>[]): {
  query: (call: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query
  options: () => Options
  close: ReturnType<typeof vi.fn>
  interrupt: ReturnType<typeof vi.fn>
  controls: Record<'setModel' | 'setPermissionMode' | 'applyFlagSettings', ReturnType<typeof vi.fn>>
  prompt: () => AsyncIterable<SDKUserMessage>
} {
  let options: Options | undefined
  let messages: AsyncIterable<SDKUserMessage> | undefined
  const close = vi.fn()
  const interrupt = vi.fn(async () => {})
  const controls = {
    setModel: vi.fn(async () => {}),
    setPermissionMode: vi.fn(async () => {}),
    applyFlagSettings: vi.fn(async () => {})
  }
  return {
    query: ({ prompt, options: given }) => {
      options = given
      messages = prompt
      const replies = (async function* () {
        for await (const message of prompt) yield* answer(message.message.content as string)
      })()
      return Object.assign(replies, { close, interrupt, ...controls }) as unknown as Query
    },
    options: () => options!,
    close,
    interrupt,
    controls,
    prompt: () => messages!
  }
}

const success = (result: string): Partial<SDKMessage> =>
  ({ type: 'result', subtype: 'success', is_error: false, result }) as Partial<SDKMessage>

describe('openClaude', () => {
  it("opens the user's claude in the folder, with what was chosen for the agent", () => {
    const claude = fake(() => [])
    openClaude(LOCATED, SETTING, '/work/my-site', { query: claude.query })

    expect(claude.options()).toEqual({
      cwd: '/work/my-site',
      env: LOCATED.env,
      pathToClaudeCodeExecutable: '/bin/claude',
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      model: 'opus',
      effort: 'high',
      hooks: { Stop: [{ hooks: [expect.any(Function)] }] },
      permissionMode: 'plan'
    })
  })

  it('starts Claude Code inside the fence, with its own sandbox off', async () => {
    const fence: Fence = {
      project: '/work/my-site',
      temp: [],
      closed: [],
      open: [],
      roots: ['/Users'],
      sockets: [],
      keychain: true
    }
    const claude = fake(() => [])
    openClaude(LOCATED, SETTING, '/work/my-site', { query: claude.query, fence })
    expect(claude.options().sandbox).toEqual({ enabled: false })
    expect(claude.options().spawnClaudeCodeProcess).toBeTypeOf('function')

    const child = fencedClaude(fence).spawnClaudeCodeProcess!({
      command: '/usr/bin/true',
      args: ['--print'],
      cwd: '/',
      env: {},
      signal: new AbortController().signal
    }) as unknown as ChildProcess
    await new Promise((done) => child.on('exit', done))
    if (process.platform === 'darwin') {
      expect(child.spawnfile).toBe('/usr/bin/sandbox-exec')
      expect(child.spawnargs.slice(-2)).toEqual(['/usr/bin/true', '--print'])
    }
    // Without a fence, the SDK starts it as it does.
    const free = fake(() => [])
    openClaude(LOCATED, SETTING, '/w', { query: free.query })
    expect(free.options().spawnClaudeCodeProcess).toBeUndefined()
    expect(free.options().mcpServers).toBeUndefined()
  })

  it("gives Claude Code the app's tools, always in sight and used without asking", () => {
    const claude = fake(() => [])
    const tools = { name: 'aivengers', url: 'http://127.0.0.1:4000/mcp/abc', tools: ['rules'] }
    openClaude(LOCATED, SETTING, '/w', { query: claude.query, tools })
    expect(claude.options().mcpServers).toEqual({
      aivengers: { type: 'http', url: tools.url, alwaysLoad: true }
    })
    expect(claude.options().allowedTools).toEqual(['mcp__aivengers__rules'])
  })

  it('lets Claude Code read the files the user gave the agent without asking', () => {
    const claude = fake(() => [])
    openClaude(LOCATED, SETTING, '/w', { query: claude.query, given: ['/d/s/uploads/shared'] })
    expect(claude.options().additionalDirectories).toEqual(['/d/s/uploads/shared'])

    const plain = fake(() => [])
    openClaude(LOCATED, SETTING, '/w', { query: plain.query })
    expect(plain.options().additionalDirectories).toBeUndefined()
  })

  it('leaves out what was not chosen, and keeps no conversation when told', () => {
    const claude = fake(() => [])
    openClaude(LOCATED, { ...SETTING, model: '', effort: '', mode: '' }, '/w', {
      query: claude.query,
      keep: false
    })

    expect(claude.options()).toEqual({
      cwd: '/w',
      env: LOCATED.env,
      pathToClaudeCodeExecutable: '/bin/claude',
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      hooks: { Stop: [{ hooks: [expect.any(Function)] }] },
      persistSession: false
    })
  })

  it('says it is meant when the mode skips every permission', () => {
    const claude = fake(() => [])
    openClaude(LOCATED, { ...SETTING, mode: 'bypassPermissions' }, '/w', { query: claude.query })

    expect(claude.options()).toMatchObject({
      permissionMode: 'bypassPermissions',
      allowDangerouslySkipPermissions: true
    })
  })

  it('asks the user what Claude Code asks permission for, and answers once, either way', async () => {
    const claude = fake(() => [])
    const ask = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(undefined)
    const listen = { activity: vi.fn(), ask }
    openClaude(LOCATED, SETTING, '/w', { query: claude.query, listen })
    const canUseTool = claude.options().canUseTool!
    const signal = new AbortController().signal
    const asked = { signal, toolUseID: 'k1', requestId: 'r1' }
    const input = { command: 'npm test\nnpm run lint' }

    expect(await canUseTool('Bash', input, asked)).toEqual({
      behavior: 'allow',
      updatedInput: input
    })
    // The CLI may take its question back: the session hears it.
    expect(ask).toHaveBeenLastCalledWith(
      { tool: 'Bash', detail: 'npm test', command: 'npm test\nnpm run lint' },
      signal
    )
    expect(listen.activity).not.toHaveBeenCalled()

    const file = { file_path: '/w/plan.md', content: '# Plan' }
    expect(await canUseTool('Write', file, asked)).toEqual({
      behavior: 'deny',
      message: 'The user refused this.'
    })
    expect(ask).toHaveBeenLastCalledWith(
      { tool: 'Write', detail: '/w/plan.md', paths: ['/w/plan.md'] },
      signal
    )
    expect(listen.activity).toHaveBeenCalledWith({
      kind: 'refused',
      tool: 'Write',
      detail: '/w/plan.md'
    })

    // Nobody answers any more: the turn stopped.
    expect(await canUseTool('Bash', { command: 'ls' }, asked)).toMatchObject({
      behavior: 'deny',
      interrupt: true
    })
  })

  it('sends a message and gives the answer of the turn, past what comes on the way', async () => {
    const claude = fake((text) => [
      { type: 'system' } as Partial<SDKMessage>,
      { type: 'assistant' } as Partial<SDKMessage>,
      success(`${text}: pong`)
    ])
    const agent = openClaude(LOCATED, SETTING, '/w', { query: claude.query })

    expect(await agent.sendMessage('ping')).toBe('ping: pong')
    // The conversation goes on: the next message is the next turn.
    expect(await agent.sendMessage('again')).toBe('again: pong')
  })

  it('tells what the agent writes and the tools it calls on the way', async () => {
    const claude = fake(() => [
      {
        type: 'assistant',
        session_id: 'abc-123',
        message: {
          content: [
            { type: 'text', text: 'Let me look.' },
            { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/w/a.ts' } }
          ]
        }
      } as unknown as Partial<SDKMessage>,
      {
        type: 'user',
        session_id: 'abc-123',
        message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true }] }
      } as unknown as Partial<SDKMessage>,
      success('Done.')
    ])
    const listen = { activity: vi.fn(), session: vi.fn() }
    const agent = openClaude(LOCATED, SETTING, '/w', { query: claude.query, listen })

    await agent.sendMessage('ping')

    expect(listen.activity.mock.calls.map(([activity]) => activity)).toEqual([
      { kind: 'text', text: 'Let me look.' },
      { kind: 'tool', tool: 'Read', detail: '/w/a.ts', toolId: 't1' },
      { kind: 'tool_done', toolId: 't1', failed: true }
    ])
    // The id of the conversation, told once.
    expect(listen.session.mock.calls).toEqual([['abc-123']])
  })

  it('changes only what changed, and an empty field goes back to what Claude Code chooses', async () => {
    const claude = fake(() => [])
    const agent = openClaude(LOCATED, SETTING, '/w', { query: claude.query })

    await agent.changeSetting({ model: 'haiku', effort: 'high', mode: 'plan' })
    expect(claude.controls.setModel).toHaveBeenCalledWith('haiku')
    expect(claude.controls.setPermissionMode).not.toHaveBeenCalled()
    expect(claude.controls.applyFlagSettings).not.toHaveBeenCalled()

    await agent.changeSetting({ model: 'haiku', effort: '', mode: '' })
    expect(claude.controls.applyFlagSettings).toHaveBeenCalledWith({ effortLevel: null })
    expect(claude.controls.setPermissionMode).toHaveBeenCalledWith('default')
    expect(claude.controls.setModel).toHaveBeenCalledTimes(1)
  })

  it('tells the mode Claude Code went to itself, by the name the user chooses it with', async () => {
    const system = (subtype: string, permissionMode: string): Partial<SDKMessage> =>
      ({ type: 'system', subtype, permissionMode }) as unknown as Partial<SDKMessage>
    const claude = fake((text) =>
      text === 'Plan'
        ? [system('init', 'plan'), system('status', 'default'), success('Done.')]
        : [system('init', 'default'), success('Done.')]
    )
    const told: string[] = []
    const agent = openClaude(LOCATED, { ...SETTING, mode: 'plan' }, '/w', {
      query: claude.query,
      listen: { setting: (change) => told.push(change.mode!) }
    })

    // It says the mode it was given, then leaves it: only the change is told.
    await agent.sendMessage('Plan')
    expect(told).toEqual(['manual'])
    // The same mode again is no news.
    await agent.sendMessage('Go on')
    expect(told).toEqual(['manual'])

    // The app has it right: choosing plan again is a change, and is sent.
    await agent.changeSetting({ model: SETTING.model, effort: SETTING.effort, mode: 'plan' })
    expect(claude.controls.setPermissionMode).toHaveBeenCalledWith('plan')
  })

  it('tells the effort a turn ran with when it is not the one chosen', async () => {
    const claude = fake(() => [])
    const told: Partial<AgentChange>[] = []
    const agent = openClaude(LOCATED, { ...SETTING, effort: 'xhigh' }, '/w', {
      query: claude.query,
      listen: { setting: (change) => told.push(change) }
    })
    const stop = claude.options().hooks!.Stop![0].hooks[0]
    const end = (effort?: { level: string }): unknown =>
      stop({ effort } as never, undefined, { signal: new AbortController().signal })

    // The effort chosen is no news; a model without effort tells none.
    await end({ level: 'xhigh' })
    await end()
    expect(told).toEqual([])
    // The model does not take the one chosen: Claude Code ran a lower one.
    await end({ level: 'high' })
    expect(told).toEqual([{ effort: 'high' }])

    // The app has it right: choosing xhigh again is a change, and is sent.
    await agent.changeSetting({ model: SETTING.model, effort: 'xhigh', mode: SETTING.mode })
    expect(claude.controls.applyFlagSettings).toHaveBeenCalledWith({ effortLevel: 'xhigh' })
  })

  it('reads the mode only from the messages that tell it', () => {
    expect(claudeMode({ type: 'system', subtype: 'status', permissionMode: 'acceptEdits' })).toBe(
      'acceptEdits'
    )
    expect(claudeMode({ type: 'system', subtype: 'thinking_tokens' })).toBeUndefined()
    expect(claudeMode({ type: 'assistant', permissionMode: 'plan' })).toBeUndefined()
  })

  it('stops the turn the agent is in', async () => {
    const claude = fake(() => [])
    const agent = openClaude(LOCATED, SETTING, '/w', { query: claude.query })

    await agent.stopTurn()

    expect(claude.interrupt).toHaveBeenCalled()
  })

  it('gives the reason when the turn fails', async () => {
    const claude = fake(() => [
      {
        type: 'result',
        subtype: 'error_during_execution',
        errors: ['It broke.']
      } as Partial<SDKMessage>
    ])
    const agent = openClaude(LOCATED, SETTING, '/w', { query: claude.query })

    await expect(agent.sendMessage('ping')).rejects.toThrow('It broke.')
  })

  it('says so when Claude Code ends before it answers', async () => {
    const claude = fake(() => [])
    const agent = openClaude(LOCATED, SETTING, '/w', { query: claude.query })
    const answer = agent.sendMessage('ping')
    agent.closeCli()

    await expect(answer).rejects.toThrow('Claude Code ended before it answered.')
  })

  it('ends the messages and closes Claude Code', async () => {
    const claude = fake((text) => [success(text)])
    const agent = openClaude(LOCATED, SETTING, '/w', { query: claude.query })
    await agent.sendMessage('ping')

    agent.closeCli()

    expect(claude.close).toHaveBeenCalled()
    // No message comes after the end.
    expect(await claude.prompt()[Symbol.asyncIterator]().next()).toEqual({
      done: true,
      value: undefined
    })
  })
})

describe('claudeTool', () => {
  it('names what a tool works on in one line', () => {
    expect(claudeTool('Bash', { command: 'npm test\nnpm run lint' })).toEqual({
      tool: 'Bash',
      detail: 'npm test'
    })
    expect(claudeTool('Edit', { file_path: '/w/a.ts', old_string: 'x' })).toEqual({
      tool: 'Edit',
      detail: '/w/a.ts'
    })
    expect(claudeTool('Grep', { pattern: 'TODO', path: 'src' }).detail).toBe('TODO')
    expect(claudeTool('TodoWrite', { todos: [] }).detail).toBe('')
  })
})

describe('claudeActivity', () => {
  it('leaves out what tells nothing of the work', () => {
    expect(claudeActivity({ type: 'system', subtype: 'init' })).toEqual([])
    // What the user's side sends back is a tool result, never words of the agent.
    expect(
      claudeActivity({ type: 'user', message: { content: [{ type: 'text', text: 'Hi' }] } })
    ).toEqual([])
    expect(claudeActivity({ type: 'assistant', message: { content: 'plain' } })).toEqual([])
  })
})
