import { describe, expect, it } from 'vitest'
import { readCatalog } from './catalog'

const client = { name: 'aivengers', version: '0' }

describe('readCatalog', () => {
  it('refuses an agent the app does not know', async () => {
    await expect(readCatalog('nobody', client, async () => new Map())).rejects.toThrow(
      'does not know the agent "nobody"'
    )
  })

  it('says so when the CLI of the agent is not installed', async () => {
    await expect(readCatalog('agy', client, async () => new Map())).rejects.toThrow(
      'The "agy" command is not installed.'
    )
  })
})
