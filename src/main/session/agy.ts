import type { AgentChange, AgentSetting } from '../../shared/api'
import type { Located } from '../agents/agents'
import { asList, asObject, asText } from '../agents/catalog/collect'
import { JsonLines, type Rpc } from '../agents/json-lines'
import type { Fence } from '../fence/rules'
import type { AgentRoad } from './agent'
import { openAcp, type AcpCli, type AcpWays } from './acp'
import { agyUsage } from './usage'

// Antigravity is reached through the Agent Client Protocol, `agy acp`. It
// takes a model and a mode in the conversation; its efforts are models.

/** A model as Antigravity lists it in a session. */
interface Offered {
  modelId: string
  name: string
}

/**
 * The model of Antigravity for a model and an effort. Antigravity lists one
 * model per effort, "Gemini Neon (High)": the one of the same name with the
 * effort asked for is the one.
 */
export function agyModelId(offered: Offered[], model: string, effort: string): string {
  const chosen = offered.find((one) => one.modelId === model)
  if (chosen === undefined || effort === '') return model
  const name = chosen.name.replace(/\s*\([^()]+\)$/, '')
  const wanted = `${name} (${effort})`.toLowerCase()
  return offered.find((one) => one.name.toLowerCase() === wanted)?.modelId ?? model
}

const AGY: AcpCli = {
  title: 'Antigravity',
  readUsage: agyUsage,
  async applySetting({ rpc, id, opened }, change, before) {
    const models = asObject(opened.models)
    const offered: Offered[] = asList(models.availableModels).map((one) => ({
      modelId: asText(asObject(one).modelId) ?? '',
      name: asText(asObject(one).name) ?? ''
    }))
    const current =
      before === undefined
        ? (asText(models.currentModelId) ?? '')
        : agyModelId(offered, before.model, before.effort)
    const wanted = change.model === '' ? '' : agyModelId(offered, change.model, change.effort)
    if (wanted !== '' && wanted !== current) {
      await rpc.sendRequest('session/set_model', { sessionId: id, modelId: wanted })
    }
    if (change.mode !== '' && change.mode !== (before?.mode ?? '')) {
      await rpc.sendRequest('session/set_mode', { sessionId: id, modeId: change.mode })
    }
  }
}

/**
 * Whether the app runs the Auto mode of Antigravity itself: inside the fence,
 * on macOS. There Antigravity's own Auto mode runs each command in a sandbox of
 * its own, which cannot start inside the fence, and every command would fail.
 * So Antigravity runs in accept-edits, and the app says Allow to each thing it
 * asks, as its Auto mode would. The fence and the proxy still hold whatever it
 * runs.
 */
export const appRunsAutoMode = (fenced: boolean, platform = process.platform): boolean =>
  fenced && platform === 'darwin'

/** The mode Antigravity runs in when the app runs its Auto mode. */
const ASKS_FOR_COMMANDS = 'accept-edits'

/** The setting Antigravity is told when the app runs its Auto mode. */
const settingSentToAgy = (change: AgentChange): AgentChange =>
  change.mode === 'auto' ? { ...change, mode: ASKS_FOR_COMMANDS } : change

/**
 * The arguments of `agy acp`. Inside the fence its own sandbox stays off: in
 * its Auto mode Antigravity turns it on, and on macOS a sandbox cannot start
 * inside another, so every command would fail. The setting holds for this
 * process only and is not saved.
 */
export const agyArgs = (fence?: Fence): string[] =>
  fence === undefined
    ? ['acp']
    : ['--settings', JSON.stringify({ enableTerminalSandbox: false }), 'acp']

/** What opening Antigravity needs besides the agent; the tests give their own. */
export interface AgyWays extends AcpWays {
  connect?: (located: Located, cwd: string, fence?: Fence) => Rpc
}

/**
 * Opens Antigravity for one agent, in `cwd`: the user's own agy with the
 * user's settings, as in a terminal, and the model, effort and mode chosen.
 */
export async function openAgy(
  located: Located,
  setting: AgentSetting,
  cwd: string,
  {
    connect = (where, folder, fence) => JsonLines.start(where, agyArgs(fence), true, folder, fence),
    fence,
    ...ways
  }: AgyWays = {}
): Promise<AgentRoad> {
  let cli = AGY
  if (appRunsAutoMode(fence !== undefined)) {
    /** The mode the user chose, which Antigravity may not be told. */
    let mode = ''
    cli = {
      ...AGY,
      async applySetting(session, change, before) {
        await AGY.applySetting(
          session,
          settingSentToAgy(change),
          before && settingSentToAgy(before)
        )
        mode = change.mode
      },
      allows: () => mode === 'auto'
    }
  }
  return openAcp(connect(located, cwd, fence), cwd, cli, setting, ways)
}
