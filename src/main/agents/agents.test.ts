import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listAgents } from './agents'
import type { Place } from './find'

let home: string

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'aivengers-agents-')))
})

afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

async function install(folder: string, name: string): Promise<void> {
  await mkdir(join(home, folder), { recursive: true })
  await writeFile(join(home, folder, name), '#!/bin/sh\n')
  await chmod(join(home, folder, name), 0o755)
}

/** Which agents are found, by name. */
async function found(place: Place, terminalPath?: string): Promise<string[]> {
  const agents = await listAgents(place, async () => terminalPath)
  return agents.filter((agent) => agent.available).map((agent) => agent.name)
}

// The app's own PATH holds no folder of the test: what is found comes from the test home.
const place = (): Place => ({ platform: 'darwin', home, env: { PATH: '/nowhere' } })

describe('listAgents', () => {
  it('lists the four agents the app knows', async () => {
    const agents = await listAgents(place(), async () => undefined)

    expect(agents.map((agent) => agent.title)).toEqual([
      'Claude Code',
      'Antigravity',
      'Codex',
      'Grok'
    ])
  })

  it("finds a CLI in a folder only the terminal's PATH has", async () => {
    await install('custom', 'agy')

    expect(await found(place(), join(home, 'custom'))).toContain('agy')
  })

  it('finds a CLI in the folder of its installer, even when no PATH has it', async () => {
    await install('.local/bin', 'claude')
    await install('.grok/bin', 'grok')

    expect(await found(place())).toEqual(expect.arrayContaining(['claude', 'grok']))
  })

  it("finds a CLI on the app's own PATH, when the terminal does not answer", async () => {
    await install('tools', 'agy')

    expect(await found({ ...place(), env: { PATH: join(home, 'tools') } })).toContain('agy')
  })
})
