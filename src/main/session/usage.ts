import type { TurnUsage } from '../../shared/api'

const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

/** A count a CLI gave: a number that is not negative, else 0. */
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0

/** The usage of two parts of a turn, as one. */
export function addUsage(one: TurnUsage | undefined, other: TurnUsage): TurnUsage {
  if (one === undefined) return other
  const cost =
    one.costUsd === undefined && other.costUsd === undefined
      ? undefined
      : (one.costUsd ?? 0) + (other.costUsd ?? 0)
  return {
    input: one.input + other.input,
    output: one.output + other.output,
    cacheRead: one.cacheRead + other.cacheRead,
    cacheWrite: one.cacheWrite + other.cacheWrite,
    ...(cost === undefined ? {} : { costUsd: cost })
  }
}

/** Undefined when the CLI gave no count at all: nothing is known of the turn. */
const known = (usage: TurnUsage): TurnUsage | undefined =>
  usage.input + usage.output + usage.cacheRead + usage.cacheWrite > 0 ? usage : undefined

/** What Claude Code says all its turns cost so far, in US dollars, from a `result` message; 0 when it says nothing. */
export function claudeCostSoFar(result: unknown): number {
  const cost = asObject(result).total_cost_usd
  return typeof cost === 'number' && cost > 0 ? cost : 0
}

/**
 * The tokens of a turn of Claude Code, from the `result` message that ends
 * it. Its input count leaves out what came from a cache or went to one. Its
 * tokens are those of the turn, but its cost is that of every turn of its
 * process so far: `costBefore` is what the turn before said, and the cost
 * of this turn is what was added since.
 */
export function claudeUsage(result: unknown, costBefore = 0): TurnUsage | undefined {
  const usage = asObject(asObject(result).usage)
  const soFar = claudeCostSoFar(result)
  // A count that went down is the count of a new process.
  const cost = soFar >= costBefore ? soFar - costBefore : soFar
  return known({
    input: count(usage.input_tokens),
    output: count(usage.output_tokens),
    cacheRead: count(usage.cache_read_input_tokens),
    cacheWrite: count(usage.cache_creation_input_tokens),
    ...(cost > 0 ? { costUsd: cost } : {})
  })
}

/**
 * The tokens of one request of Codex to its model, from the `last` of a
 * `thread/tokenUsage/updated`: a turn is the sum of its requests. Its input
 * count holds what came from a cache.
 */
export function codexUsage(params: unknown): TurnUsage | undefined {
  const last = asObject(asObject(asObject(params).tokenUsage).last)
  const cached = count(last.cachedInputTokens)
  return known({
    input: Math.max(0, count(last.inputTokens) - cached),
    output: count(last.outputTokens),
    cacheRead: cached,
    cacheWrite: count(last.cacheWriteInputTokens)
  })
}

/**
 * The tokens of a turn of Antigravity, from the answer that ends it. Its
 * input count leaves out what came from a cache.
 */
export function agyUsage(answer: unknown): TurnUsage | undefined {
  const usage = asObject(asObject(answer).usage)
  return known({
    input: count(usage.inputTokens),
    output: count(usage.outputTokens),
    cacheRead: count(usage.cachedReadTokens),
    cacheWrite: count(usage.cachedWriteTokens)
  })
}

/**
 * The tokens of a turn of Grok, from the answer that ends it. Its input
 * count holds what came from a cache.
 */
export function grokUsage(answer: unknown): TurnUsage | undefined {
  const usage = asObject(asObject(asObject(answer)._meta).usage)
  const cached = count(usage.cachedReadTokens)
  return known({
    input: Math.max(0, count(usage.inputTokens) - cached),
    output: count(usage.outputTokens),
    cacheRead: cached,
    cacheWrite: count(usage.cacheCreationTokens)
  })
}
