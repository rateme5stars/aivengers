import { describe, expect, it } from 'vitest'
import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk'
import { agyModels, agyUsage } from './agy'
import { claudeModels, claudeUsage } from './claude'
import { codexModels, codexModes, codexUsage, duration } from './codex'
import { collect } from './collect'
import { grokModels } from './grok'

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
  it('lists the models it gives when greeted, its current one as the default', () => {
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

    expect(grokModels(answer)).toEqual([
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
    expect(() => grokModels({})).toThrow('no models')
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
