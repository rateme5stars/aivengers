import { describe, expect, it } from 'vitest'
import type { Activity } from '@shared/api'
import { formatCost, formatDuration, formatTokens, sumTurns, totalTokens, usedTurns } from './usage'

const USED = { input: 10, output: 5, cacheRead: 100, cacheWrite: 20 }

describe('usedTurns', () => {
  it('gives each turn with its message, how long it ran and what it used', () => {
    const activity: Activity[] = [
      { kind: 'sent', text: 'One' },
      { kind: 'text', text: 'ok' },
      { kind: 'turn_end', ms: 1200, usage: USED },
      { kind: 'sent', text: 'Two' },
      { kind: 'turn_end' },
      { kind: 'sent', text: 'Three' }
    ]

    expect(usedTurns(activity)).toEqual([
      { message: 'One', ended: true, ms: 1200, usage: USED },
      // A turn of a session kept before counts were kept.
      { message: 'Two', ended: true },
      // A turn that still runs.
      { message: 'Three', ended: false }
    ])
  })

  it('takes an end that follows no message for no turn', () => {
    expect(usedTurns([{ kind: 'turn_end', ms: 5 }])).toEqual([])
  })
})

describe('sumTurns', () => {
  it('adds the time and the tokens, and says how many turns have no count', () => {
    const total = sumTurns([
      { message: 'a', ended: true, ms: 1000, usage: { ...USED, costUsd: 0.01 } },
      { message: 'b', ended: true, ms: 500, usage: USED },
      { message: 'c', ended: true, ms: 200 },
      { message: 'd', ended: false }
    ])

    expect(total).toEqual({
      turns: 4,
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
