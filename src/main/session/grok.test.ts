import { describe, expect, it, vi } from 'vitest'
import type { AgentSetting } from '../../shared/api'
import { callsAppTool, readsGiven } from './acp'
import { fakeRpc } from './test/fake-rpc'
import type { Fence } from '../fence/rules'
import { grokArgs, openGrok } from './grok'

const LOCATED = { file: '/bin/grok', env: { PATH: '/bin' } }
const SETTING: AgentSetting = {
  brand: 'grok',
  name: 'Builder',
  model: 'grok-4.7',
  effort: 'low',
  mode: 'dontAsk'
}
/** What Grok answers when a conversation opens, as far as the app reads it. */
const OPENED = {
  models: {
    currentModelId: 'grok-4.7',
    availableModels: [
      { modelId: 'grok-4.7', name: 'Grok 4.7' },
      { modelId: 'grok-5', name: 'Grok 5' }
    ]
  },
  configOptions: [
    { id: 'model', category: 'model', currentValue: 'grok-4.7' },
    { id: 'reasoning_effort', category: 'thought_level', currentValue: 'high' }
  ]
}

/** A Grok that opens conversation g1. */
function grok(): ReturnType<typeof fakeRpc> {
  return fakeRpc((method) => {
    if (method === 'session/new') return { sessionId: 'g1', ...OPENED }
    if (method === 'session/resume') return OPENED
    return {}
  })
}

describe('grokArgs', () => {
  it('gives the permission mode before the agent, as Grok wants it', () => {
    expect(grokArgs('plan')).toEqual(['--permission-mode', 'plan', 'agent', 'stdio'])
    expect(grokArgs('')).toEqual(['agent', 'stdio'])
  })

  it('keeps its own sandbox off and its agent its own inside the fence', () => {
    const fence: Fence = {
      project: '/w',
      readonly: true,
      temp: [],
      closed: [],
      open: [],
      roots: ['/Users'],
      sockets: [],
      keychain: false
    }
    expect(grokArgs('plan', fence)).toEqual([
      '--sandbox',
      'disabled',
      '--permission-mode',
      'plan',
      'agent',
      '--no-leader',
      'stdio'
    ])
  })
})

describe('openGrok', () => {
  it('starts in the mode chosen, opens a conversation in the folder with the effort chosen, and tells its id', async () => {
    const rpc = grok()
    const connect = vi.fn(() => rpc)
    const listen = { session: vi.fn() }
    await openGrok(LOCATED, SETTING, '/work/my-site', { connect, listen })

    // No fence was given: Grok starts as in a terminal.
    expect(connect).toHaveBeenCalledWith(LOCATED, '/work/my-site', 'dontAsk', undefined)
    // The model is the one Grok runs already: only the effort is told.
    expect(rpc.calls).toEqual([
      ['initialize', { protocolVersion: 1, clientCapabilities: {} }],
      ['session/new', { cwd: '/work/my-site', mcpServers: [] }],
      ['session/set_config_option', { sessionId: 'g1', configId: 'reasoning_effort', value: 'low' }]
    ])
    expect(listen.session).toHaveBeenCalledWith('g1')
  })

  it('keeps the pieces of its words that are only a space or a line break', async () => {
    // How Grok writes: a space, or the break between two paragraphs, may be a piece of its own.
    const pieces = ['**42**', '\n\n', 'Want another?', ' Say', ' ', 'the word.']
    const rpc = fakeRpc((method) => {
      if (method === 'session/new') return { sessionId: 'g1', ...OPENED }
      if (method !== 'session/prompt') return {}
      for (const text of pieces) {
        const update = { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }
        rpc.tell('session/update', { sessionId: 'g1', update })
      }
      return { stopReason: 'end_turn' }
    })
    const agent = await openGrok(LOCATED, SETTING, '/w', { connect: () => rpc })

    expect(await agent.sendMessage('Give me a random number')).toBe(
      '**42**\n\nWant another? Say the word.'
    )
  })

  it("lets Grok call the app's tools without asking the user", () => {
    const call = (tool: string): unknown => ({
      kind: 'other',
      title: tool,
      rawInput: { variant: 'MCPTool', tool_name: tool, tool_input: { path: '.env' } }
    })
    expect(callsAppTool(call('aivengers__rules'), 'aivengers', ['rules'])).toBe(true)
    expect(callsAppTool(call('other__rules'), 'aivengers', ['rules'])).toBe(false)
    expect(
      callsAppTool({ kind: 'execute', rawInput: { command: 'ls' } }, 'aivengers', ['rules'])
    ).toBe(false)
  })

  it('tells a read of the files the user gave the agent from any other call', () => {
    const folders = ['/d/s/uploads/shared']
    const read = (...paths: string[]): unknown => ({
      kind: 'read',
      locations: paths.map((path) => ({ path }))
    })
    expect(
      readsGiven(read('/d/s/uploads/shared/a.png', '/d/s/uploads/shared/b.pdf'), folders)
    ).toBe(true)
    expect(readsGiven(read('/d/s/uploads/shared/a.png', '/d/s/session.json'), folders)).toBe(false)
    expect(readsGiven(read('uploads/shared/a.png'), folders)).toBe(false)
    expect(readsGiven(read(), folders)).toBe(false)
    expect(
      readsGiven({ kind: 'edit', locations: [{ path: '/d/s/uploads/shared/a.png' }] }, folders)
    ).toBe(false)
  })

  it('goes on with the conversation it is told', async () => {
    const rpc = grok()
    const listen = { session: vi.fn() }
    await openGrok(LOCATED, SETTING, '/w', { connect: () => rpc, resume: 'g0', listen })

    expect(rpc.calls[1]).toEqual(['session/resume', { cwd: '/w', mcpServers: [], sessionId: 'g0' }])
    expect(listen.session).toHaveBeenCalledWith('g0')
  })

  it('changes the model and the effort in the conversation, but not the mode', async () => {
    const rpc = grok()
    const agent = await openGrok(LOCATED, SETTING, '/w', { connect: () => rpc })
    const before = rpc.calls.length

    await agent.changeSetting({ model: 'grok-5', effort: 'xhigh', mode: 'dontAsk' })
    expect(rpc.calls.slice(before)).toEqual([
      ['session/set_model', { sessionId: 'g1', modelId: 'grok-5' }],
      [
        'session/set_config_option',
        { sessionId: 'g1', configId: 'reasoning_effort', value: 'xhigh' }
      ]
    ])

    await expect(
      agent.changeSetting({ model: 'grok-5', effort: 'xhigh', mode: 'plan' })
    ).rejects.toThrow('Grok takes another mode only in a new session.')
    expect(rpc.calls).toHaveLength(before + 2)
  })
})
