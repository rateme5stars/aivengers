import type { AgentCatalog } from '../../../shared/api'
import { AGENTS, locateAgents, type Located } from '../agents'
import { readAgy } from './agy'
import { readClaude } from './claude'
import { readCodex } from './codex'
import { readGrok } from './grok'
import type { Catalog } from './collect'

/** Who asks: Codex and Grok want to know the program that talks to them. */
export interface Client {
  name: string
  version: string
}

const READERS: Record<string, (located: Located, client: Client) => Promise<Catalog>> = {
  claude: (located) => readClaude(located),
  agy: (located) => readAgy(located),
  codex: readCodex,
  grok: readGrok
}

/**
 * What the CLI of an agent offers, read from the CLI itself each time: its
 * models, its modes and the usage of the plan.
 */
export async function readCatalog(
  name: string,
  client: Client,
  locate: () => Promise<Map<string, Located | undefined>> = () => locateAgents()
): Promise<AgentCatalog> {
  const agent = AGENTS.find((one) => one.name === name)
  const reader = READERS[name]
  if (agent === undefined || reader === undefined) {
    throw new Error(`The app does not know the agent "${name}".`)
  }
  const located = (await locate()).get(name)
  if (located === undefined) throw new Error(`The "${agent.binary}" command is not installed.`)
  return { name, ...(await reader(located, client)) }
}
