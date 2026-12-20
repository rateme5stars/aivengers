import { describe, expect, it, vi } from 'vitest'
import type { AgentSetting } from '../../shared/api'
import { acpTool } from './acp'
import type { Fence } from '../fence/rules'
import { AUTO_IN_FENCE, agyArgs, agyModelId, autoRefused, openAgy } from './agy'
import { fakeRpc } from './fake-rpc'

const LOCATED = { file: '/bin/agy', env: { PATH: '/bin' } }
const SETTING: AgentSetting = {
  brand: 'agy',
  name: 'Critic',
  model: 'gemini-neon-high',
  effort: 'low',
  mode: 'plan'
}
const MODELS = {
  currentModelId: 'gemini-neon-high',
  availableModels: [
    { modelId: 'gemini-neon-high', name: 'Gemini Neon (High)' },
    { modelId: 'gemini-neon-low', name: 'Gemini Neon (Low)' },
    { modelId: 'claude-opus-high', name: 'Claude Opus (High)' }
  ]
}

/** An Antigravity that opens session s1; each prompt waits until the test ends it. */
function agy(): ReturnType<typeof fakeRpc> & { endTurn: (stopReason?: string) => void } {
  let endTurn: (answer: unknown) => void = () => {}
  const rpc = fakeRpc((method) => {
    if (method === 'session/new') return { sessionId: 's1', models: MODELS }
    if (method === 'session/resume') return { models: MODELS }
    if (method === 'session/prompt') return new Promise((done) => (endTurn = done))
    return {}
  })
  return Object.assign(rpc, { endTurn: (stopReason = 'end_turn') => endTurn({ stopReason }) })
}

const settle = (): Promise<void> => new Promise((done) => setTimeout(done))

describe('openAgy', () => {
  it('opens a session in the folder, with the model of the effort chosen and the mode, and tells its id', async () => {
    const rpc = agy()
    const listen = { session: vi.fn() }
    await openAgy(LOCATED, SETTING, '/work/my-site', { connect: () => rpc, listen })

    expect(rpc.calls).toEqual([
      ['initialize', { protocolVersion: 1, clientCapabilities: {} }],
      ['session/new', { cwd: '/work/my-site', mcpServers: [] }],
      ['session/set_model', { sessionId: 's1', modelId: 'gemini-neon-low' }],
      ['session/set_mode', { sessionId: 's1', modeId: 'plan' }]
    ])
    expect(listen.session).toHaveBeenCalledWith('s1')
  })

  it('goes on with the conversation it is told', async () => {
    const rpc = agy()
    const listen = { session: vi.fn() }
    await openAgy(LOCATED, SETTING, '/w', { connect: () => rpc, resume: 's0', listen })

    expect(rpc.calls[1]).toEqual(['session/resume', { cwd: '/w', mcpServers: [], sessionId: 's0' }])
    expect(listen.session).toHaveBeenCalledWith('s0')
  })

  it('sends a message, tells its steps, and gives the last words', async () => {
    const rpc = agy()
    const listen = { activity: vi.fn() }
    const agent = await openAgy(LOCATED, SETTING, '/w', { connect: () => rpc, listen })

    const answer = agent.send('Hello')
    await settle()
    const update = (sessionUpdate: string, more: object): void =>
      rpc.tell('session/update', { sessionId: 's1', update: { sessionUpdate, ...more } })
    update('agent_message_chunk', { content: { type: 'text', text: 'Let me ' } })
    update('agent_message_chunk', { content: { type: 'text', text: 'look.' } })
    update('tool_call', { toolCallId: 'k1', kind: 'read', title: 'Read README.md' })
    update('tool_call_update', { toolCallId: 'k1', status: 'completed' })
    update('agent_message_chunk', { content: { type: 'text', text: 'A tea shop.' } })
    rpc.endTurn()

    expect(await answer).toBe('A tea shop.')
    expect(rpc.calls.at(-1)).toEqual([
      'session/prompt',
      { sessionId: 's1', prompt: [{ type: 'text', text: 'Hello' }] }
    ])
    expect(listen.activity.mock.calls.map(([activity]) => activity)).toEqual([
      { kind: 'text', text: 'Let me look.' },
      { kind: 'tool', tool: 'read', detail: 'Read README.md', toolId: 'k1' },
      { kind: 'tool_done', toolId: 'k1', failed: false },
      { kind: 'text', text: 'A tea shop.' }
    ])
  })

  it('asks the user what Antigravity asks permission for, and answers once, either way', async () => {
    const rpc = agy()
    const ask = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    const listen = { activity: vi.fn(), ask }
    await openAgy(LOCATED, SETTING, '/w', { connect: () => rpc, listen })
    const request = {
      toolCall: {
        kind: 'execute',
        title: 'Clean the build',
        rawInput: { command: 'rm -rf build\nls' },
        locations: [{ path: '/w/build' }]
      },
      options: [
        { optionId: 'yes', kind: 'allow_once' },
        { optionId: 'always', kind: 'allow_always' },
        { optionId: 'no', kind: 'reject_once' }
      ]
    }

    expect(await rpc.ask('session/request_permission', request)).toEqual({
      outcome: { outcome: 'selected', optionId: 'yes' }
    })
    expect(ask).toHaveBeenCalledWith({
      tool: 'execute',
      detail: 'Clean the build',
      command: 'rm -rf build\nls',
      paths: ['/w/build']
    })
    expect(listen.activity).not.toHaveBeenCalled()

    expect(await rpc.ask('session/request_permission', request)).toEqual({
      outcome: { outcome: 'selected', optionId: 'no' }
    })
    expect(listen.activity).toHaveBeenCalledWith({
      kind: 'refused',
      tool: 'execute',
      detail: 'Clean the build'
    })
  })

  it('tells Antigravity its question is cancelled when nobody answers any more, and refuses with nobody to ask', async () => {
    const options = [
      { optionId: 'yes', kind: 'allow_once' },
      { optionId: 'no', kind: 'reject_once' }
    ]
    const request = { toolCall: { kind: 'execute', title: 'ls' }, options }
    const rpc = agy()
    const listen = { ask: vi.fn().mockResolvedValue(undefined) }
    await openAgy(LOCATED, SETTING, '/w', { connect: () => rpc, listen })
    expect(await rpc.ask('session/request_permission', request)).toEqual({
      outcome: { outcome: 'cancelled' }
    })

    const alone = agy()
    await openAgy(LOCATED, SETTING, '/w', { connect: () => alone })
    expect(await alone.ask('session/request_permission', request)).toEqual({
      outcome: { outcome: 'selected', optionId: 'no' }
    })
  })

  it('stops the turn, changes the setting, and closes', async () => {
    const rpc = agy()
    const agent = await openAgy(LOCATED, SETTING, '/w', { connect: () => rpc })

    await agent.stop()
    expect(rpc.notes).toEqual([['session/cancel', { sessionId: 's1' }]])

    await agent.configure({ model: 'claude-opus-high', effort: 'high', mode: 'auto' })
    expect(rpc.calls.slice(-2)).toEqual([
      ['session/set_model', { sessionId: 's1', modelId: 'claude-opus-high' }],
      ['session/set_mode', { sessionId: 's1', modeId: 'auto' }]
    ])

    agent.close()
    expect(rpc.closed()).toBe(true)
  })
})

describe('Antigravity inside the fence', () => {
  const fence: Fence = {
    project: '/w',
    closed: [],
    open: [],
    roots: ['/Users'],
    sockets: [],
    keychain: true
  }

  it('keeps its own sandbox off inside the fence only', () => {
    expect(agyArgs()).toEqual(['acp'])
    expect(agyArgs(fence)).toEqual(['--settings', '{"enableTerminalSandbox":false}', 'acp'])
  })

  it('refuses the Auto mode inside the fence on macOS, where its own sandbox cannot start', async () => {
    expect(autoRefused(true, 'darwin')).toBe(true)
    expect(autoRefused(true, 'linux')).toBe(false)
    expect(autoRefused(false, 'darwin')).toBe(false)
    if (!autoRefused(true)) return
    const connect = vi.fn(() => agy())
    await expect(
      openAgy(LOCATED, { ...SETTING, mode: 'auto' }, '/w', { connect, fence })
    ).rejects.toThrow(AUTO_IN_FENCE)
    // The CLI does not even start.
    expect(connect).not.toHaveBeenCalled()

    const rpc = agy()
    const agent = await openAgy(LOCATED, SETTING, '/w', { connect: () => rpc, fence })
    const before = rpc.calls.length
    await expect(agent.configure({ ...SETTING, mode: 'auto' })).rejects.toThrow(AUTO_IN_FENCE)
    expect(rpc.calls.slice(before)).toEqual([])
  })
})

describe('agyModelId', () => {
  it('keeps the model when its effort is not listed, or none is asked', () => {
    expect(agyModelId(MODELS.availableModels, 'gemini-neon-high', 'max')).toBe('gemini-neon-high')
    expect(agyModelId(MODELS.availableModels, 'gemini-neon-high', '')).toBe('gemini-neon-high')
    expect(agyModelId([], 'other', 'low')).toBe('other')
  })
})

describe('acpTool', () => {
  it('names a tool by its kind and what it works on', () => {
    expect(acpTool({ kind: 'edit', locations: [{ path: '/w/a.ts' }] })).toEqual({
      tool: 'edit',
      detail: '/w/a.ts'
    })
    expect(acpTool({ rawInput: { CommandLine: 'npm test\nmore' } })).toEqual({
      tool: 'tool',
      detail: 'npm test'
    })
  })
})
