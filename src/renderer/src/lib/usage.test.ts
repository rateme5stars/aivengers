import { describe, expect, it } from 'vitest'
import type { Activity } from '@shared/api'
import {
  formatCost,
  formatDuration,
  formatTokens,
  readContext,
  sumTurns,
  totalTokens,
  usedTurns
} from './usage'

const USED = { input: 10, output: 5, cacheRead: 100, cacheWrite: 20 }

describe('usedTurns', () => {
  it('gives each turn with its message, how long it ran and what it used', () => {
    const activity: Activity[] = [
      { kind: 'sent', text: 'One' },
      { kind: 'text', text: 'ok' },
      { kind: 'tool', tool: 'Read', detail: 'a.ts' },
      { kind: 'tool', tool: 'Bash', detail: 'npm test', toolId: 't2' },
      { kind: 'tool_done', toolId: 't2', failed: true },
      { kind: 'turn_end', ms: 1200, usage: USED, context: 9000 },
      { kind: 'sent', text: 'Two' },
      { kind: 'error', text: 'The CLI ended.' },
      { kind: 'turn_end', failed: true },
      { kind: 'sent', text: 'Three' }
    ]

    expect(usedTurns(activity)).toEqual([
      {
        message: 'One',
        ended: true,
        failed: false,
        tools: 2,
        toolsFailed: 1,
        context: 9000,
        ms: 1200,
        usage: USED
      },
      // A turn that failed, with no count.
      { message: 'Two', ended: true, failed: true, tools: 0, toolsFailed: 0 },
      // A turn that still runs.
      { message: 'Three', ended: false, failed: false, tools: 0, toolsFailed: 0 }
    ])
  })

  it('reads how many tokens the conversation holds from the newest turn that says it', () => {
    const turn = { message: 'm', ended: true, failed: false, tools: 0, toolsFailed: 0 }
    expect(readContext([{ ...turn, context: 100 }, { ...turn, context: 250 }, turn])).toBe(250)
    expect(readContext([turn])).toBeUndefined()
  })

  it('takes an end that follows no message for no turn', () => {
    expect(usedTurns([{ kind: 'turn_end', ms: 5 }])).toEqual([])
  })
})

describe('sumTurns', () => {
  it('adds the time and the tokens, and says how many turns have no count', () => {
    const total = sumTurns([
      {
        message: 'a',
        ended: true,
        failed: false,
        tools: 3,
        toolsFailed: 2,
        ms: 1000,
        usage: { ...USED, costUsd: 0.01 }
      },
      { message: 'b', ended: true, failed: false, tools: 1, toolsFailed: 0, ms: 500, usage: USED },
      { message: 'c', ended: true, failed: true, tools: 0, toolsFailed: 0, ms: 200 },
      { message: 'd', ended: false, failed: false, tools: 0, toolsFailed: 0 }
    ])

    expect(total).toEqual({
      turns: 4,
      failed: 1,
      tools: 4,
      toolsFailed: 2,
      ms: 1700,
      usage: { input: 20, output: 10, cacheRead: 200, cacheWrite: 40, costUsd: 0.01 },
      uncounted: 1
    })
    expect(totalTokens(total.usage)).toBe(270)
  })
})

describe('how the counts read', () => {
  it('writes a time as a person reads it', () => {
    expect(formatDuration(800)).toBe('0.8s')
    expect(formatDuration(42_400)).toBe('42s')
    expect(formatDuration(185_000)).toBe('3m 05s')
    expect(formatDuration(3_725_000)).toBe('1h 02m')
  })

  it('writes tokens with their thousands apart, and a cost in dollars', () => {
    expect(formatTokens(14254)).toBe('14,254')
    expect(formatCost(0.00379933)).toBe('$0.0038')
    expect(formatCost(1.254)).toBe('$1.25')
  })
})
