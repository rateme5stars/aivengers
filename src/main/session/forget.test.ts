import { describe, expect, it, vi } from 'vitest'
import { fakeRpc } from './test/fake-rpc'
import {
  forgetConversation,
  forgetAgy,
  forgetClaude,
  forgetCodex,
  forgetGrok,
  isConversationId
} from './forget'

const LOCATED = { file: '/bin/cli', env: {} }
const ID = '19b82fdf-c1f0-4b19-8b14-ef2f5924bbc0'

describe('isConversationId', () => {
  it('takes the ids the CLIs give, and nothing that could be read as a flag or a path', () => {
    expect(isConversationId(ID)).toBe(true)
    expect(isConversationId('--yes')).toBe(false)
    expect(isConversationId('../x')).toBe(false)
    expect(isConversationId('')).toBe(false)
  })
})

describe('forget', () => {
  it('passes on no id that is not one', async () => {
    await expect(forgetConversation('agy', '--older-than', '/w')).rejects.toThrow('is not the id')
  })

  it('says when the CLI is gone', async () => {
    await expect(forgetConversation('codex', ID, '/w', async () => new Map())).rejects.toThrow(
      'the “codex” command is not installed.'
    )
  })
})

describe('forgetClaude', () => {
  it('deletes the session in the folder of the project; one already gone is fine', async () => {
    const remove = vi.fn(async () => {})
    await forgetClaude(ID, '/work/site', remove)
    expect(remove).toHaveBeenCalledWith(ID, { dir: '/work/site' })

    await forgetClaude(ID, '/w', async () => {
      throw new Error('Session not found')
    })
    await expect(
      forgetClaude(ID, '/w', async () => {
        throw new Error('Permission denied')
      })
    ).rejects.toThrow('Permission denied')
  })
})

describe('forgetAgy', () => {
  it('deletes exactly one conversation, by its id', async () => {
    const run = vi.fn(async () => 'Deleted 1 conversation (2.1 MB)\n')
    await forgetAgy(LOCATED, ID, run)
    expect(run).toHaveBeenCalledWith(LOCATED, ['conversations', 'clean', '--yes', ID])
  })

  it('takes one already gone as done, and anything else as a failure', async () => {
    await forgetAgy(LOCATED, ID, async () => `Error: conversation "${ID}" not found`)
    await expect(forgetAgy(LOCATED, ID, async () => 'Deleted 0 conversations')).rejects.toThrow(
      'Deleted 0 conversations'
    )
  })
})

describe('forgetGrok', () => {
  it('deletes the session, by its id', async () => {
    const run = vi.fn(async () => `Deleted session ${ID}\n`)
    await forgetGrok(LOCATED, ID, run)
    expect(run).toHaveBeenCalledWith(LOCATED, ['sessions', 'delete', ID])
  })

  it('takes one already gone as done, and anything else as a failure', async () => {
    await forgetGrok(LOCATED, ID, async () => `Session '${ID}' not found.\n`)
    await expect(
      forgetGrok(LOCATED, ID, async () => {
        throw new Error('Error: not signed in')
      })
    ).rejects.toThrow('not signed in')
    await expect(forgetGrok(LOCATED, ID, async () => 'Nothing happened\n')).rejects.toThrow(
      'Nothing happened'
    )
  })
})

describe('forgetCodex', () => {
  it('deletes the thread through the app server, and closes it', async () => {
    const rpc = fakeRpc(() => ({}))
    await forgetCodex(LOCATED, ID, () => rpc)

    expect(rpc.calls.map(([method, params]) => [method, params])).toEqual([
      ['initialize', { clientInfo: { name: 'aivengers', version: '1' } }],
      ['thread/delete', { threadId: ID }]
    ])
    expect(rpc.closed()).toBe(true)
  })

  it('takes a thread already gone as done', async () => {
    const rpc = fakeRpc((method) => {
      if (method === 'thread/delete') throw new Error('no rollout found for thread')
      return {}
    })
    await forgetCodex(LOCATED, ID, () => rpc)
    expect(rpc.closed()).toBe(true)
  })
})
