import { getSessionInfo } from '@anthropic-ai/claude-agent-sdk'
import { execFile } from 'child_process'
import { mkdtemp, readdir, realpath, rm, writeFile } from 'fs/promises'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import { promisify } from 'util'
import { describe, expect, it } from 'vitest'
import type { Activity, AgentSetting, TurnUsage } from '../../shared/api'
import { locateAgents, type Located } from '../agents/agents'
import { runCli } from '../agents/run'
import { openAgy } from './agy'
import { openClaude } from './claude'
import { openCodex } from './codex'
import { forgetConversation } from './forget'
import { openGrok } from './grok'
import type { AgentRoad, Listener } from './agent'
import { addUsage } from './usage'

// Runs the user's real CLIs, one short turn each on a cheap setting, then
// deletes the conversation it made: it uses a little of each plan, so it
// runs only when asked, with
//   AIVENGERS_LIVE=1 npx vitest run --project main roads.live
// Grok's turns are the shortest: its plan runs out fast.

type Open = (
  located: NonNullable<
    Awaited<ReturnType<typeof locateAgents>> extends Map<string, infer L> ? L : never
  >,
  setting: AgentSetting,
  cwd: string,
  listen: Listener,
  resume?: string
) => AgentRoad | Promise<AgentRoad>

const ROADS: [string, Omit<AgentSetting, 'brand' | 'name'>, Open][] = [
  [
    'claude',
    { model: 'haiku', effort: 'low', mode: '' },
    (located, setting, cwd, listen, resume) =>
      openClaude(located, setting, cwd, { listen, ...(resume ? { resume } : {}) })
  ],
  [
    'codex',
    { model: '', effort: 'low', mode: ':read-only' },
    (located, setting, cwd, listen, resume) =>
      openCodex(located, setting, cwd, { listen, ...(resume ? { resume } : {}) })
  ],
  [
    'agy',
    { model: 'gemini-4-neon-high', effort: 'low', mode: '' },
    (located, setting, cwd, listen, resume) =>
      openAgy(located, setting, cwd, { listen, ...(resume ? { resume } : {}) })
  ]
]

/** Whether the CLI keeps a conversation by this id: what `--resume <id>` would open. */
async function kept(brand: string, located: Located, id: string, folder: string): Promise<boolean> {
  if (brand === 'claude') return (await getSessionInfo(id, { dir: folder })) !== undefined
  // Without a limit, agy lists only the biggest twenty.
  if (brand === 'agy') {
    return (await runCli(located, ['conversations', 'list', '--limit', '0'])).includes(id)
  }
  // Grok lists the sessions of the folder it runs in.
  if (brand === 'grok') {
    const where = { cwd: folder, env: located.env }
    return (await promisify(execFile)(located.file, ['sessions', 'list'], where)).stdout.includes(
      id
    )
  }
  // Codex keeps each thread in a file named with its id, in a folder of its day.
  const files = await readdir(join(homedir(), '.codex', 'sessions'), { recursive: true })
  return files.some((file) => file.endsWith(`${id}.jsonl`))
}

describe.skipIf(!process.env.AIVENGERS_LIVE)('the road to each CLI, for real', () => {
  for (const [brand, setting, open] of ROADS) {
    it(`${brand}: reads a file, names its conversation, goes on with it when opened again, and the conversation is deleted`, async () => {
      const located = (await locateAgents()).get(brand)
      if (located === undefined) throw new Error(`${brand} is not installed.`)
      const folder = await realpath(await mkdtemp(join(tmpdir(), 'aivengers-live-')))
      await writeFile(join(folder, 'note.txt'), 'The secret word is lantern.\n')
      const heard: Activity[] = []
      let conversation: string | undefined
      const counted: TurnUsage[] = []
      const held: number[] = []
      const listen: Listener = {
        activity: (activity) => heard.push(activity),
        usage: (usage) => counted.push(usage),
        setting: () => {},
        context: (tokens) => held.push(tokens),
        session: (id) => (conversation = id),
        // Nobody to ask: the turn reads a file only, which needs no permission.
        ask: async () => false
      }
      let agent = await open(located, { brand, name: 'Live', ...setting }, folder, listen)
      try {
        const answer = await agent.sendMessage(
          'Read the file note.txt in this folder, then reply with the secret word only.'
        )
        console.log(`${brand} answered: ${answer}`)
        console.log(`${brand} on the way: ${JSON.stringify(heard).slice(0, 600)}`)
        expect(answer.toLowerCase()).toContain('lantern')
        expect(heard.some((activity) => activity.kind === 'tool')).toBe(true)
        // The CLI counted the tokens of the turn: some were read, some were written.
        console.log(`${brand} counted: ${JSON.stringify(counted)}`)
        // The CLI said how many tokens its conversation holds.
        console.log(`${brand} holds: ${JSON.stringify(held)}`)
        expect(held.at(-1)).toBeGreaterThan(0)
        const used = counted.reduce<TurnUsage | undefined>(
          (sum, one) => addUsage(sum, one),
          undefined
        )
        expect(used!.input + used!.cacheRead + used!.cacheWrite).toBeGreaterThan(0)
        expect(used!.output).toBeGreaterThan(0)
        expect(conversation).toMatch(/^[0-9a-f-]{20,}$/)
        expect(await kept(brand, located, conversation!, folder)).toBe(true)

        // Closed, then opened again with the id: the agent remembers, and the id stays.
        agent.closeCli()
        const first = conversation!
        agent = await open(located, { brand, name: 'Live', ...setting }, folder, listen, first)
        const again = await agent.sendMessage(
          'What was the secret word in the file you read before? Reply with it only, without reading anything.'
        )
        console.log(
          `${brand} answered again: ${again}; id ${first === conversation ? 'kept' : 'changed'}`
        )
        expect(again.toLowerCase()).toContain('lantern')
        expect(conversation).toBe(first)
      } finally {
        agent.closeCli()
        if (conversation !== undefined) await forgetConversation(brand, conversation, folder)
        await rm(folder, { recursive: true, force: true })
      }
      expect(await kept(brand, located, conversation!, folder)).toBe(false)
    }, 180_000)
  }

  // A Grok plan may be used up while the rest still works: its turns are
  // then checked only when it answers.
  it('grok: says hi, goes on with its conversation when opened again, and the conversation is deleted', async () => {
    const located = (await locateAgents()).get('grok')
    if (located === undefined) throw new Error('grok is not installed.')
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'aivengers-live-')))
    // A mode its background service takes: the app passes it as Grok names it.
    const setting: AgentSetting = {
      brand: 'grok',
      name: 'Live',
      model: '',
      effort: '',
      mode: 'acceptEdits'
    }
    let conversation: string | undefined
    const listen: Listener = {
      activity: () => {},
      usage: () => {},
      setting: () => {},
      context: () => {},
      session: (id) => (conversation = id),
      ask: async () => false
    }
    const ask = async (agent: AgentRoad, message: string): Promise<string | undefined> => {
      try {
        const answer = await agent.sendMessage(message)
        console.log(`grok answered: ${answer}`)
        return answer
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        if (!/402|credits|subscription/i.test(reason)) throw error
        console.log(`grok has no plan left, so its turn is not checked: ${reason.slice(0, 160)}`)
        return undefined
      }
    }
    let agent = await openGrok(located, setting, folder, { listen })
    try {
      const answer = await ask(agent, 'Hi. Reply with one short line.')
      if (answer !== undefined) expect(answer.trim()).not.toBe('')
      expect(conversation).toMatch(/^[0-9a-f-]{20,}$/)
      expect(await kept('grok', located, conversation!, folder)).toBe(true)

      agent.closeCli()
      const first = conversation!
      agent = await openGrok(located, setting, folder, { listen, resume: first })
      expect(conversation).toBe(first)
      await expect(agent.changeSetting({ ...setting, mode: 'plan' })).rejects.toThrow(
        'only in a new session'
      )
      if (answer !== undefined) {
        const again = await ask(
          agent,
          'What was the first word of my first message? Reply with that word only.'
        )
        expect(again?.toLowerCase()).toContain('hi')
      }
    } finally {
      agent.closeCli()
      if (conversation !== undefined) await forgetConversation('grok', conversation, folder)
    }
    // Grok lists the sessions of a folder from inside it: the folder goes last.
    expect(await kept('grok', located, conversation!, folder)).toBe(false)
    await rm(folder, { recursive: true, force: true })
  }, 180_000)
})
