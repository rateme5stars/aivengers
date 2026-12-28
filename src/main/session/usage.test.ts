import { describe, expect, it } from 'vitest'
import {
  acpContext,
  addUsage,
  agyUsage,
  claudeContext,
  claudeCostSoFar,
  claudeUsage,
  codexContext,
  codexUsage,
  grokUsage
} from './usage'

// Each answer is as the CLI gave it for a turn of one word, on 28 December 2026.

describe('the tokens a CLI counted for a turn', () => {
  it('reads those of Claude Code, with what the turn cost', () => {
    expect(
      claudeUsage({
        type: 'result',
        usage: {
          input_tokens: 2,
          cache_creation_input_tokens: 18387,
          cache_read_input_tokens: 12023,
          output_tokens: 3
        },
        total_cost_usd: 0.00379933
      })
    ).toEqual({ input: 2, output: 3, cacheRead: 12023, cacheWrite: 18387, costUsd: 0.00379933 })
  })

  it('takes for the cost of a turn of Claude Code what was added since the turn before', () => {
    const result = { usage: { input_tokens: 2, output_tokens: 3 }, total_cost_usd: 0.5 }
    expect(claudeCostSoFar(result)).toBe(0.5)
    expect(claudeUsage(result, 0.25)?.costUsd).toBe(0.25)
    // A new process counts from nothing again.
    expect(claudeUsage(result, 0.75)?.costUsd).toBe(0.5)
    expect(claudeUsage(result, 0.5)?.costUsd).toBeUndefined()
    expect(claudeCostSoFar({})).toBe(0)
  })

  it('reads those of one request of Codex, and takes what came from a cache out of its input', () => {
    expect(
      codexUsage({
        tokenUsage: {
          total: {
            totalTokens: 28541,
            inputTokens: 28531,
            cachedInputTokens: 24875,
            outputTokens: 10
          },
          last: {
            totalTokens: 14282,
            inputTokens: 14277,
            cachedInputTokens: 14251,
            cacheWriteInputTokens: 0,
            outputTokens: 5,
            reasoningOutputTokens: 0
          }
        }
      })
    ).toEqual({ input: 26, output: 5, cacheRead: 14251, cacheWrite: 0 })
  })

  it('reads those of Antigravity, whose input leaves the cache out already', () => {
    expect(
      agyUsage({
        stopReason: 'end_turn',
        usage: {
          inputTokens: 2314,
          outputTokens: 14,
          cachedReadTokens: 12144,
          cachedWriteTokens: 0,
          thoughtTokens: 12,
          totalTokens: 14472
        }
      })
    ).toEqual({ input: 2314, output: 14, cacheRead: 12144, cacheWrite: 0 })
  })

  it('reads those of Grok, and takes what came from a cache out of its input', () => {
    expect(
      grokUsage({
        stopReason: 'end_turn',
        _meta: {
          usage: {
            inputTokens: 22613,
            outputTokens: 23,
            totalTokens: 22636,
            cachedReadTokens: 22400,
            cacheCreationTokens: 0,
            reasoningTokens: 22
          }
        }
      })
    ).toEqual({ input: 213, output: 23, cacheRead: 22400, cacheWrite: 0 })
  })

  it('gives nothing when the CLI counted nothing', () => {
    for (const read of [claudeUsage, codexUsage, agyUsage, grokUsage]) {
      expect(read({})).toBeUndefined()
      expect(read(undefined)).toBeUndefined()
      expect(read({ usage: 'none', _meta: null, tokenUsage: 3 })).toBeUndefined()
    }
  })

  it('adds the parts of a turn, and a cost only when one part has one', () => {
    const part = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 }
    expect(addUsage(undefined, part)).toEqual(part)
    expect(addUsage(part, part)).toEqual({ input: 2, output: 4, cacheRead: 6, cacheWrite: 8 })
    expect(addUsage(part, { ...part, costUsd: 0.5 }).costUsd).toBe(0.5)
    expect(addUsage({ ...part, costUsd: 0.5 }, { ...part, costUsd: 0.25 }).costUsd).toBe(0.75)
  })
})

describe('how many tokens a conversation holds', () => {
  it('reads it from a message of Claude Code itself, not from one of an agent it started', () => {
    const message = {
      type: 'assistant',
      parent_tool_use_id: null,
      message: {
        usage: {
          input_tokens: 4,
          cache_read_input_tokens: 40_000,
          cache_creation_input_tokens: 500,
          output_tokens: 96
        }
      }
    }
    expect(claudeContext(message)).toBe(40_600)
    expect(claudeContext({ ...message, parent_tool_use_id: 'toolu_1' })).toBeUndefined()
    expect(claudeContext({ type: 'user' })).toBeUndefined()
  })

  it('reads it from the last request of Codex', () => {
    expect(
      codexContext({
        tokenUsage: { last: { inputTokens: 14_000, outputTokens: 30, totalTokens: 14_030 } }
      })
    ).toBe(14_030)
    expect(codexContext({ tokenUsage: { last: { inputTokens: 14_000, outputTokens: 30 } } })).toBe(
      14_030
    )
    expect(codexContext({})).toBeUndefined()
  })

  it('reads it from the update of Antigravity and from the one of Grok', () => {
    const update = (given: object, meta?: object): object => ({ update: given, _meta: meta })
    expect(
      acpContext(update({ sessionUpdate: 'usage_update', used: 14_664, size: 1_048_576 }))
    ).toBe(14_664)
    expect(acpContext(update({ sessionUpdate: 'usage_update', used: 0 }))).toBeUndefined()
    // Grok says it beside the update, or in it.
    const commands = { sessionUpdate: 'available_commands_update' }
    expect(acpContext(update(commands, { totalTokens: 22_745 }))).toBe(22_745)
    expect(acpContext(update({ ...commands, _meta: { totalTokens: 22_745 } }))).toBe(22_745)
    expect(acpContext(update(commands, { tools: [] }))).toBeUndefined()
    expect(acpContext(update({ sessionUpdate: 'agent_message_chunk' }))).toBeUndefined()
  })
})
