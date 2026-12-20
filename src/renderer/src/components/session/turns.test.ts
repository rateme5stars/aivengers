import { describe, expect, it } from 'vitest'
import type { Activity } from '@shared/api'
import { turnsOf } from './turns'

const kinds = (list: { entry: Activity }[]): string[] => list.map(({ entry }) => entry.kind)

describe('turnsOf', () => {
  it('splits what was sent, the steps and the last words of a finished turn', () => {
    const [turn] = turnsOf([
      { kind: 'sent', text: 'Hello' },
      { kind: 'text', text: 'Let me look.' },
      { kind: 'tool', tool: 'Read', detail: 'a.ts', toolId: 't1' },
      { kind: 'tool_done', toolId: 't1', failed: false },
      { kind: 'text', text: 'Done.' },
      { kind: 'turn_end' }
    ])

    expect(kinds(turn.sent)).toEqual(['sent'])
    expect(kinds(turn.steps)).toEqual(['text', 'tool'])
    expect(turn.result.map(({ entry }) => entry)).toEqual([{ kind: 'text', text: 'Done.' }])
    expect(kinds(turn.closing)).toEqual(['turn_end'])
    expect(turn.finished).toBe(true)
  })

  it('keeps every word a step while the turn runs: nobody knows yet which are the last', () => {
    const [turn] = turnsOf([
      { kind: 'sent', text: 'Hello' },
      { kind: 'text', text: 'Working on it.' }
    ])

    expect(kinds(turn.steps)).toEqual(['text'])
    expect(turn.result).toEqual([])
    expect(turn.finished).toBe(false)
  })

  it('starts a new turn after each end, and keeps the number of each entry', () => {
    const turns = turnsOf([
      { kind: 'sent', text: 'One' },
      { kind: 'error', text: 'It broke.' },
      { kind: 'turn_end' },
      { kind: 'sent', text: 'Two' }
    ])

    expect(turns).toHaveLength(2)
    expect(kinds(turns[0].closing)).toEqual(['error', 'turn_end'])
    expect(turns[1].sent).toEqual([{ key: 3, entry: { kind: 'sent', text: 'Two' } }])
  })
})
