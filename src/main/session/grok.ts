import type { AgentSetting } from '../../shared/api'
import type { Located } from '../agents/agents'
import { list, object, text } from '../agents/catalog/collect'
import { JsonLines, type Rpc } from '../agents/json-lines'
import type { Fence } from '../fence/rules'
import type { AgentRoad } from './agent'
import { openAcp, type AcpCli, type AcpWays } from './acp'

// Grok Build is reached through the Agent Client Protocol, `grok agent
// stdio`. Its permission mode is a flag of the command, given before
// `agent`: the one the catalog read from `--permission-mode` in its help.
// Its model and effort change in the conversation, as options of it.

/** The option of the conversation in this category, as Grok listed it. */
function option(opened: Record<string, unknown>, category: string): Record<string, unknown> {
  return (
    list(opened.configOptions)
      .map(object)
      .find((one) => one.category === category) ?? {}
  )
}

const GROK: AcpCli = {
  title: 'Grok',
  async apply({ rpc, id, opened }, change, before) {
    if (before !== undefined && change.mode !== before.mode) {
      throw new Error('Grok takes another mode only in a new session.')
    }
    const model = text(object(opened.models).currentModelId) ?? ''
    if (change.model !== '' && change.model !== (before?.model ?? model)) {
      await rpc.request('session/set_model', { sessionId: id, modelId: change.model })
    }
    const effort = option(opened, 'thought_level')
    if (change.effort !== '' && change.effort !== (before?.effort ?? text(effort.currentValue))) {
      const configId = text(effort.id)
      if (configId === undefined) throw new Error('Grok offers no effort in this conversation.')
      await rpc.request('session/set_config_option', {
        sessionId: id,
        configId,
        value: change.effort
      })
    }
  }
}

/** What opening Grok needs besides the agent; the tests give their own. */
export interface GrokWays extends AcpWays {
  connect?: (located: Located, cwd: string, mode: string, fence?: Fence) => Rpc
}

/**
 * The arguments of `grok` that start its agent in a permission mode. Inside
 * the fence its own sandbox stays off, for on macOS a sandbox cannot start
 * inside another; and the agent is its own, not one shared by a leader that
 * runs outside the fence.
 */
export const grokArgs = (mode: string, fence?: Fence): string[] => [
  ...(fence === undefined ? [] : ['--sandbox', 'disabled']),
  ...(mode === '' ? [] : ['--permission-mode', mode]),
  'agent',
  ...(fence === undefined ? [] : ['--no-leader']),
  'stdio'
]

/**
 * Opens Grok for one agent, in `cwd`: the user's own grok with the user's
 * settings, as in a terminal, and the model, effort and mode chosen.
 */
export async function openGrok(
  located: Located,
  setting: AgentSetting,
  cwd: string,
  {
    connect = (where, folder, mode, fence) =>
      JsonLines.start(where, grokArgs(mode, fence), true, folder, fence),
    fence,
    ...ways
  }: GrokWays = {}
): Promise<AgentRoad> {
  return openAcp(connect(located, cwd, setting.mode, fence), cwd, GROK, setting, ways)
}
