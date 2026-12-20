import { describe, expect, it } from 'vitest'
import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk'
import { agyModels, agyModes, agyUsage } from './agy'
import { claudeModels, claudeUsage } from './claude'
import { codexConfigured, codexModels, codexModes, codexUsage, duration } from './codex'
import { collect } from './collect'
import { grokModels, grokUsage } from './grok'

// Each CLI's answer, in the form it gave on a real computer, cut short.

describe('Claude Code', () => {
  it('lists its models with their efforts', () => {
    const models = [
      {
        value: 'opus',
        displayName: 'Opus 5.5',
        description: 'For complex work',
        supportedEffortLevels: ['low', 'high']
      },
      { value: 'claude-haiku-4-5', displayName: 'Haiku 4.5', description: '' }
    ] as ModelInfo[]

    expect(claudeModels(models)).toEqual([
      { id: 'opus', label: 'Opus 5.5', description: 'For complex work', efforts: ['low', 'high'] },
      { id: 'claude-haiku-4-5', label: 'Haiku 4.5', efforts: [] }
    ])
  })

  it('names its default model once, by its name', () => {
    const models = [
      {
        value: 'default',
        resolvedModel: 'claude-opus-5-5',
        displayName: 'Default (recommended)',
        description: 'Opus 5.5 · For complex work'
      },
      { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: '' },
      {
        value: 'haiku',
        resolvedModel: 'claude-haiku-5-5',
        displayName: 'Haiku 5.5',
        description: ''
      }
    ] as ModelInfo[]

    expect(claudeModels(models)).toEqual([
      { id: 'opus', label: 'Opus 5.5', efforts: [], isDefault: true },
      { id: 'haiku', label: 'Haiku 5.5', efforts: [] }
    ])
  })

  it('reads each limit of the plan, a limit of one model named by it', () => {
    const answer = {
      subscription_type: 'max',
      rate_limits_available: true,
      rate_limits: {
        limits: [
          {
            kind: 'session',
            group: 'session',
            percent: 11,
            percent_precise: 10.7,
            resets_at: '2026-12-20T00:30:00+00:00'
          },
          {
            kind: 'weekly_scoped',
            group: 'weekly',
            percent: 0,
            scope: { model: { display_name: 'Fable' } }
          }
        ]
      }
    }

    expect(claudeUsage(answer)).toEqual({
      plan: 'max',
      windows: [
        { label: 'session', usedPercent: 10.7, resetsAt: '2026-12-20T00:30:00.000Z' },
        { label: 'weekly · Fable', usedPercent: 0 }
      ]
    })
  })

  it('says so when the account has no plan limits', () => {
    expect(() => claudeUsage({ rate_limits_available: false })).toThrow('no plan limits')
  })
})

describe('Antigravity', () => {
  const MODELS = [
    'Fetching available models...',
    'gemini-4-neon-high\tGemini Neon (High)',
    'gemini-4-neon-low\tGemini Neon (Low)',
    'gemini-pro-orchestrator-neon\tOrchestrator (Neon)',
    'claude-opus-5-5-medium\tClaude Opus 5.5 (Medium)',
    ''
  ].join('\n')

  it('lists the models of `agy models`, past the line that says what it does', () => {
    expect(agyModels(MODELS).map((model) => model.label)).toEqual([
      'Gemini Neon (High)',
      'Gemini Neon (Low)',
      'Orchestrator (Neon)',
      'Claude Opus 5.5 (Medium)'
    ])
  })

  it('joins a model listed once per effort, by the efforts its help names', () => {
    const models = agyModels(MODELS, ['none', 'low', 'medium', 'high', 'xhigh'])

    expect(models).toEqual([
      {
        id: 'gemini-4-neon-high',
        label: 'Gemini Neon',
        efforts: ['low', 'high'],
        defaultEffort: 'high',
        effortIds: { high: 'gemini-4-neon-high', low: 'gemini-4-neon-low' }
      },
      // "Neon" is not an effort: this model stands alone.
      { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)', efforts: [] },
      {
        id: 'claude-opus-5-5-medium',
        label: 'Claude Opus 5.5',
        efforts: ['medium'],
        defaultEffort: 'medium',
        effortIds: { medium: 'claude-opus-5-5-medium' }
      }
    ])
  })

  it('reads the limits of each group of models, from what is left to what is used', () => {
    const output = JSON.stringify({
      command: {
        data: {
          groups: [
            {
              name: 'Gemini Models',
              buckets: [
                { window: 'weekly', remaining_fraction: 0.88, reset_time: '2026-12-20T03:42:48Z' },
                { window: '5h', remaining_fraction: 1, reset_time: '' }
              ]
            }
          ]
        }
      }
    })

    expect(agyUsage(output)).toEqual({
      windows: [
        { label: 'Gemini Models · weekly', usedPercent: 12, resetsAt: '2026-12-20T03:42:48.000Z' },
        { label: 'Gemini Models · 5h', usedPercent: 0 }
      ]
    })
  })
})

describe('Codex', () => {
  it('lists its models, without those it hides', () => {
    const answer = {
      data: [
        {
          id: 'gpt-6.3-astra',
          displayName: 'GPT-6.3-Astra',
          description: 'Our most capable model.',
          hidden: false,
          isDefault: true,
          defaultReasoningEffort: 'low',
          supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }]
        },
        { id: 'internal', displayName: 'Internal', hidden: true }
      ]
    }

    expect(codexModels(answer)).toEqual([
      {
        id: 'gpt-6.3-astra',
        label: 'GPT-6.3-Astra',
        description: 'Our most capable model.',
        efforts: ['low', 'high'],
        defaultEffort: 'low',
        isDefault: true
      }
    ])
  })

  it("takes the user's model and effort from the settings, and Codex's own where they say none", () => {
    const models = [
      {
        id: 'astra',
        label: 'Astra',
        efforts: ['low', 'high'],
        defaultEffort: 'low',
        isDefault: true
      },
      { id: 'terra', label: 'Terra', efforts: ['low', 'high'], defaultEffort: 'low' },
      { id: 'luna', label: 'Luna', efforts: ['low', 'medium'], defaultEffort: 'medium' }
    ]

    expect(
      codexConfigured(models, { config: { model: 'terra', model_reasoning_effort: 'high' } })
    ).toEqual([
      { id: 'astra', label: 'Astra', efforts: ['low', 'high'], defaultEffort: 'high' },
      {
        id: 'terra',
        label: 'Terra',
        efforts: ['low', 'high'],
        defaultEffort: 'high',
        isDefault: true
      },
      // It does not take "high": its own default stays.
      { id: 'luna', label: 'Luna', efforts: ['low', 'medium'], defaultEffort: 'medium' }
    ])
    // Settings that say nothing, or that could not be read, leave Codex's own.
    expect(codexConfigured(models, { config: { model: null } })).toEqual(models)
    expect(codexConfigured(models, undefined)).toEqual(models)
    // A model the list does not show cannot be the default: Codex's own stays.
    expect(codexConfigured(models, { config: { model: 'hidden' } })).toEqual(models)
  })

  it('lists the permission profiles the settings allow, named without their ":"', () => {
    const answer = {
      data: [
        { id: ':read-only', description: null, allowed: true },
        { id: ':danger-full-access', description: null, allowed: false },
        { id: 'team', description: 'The team profile', allowed: true }
      ]
    }

    expect(codexModes(answer)).toEqual([
      { id: ':read-only', label: 'read-only' },
      { id: 'team', label: 'team', description: 'The team profile' }
    ])
  })

  it('reads the windows of its limit', () => {
    const answer = {
      rateLimits: {
        planType: 'plus',
        primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1797741430 },
        secondary: { usedPercent: 3, windowDurationMins: 10080, resetsAt: null }
      }
    }

    expect(codexUsage(answer)).toEqual({
      plan: 'plus',
      windows: [
        { label: '5 hours', usedPercent: 25, resetsAt: new Date(1797741430 * 1000).toISOString() },
        { label: 'Week', usedPercent: 3 }
      ]
    })
  })

  it('names each limit when there are several', () => {
    const answer = {
      rateLimitsByLimitId: {
        codex: { limitId: 'codex', primary: { usedPercent: 1, windowDurationMins: 300 } },
        other: { limitName: 'Other', primary: { usedPercent: 2, windowDurationMins: 90 } }
      }
    }

    expect(codexUsage(answer).windows.map((window) => window.label)).toEqual([
      'codex · 5 hours',
      'Other · 90 minutes'
    ])
  })

  it('names a window by its length', () => {
    expect([duration(300), duration(10080), duration(2880), duration(1)]).toEqual([
      '5 hours',
      'Week',
      '2 days',
      '1 minute'
    ])
  })
})

describe('Grok', () => {
  const LISTING = [
    'You are logged in.',
    '',
    'Default model: grok-4.7',
    '',
    'Available models:',
    '  * grok-4.7 (default)',
    '    grok-fast',
    ''
  ].join('\n')

  it('lists the models of `grok models`, the default marked, as its background service names them', () => {
    // The background service greets with a stand-in model only.
    const greeting = {
      _meta: { modelState: { availableModels: [{ modelId: 'default', name: 'Auto' }] } }
    }

    expect(grokModels(LISTING, greeting)).toEqual([
      { id: 'grok-4.7', label: 'grok-4.7', efforts: [], isDefault: true },
      { id: 'grok-fast', label: 'grok-fast', efforts: [] }
    ])
  })

  it('gives the reason when Grok is not signed in, though it lists a model', () => {
    const unsigned = 'You are not authenticated.\n\nAvailable models:\n  * default (default)\n'
    expect(() => grokModels(unsigned)).toThrow('You are not authenticated.')
  })

  it('reads the plan, its limit over its period and when it starts again', () => {
    const output = JSON.stringify({
      status: 'ok',
      plan: 'Free',
      period: 'weekly',
      usedPercent: 5.0,
      resetsAt: '2026-12-27T04:54:17Z',
      payAsYouGo: { mode: 'unlimited', usedCents: 0 },
      partialFailure: null
    })

    expect(grokUsage(output)).toEqual({
      plan: 'Free',
      windows: [{ label: 'Week', usedPercent: 5, resetsAt: '2026-12-27T04:54:17.000Z' }]
    })
    const yearly = grokUsage(JSON.stringify({ status: 'ok', period: 'yearly', usedPercent: 1 }))
    expect(yearly.windows[0].label).toBe('yearly')
    expect(() => grokUsage('{"status":"error"}')).toThrow('no limit')
  })

  it('joins the name and the efforts Grok gives when greeted', () => {
    const answer = {
      _meta: {
        modelState: {
          currentModelId: 'grok-4.7',
          availableModels: [
            {
              modelId: 'grok-4.7',
              name: 'Grok 4.7',
              description: 'The latest model',
              _meta: {
                reasoningEffort: 'high',
                reasoningEfforts: [{ value: 'xhigh' }, { value: 'high' }]
              }
            },
            { modelId: 'grok-fast', name: 'Grok Fast' }
          ]
        }
      }
    }

    expect(grokModels(LISTING, answer)).toEqual([
      {
        id: 'grok-4.7',
        label: 'Grok 4.7',
        description: 'The latest model',
        efforts: ['xhigh', 'high'],
        defaultEffort: 'high',
        isDefault: true
      },
      { id: 'grok-fast', label: 'Grok Fast', efforts: [] }
    ])
  })

  it('says so when it lists no models', () => {
    expect(() => grokModels('Available models:\n')).toThrow('no models')
  })
})

describe('collect', () => {
  it('keeps the parts that were read, and gives the reason of the one that failed', async () => {
    const catalog = await collect({
      models: Promise.resolve([{ id: 'a', label: 'A', efforts: [] }]),
      modes: Promise.reject(new Error('no help')),
      usage: Promise.resolve({ windows: [{ label: '5h', usedPercent: 1 }] })
    })

    expect(catalog).toEqual({
      models: [{ id: 'a', label: 'A', efforts: [] }],
      modes: [],
      usage: { windows: [{ label: '5h', usedPercent: 1 }] },
      problems: { modes: 'no help' }
    })
  })
})

describe('the modes of Antigravity', () => {
  it('leaves out Auto inside the fence on macOS, where its own sandbox cannot start', () => {
    const values = ['accept-edits', 'auto', 'plan']
    expect(agyModes(values, false).map((mode) => mode.id)).toEqual(values)
    expect(agyModes(values, true).map((mode) => mode.id)).toEqual(['accept-edits', 'plan'])
  })
})
