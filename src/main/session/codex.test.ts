import { describe, expect, it, vi } from 'vitest'
import type { AgentSetting } from '../../shared/api'
import type { Fence } from '../fence/rules'
import {
  codexConfig,
  codexFilesystem,
  codexTool,
  codexTools,
  FENCE_PROFILE,
  openCodex
} from './codex'
import { fakeRpc } from './test/fake-rpc'

const LOCATED = { file: '/bin/codex', env: { PATH: '/bin' } }
const SETTING: AgentSetting = {
  brand: 'codex',
  name: 'Builder',
  model: 'gpt-6.1-terra',
  effort: 'low',
  mode: ':workspace'
}

/** A Codex that starts thread t1, and turn u1 for each message. */
const codex = (): ReturnType<typeof fakeRpc> =>
  fakeRpc((method) => {
    if (method === 'thread/start') return { thread: { id: 't1' } }
    if (method === 'turn/start') return { turn: { id: 'u1' } }
    return {}
  })

const settle = (): Promise<void> => new Promise((done) => setTimeout(done))

describe('openCodex', () => {
  it('starts a thread in the folder with the model and the permission profile, and tells its id', async () => {
    const rpc = codex()
    const listen = { session: vi.fn() }
    await openCodex(LOCATED, SETTING, '/work/my-site', { connect: () => rpc, listen })

    expect(rpc.calls.map(([method]) => method)).toEqual(['initialize', 'thread/start'])
    expect(rpc.notes).toEqual([['initialized']])
    expect(rpc.calls[1][1]).toEqual({
      cwd: '/work/my-site',
      model: 'gpt-6.1-terra',
      config: { default_permissions: ':workspace' }
    })
    expect(listen.session).toHaveBeenCalledWith('t1')
  })

  it('goes on with the thread it is told, and starts a new one when Codex cannot', async () => {
    const rpc = codex()
    await openCodex(LOCATED, SETTING, '/w', { connect: () => rpc, resume: 't0' })
    expect(rpc.calls[1]).toEqual([
      'thread/resume',
      expect.objectContaining({ threadId: 't0', excludeTurns: true })
    ])

    const gone = fakeRpc((method) => {
      if (method === 'thread/resume') throw new Error('no rollout found')
      return method === 'thread/start' ? { thread: { id: 't2' } } : {}
    })
    const listen = { activity: vi.fn(), session: vi.fn() }
    await openCodex(LOCATED, SETTING, '/w', { connect: () => gone, resume: 't0', listen })
    expect(listen.session).toHaveBeenCalledWith('t2')
    expect(listen.activity.mock.calls[0][0].text).toContain('a new one starts')
  })

  it('sends a message as a turn, tells its steps, and gives the last words', async () => {
    const rpc = codex()
    const listen = { activity: vi.fn() }
    const agent = await openCodex(LOCATED, SETTING, '/w', { connect: () => rpc, listen })

    const answer = agent.sendMessage('Hello')
    await settle()
    expect(rpc.calls.at(-1)).toEqual([
      'turn/start',
      {
        threadId: 't1',
        input: [{ type: 'text', text: 'Hello', text_elements: [] }],
        model: 'gpt-6.1-terra',
        effort: 'low'
      }
    ])
    rpc.tell('item/started', { item: { type: 'commandExecution', id: 'c1', command: 'ls\n-la' } })
    rpc.tell('item/completed', { item: { type: 'commandExecution', id: 'c1', status: 'failed' } })
    rpc.tell('item/completed', { item: { type: 'agentMessage', id: 'm1', text: 'Done.' } })
    rpc.tell('turn/completed', { turn: { id: 'u1' } })

    expect(await answer).toBe('Done.')
    expect(listen.activity.mock.calls.map(([activity]) => activity)).toEqual([
      { kind: 'tool', tool: 'shell', detail: 'ls', toolId: 'c1' },
      { kind: 'tool_done', toolId: 'c1', failed: true },
      { kind: 'text', text: 'Done.' }
    ])
  })

  it("fails the turn with Codex's reason, and when Codex stops", async () => {
    const rpc = codex()
    const agent = await openCodex(LOCATED, SETTING, '/w', { connect: () => rpc })

    const failed = agent.sendMessage('Hello')
    await settle()
    rpc.tell('turn/completed', { turn: { error: { message: 'Usage limit reached.' } } })
    await expect(failed).rejects.toThrow('Usage limit reached.')

    const stopped = agent.sendMessage('Again')
    await settle()
    rpc.end(new Error('killed'))
    await expect(stopped).rejects.toThrow('Codex stopped: killed')
  })

  it('asks the user what Codex asks permission for, and answers once, either way', async () => {
    const rpc = codex()
    const ask = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(undefined)
    const listen = { activity: vi.fn(), ask }
    await openCodex(LOCATED, SETTING, '/w', { connect: () => rpc, listen })

    expect(
      await rpc.ask('item/commandExecution/requestApproval', { command: 'npm test\nnpm run lint' })
    ).toEqual({ decision: 'accept' })
    expect(ask).toHaveBeenLastCalledWith({
      tool: 'shell',
      detail: 'npm test',
      command: 'npm test\nnpm run lint'
    })
    expect(listen.activity).not.toHaveBeenCalled()

    expect(
      await rpc.ask('item/fileChange/requestApproval', {
        reason: 'Write the plan',
        grantRoot: '/w'
      })
    ).toEqual({ decision: 'decline' })
    expect(ask).toHaveBeenLastCalledWith({ tool: 'edit', detail: 'Write the plan', paths: ['/w'] })
    expect(listen.activity).toHaveBeenCalledWith({
      kind: 'refused',
      tool: 'edit',
      detail: 'Write the plan'
    })

    // Nobody answers any more: the turn stopped.
    expect(await rpc.ask('item/commandExecution/requestApproval', { command: 'ls' })).toEqual({
      decision: 'cancel'
    })
    await expect(rpc.ask('item/tool/requestUserInput', {})).rejects.toThrow('Not supported')
  })

  it('refuses what Codex asks with nobody to ask', async () => {
    const rpc = codex()
    await openCodex(LOCATED, SETTING, '/w', { connect: () => rpc })

    expect(await rpc.ask('item/commandExecution/requestApproval', { command: 'ls' })).toEqual({
      decision: 'decline'
    })
  })

  it('stops the turn, takes a model and an effort for the next one, and not another mode', async () => {
    const rpc = codex()
    const agent = await openCodex(LOCATED, SETTING, '/w', { connect: () => rpc })
    void agent.sendMessage('Hello').catch(() => {})
    await settle()

    await agent.stopTurn()
    expect(rpc.calls.at(-1)).toEqual(['turn/interrupt', { threadId: 't1', turnId: 'u1' }])
    rpc.tell('turn/completed', { turn: {} })

    await agent.changeSetting({ model: 'gpt-mini', effort: 'high', mode: ':workspace' })
    void agent.sendMessage('Next')
    await settle()
    expect(rpc.calls.at(-1)?.[1]).toMatchObject({ model: 'gpt-mini', effort: 'high' })
    await expect(
      agent.changeSetting({ model: 'gpt-mini', effort: 'high', mode: ':read-only' })
    ).rejects.toThrow('Codex takes another mode only in a new session.')
  })

  it('closes Codex', async () => {
    const rpc = codex()
    const agent = await openCodex(LOCATED, SETTING, '/w', { connect: () => rpc })
    agent.closeCli()
    expect(rpc.closed()).toBe(true)
  })
})

describe('Codex inside the fence', () => {
  const fence: Fence = {
    project: '/Users/ann/shop',
    readonly: false,
    temp: [],
    closed: [{ path: '/Users/ann/shop/.env', dir: false }],
    open: [
      { path: '/Users/ann/.codex', write: true },
      { path: '/Users/ann/go', write: false }
    ],
    roots: ['/Users', '/Volumes'],
    sockets: [{ path: '/private/tmp/agent.sock', dir: false }],
    keychain: false
  }

  it("says the fence in the rules of Codex's own sandbox, its own files kept from the commands", () => {
    expect(codexFilesystem(fence)).toEqual({
      '/Users': 'deny',
      '/Volumes': 'deny',
      '/Users/ann/go': 'read',
      '/Users/ann/shop': 'read',
      '/Users/ann/shop/.env': 'deny',
      '/private/tmp/agent.sock': 'deny'
    })
  })

  it('extends the mode chosen with the fence, and leaves full access to the fence of the app', () => {
    expect(codexConfig(':read-only', fence)).toEqual({
      default_permissions: FENCE_PROFILE,
      permissions: {
        [FENCE_PROFILE]: {
          extends: ':read-only',
          filesystem: codexFilesystem(fence),
          // Its commands never go online, whatever the mode says.
          network: { enabled: false }
        }
      }
    })
    expect(codexConfig('', fence)).toMatchObject({
      permissions: { [FENCE_PROFILE]: { extends: ':workspace' } }
    })
    // While the agents change no file of the project, Codex only reads, whatever the mode.
    expect(codexConfig(':workspace', { ...fence, readonly: true })).toMatchObject({
      permissions: { [FENCE_PROFILE]: { extends: ':read-only' } }
    })
    expect(codexConfig(':danger-full-access', fence)).toEqual({
      default_permissions: ':danger-full-access'
    })
    expect(codexConfig(':workspace')).toEqual({ default_permissions: ':workspace' })
    expect(
      codexTools({ name: 'aivengers', url: 'http://127.0.0.1:4000/mcp/abc', tools: ['rules'] })
    ).toEqual({
      mcp_servers: {
        aivengers: { url: 'http://127.0.0.1:4000/mcp/abc', default_tools_approval_mode: 'approve' }
      }
    })
    expect(codexConfig('')).toBeUndefined()
  })

  it("gives Codex the app's tools in the settings of the thread, beside the fence", async () => {
    const rpc = fakeRpc((method) =>
      method === 'thread/start'
        ? { thread: { id: 't1' }, activePermissionProfile: { id: FENCE_PROFILE } }
        : {}
    )
    const tools = { name: 'aivengers', url: 'http://127.0.0.1:4000/mcp/abc', tools: ['rules'] }
    await openCodex(LOCATED, SETTING, '/Users/ann/shop', { connect: () => rpc, fence, tools })
    const [method, where] = rpc.calls[1] as [string, { config: Record<string, unknown> }]
    expect(method).toBe('thread/start')
    expect(where.config).toEqual({ ...codexConfig(SETTING.mode, fence), ...codexTools(tools) })
  })

  it('starts Codex itself inside the fence of the app only with full access', async () => {
    const connect = vi.fn(() =>
      fakeRpc((method) =>
        method === 'thread/start'
          ? { thread: { id: 't1' }, activePermissionProfile: { id: FENCE_PROFILE } }
          : {}
      )
    )
    await openCodex(LOCATED, SETTING, '/Users/ann/shop', { connect, fence })
    expect(connect).toHaveBeenLastCalledWith(LOCATED, '/Users/ann/shop', undefined)
    // Codex never asks to run a command outside its sandbox, and so outside the fence.
    const started = connect.mock.results[0].value.calls[1]
    expect(started).toEqual([
      'thread/start',
      {
        cwd: '/Users/ann/shop',
        model: 'gpt-6.1-terra',
        config: codexConfig(':workspace', fence),
        approvalPolicy: 'never'
      }
    ])
    await openCodex(LOCATED, { ...SETTING, mode: ':danger-full-access' }, '/Users/ann/shop', {
      connect,
      fence
    })
    expect(connect).toHaveBeenLastCalledWith(LOCATED, '/Users/ann/shop', fence)
    // The fence of the app holds whatever Codex is allowed: it asks as it does.
    expect(connect.mock.results[1].value.calls[1][1]).not.toHaveProperty('approvalPolicy')
  })

  it('refuses to go on when Codex does not take the fence', async () => {
    const rpc = fakeRpc((method) =>
      method === 'thread/start'
        ? { thread: { id: 't1' }, activePermissionProfile: { id: ':workspace' } }
        : {}
    )
    await expect(
      openCodex(LOCATED, SETTING, '/Users/ann/shop', { connect: () => rpc, fence })
    ).rejects.toThrow("Codex did not take the app's fence (it runs with :workspace)")
    expect(rpc.closed()).toBe(true)
  })
})

describe('codexTool', () => {
  it('names the tools of Codex, and nothing for what is no tool', () => {
    expect(
      codexTool({ type: 'fileChange', changes: [{ path: 'a.ts' }, { path: 'b.ts' }] })
    ).toEqual({ tool: 'edit', detail: 'a.ts, b.ts' })
    expect(codexTool({ type: 'webSearch', query: 'tea' })).toEqual({
      tool: 'web search',
      detail: 'tea'
    })
    expect(codexTool({ type: 'reasoning' })).toBeUndefined()
  })
})
