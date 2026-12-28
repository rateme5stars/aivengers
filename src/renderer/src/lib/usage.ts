import type { Activity, TurnUsage } from '@shared/api'

/** One turn of an agent, for the count of what it used. */
export interface UsedTurn {
  /** The message that started it. */
  message: string
  /** Whether it has ended. */
  ended: boolean
  /** How long it ran, when the app measured it. */
  ms?: number
  /** The tokens its CLI counted for it, when it counted. */
  usage?: TurnUsage
}

/** The turns of an agent, the oldest first, from all it was sent and did. */
export function usedTurns(activity: Activity[]): UsedTurn[] {
  const turns: UsedTurn[] = []
  let open: UsedTurn | undefined
  for (const entry of activity) {
    if (entry.kind === 'sent') {
      open = { message: entry.text, ended: false }
      turns.push(open)
    } else if (entry.kind === 'turn_end' && open !== undefined) {
      open.ended = true
      if (entry.ms !== undefined) open.ms = entry.ms
      if (entry.usage !== undefined) open.usage = entry.usage
      open = undefined
    }
  }
  return turns
}

/** All the tokens of a turn: what was read, from a cache or not, what went to a cache, what was written. */
export const totalTokens = (usage: TurnUsage): number =>
  usage.input + usage.output + usage.cacheRead + usage.cacheWrite

/** What several turns used together. */
export interface UsedTotal {
  turns: number
  /** How long they ran together; only the turns the app measured. */
  ms: number
  usage: TurnUsage
  /** Turns that ended with no count of tokens: the total leaves them out. */
  uncounted: number
}

export function sumTurns(turns: UsedTurn[]): UsedTotal {
  const total: UsedTotal = {
    turns: turns.length,
    ms: 0,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    uncounted: 0
  }
  for (const turn of turns) {
    total.ms += turn.ms ?? 0
    if (turn.usage === undefined) {
      if (turn.ended) total.uncounted += 1
      continue
    }
    total.usage.input += turn.usage.input
    total.usage.output += turn.usage.output
    total.usage.cacheRead += turn.usage.cacheRead
    total.usage.cacheWrite += turn.usage.cacheWrite
    if (turn.usage.costUsd !== undefined) {
      total.usage.costUsd = (total.usage.costUsd ?? 0) + turn.usage.costUsd
    }
  }
  return total
}

/** A time a turn ran, as a person reads it: "0.8s", "42s", "3m 05s", "1h 02m". */
export function formatDuration(ms: number): string {
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

/** A count of tokens, with its thousands apart: "14,254". */
export const formatTokens = (count: number): string => count.toLocaleString('en-US')

/** A cost in US dollars: "$0.0038", "$1.25". */
export const formatCost = (usd: number): string => `$${usd < 1 ? usd.toFixed(4) : usd.toFixed(2)}`
