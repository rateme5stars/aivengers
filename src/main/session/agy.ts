import type { AgentSetting } from '../../shared/api'
import type { Located } from '../agents/agents'
import { list, object, text } from '../agents/catalog/collect'
import { JsonLines, type Rpc } from '../agents/json-lines'
import type { Fence } from '../fence/rules'
import type { AgentRoad } from './agent'
import { openAcp, type AcpCli, type AcpWays } from './acp'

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
  async apply({ rpc, id, opened }, change, before) {
    const models = object(opened.models)
    const offered: Offered[] = list(models.availableModels).map((one) => ({
      modelId: text(object(one).modelId) ?? '',
      name: text(object(one).name) ?? ''
    }))
    const current =
      before === undefined
        ? (text(models.currentModelId) ?? '')
        : agyModelId(offered, before.model, before.effort)
    const wanted = change.model === '' ? '' : agyModelId(offered, change.model, change.effort)
    if (wanted !== '' && wanted !== current) {
      await rpc.request('session/set_model', { sessionId: id, modelId: wanted })
    }
    if (change.mode !== '' && change.mode !== (before?.mode ?? '')) {
      await rpc.request('session/set_mode', { sessionId: id, modeId: change.mode })
    }
  }
}

/** Why Antigravity's Auto mode does not run inside the fence on macOS. */
export const AUTO_IN_FENCE =
  "Antigravity's Auto mode runs each command in a sandbox of its own, which cannot start inside the app's fence on macOS. Choose another mode."

/** Whether the Auto mode of Antigravity is refused: inside the fence, on macOS. */
export const autoRefused = (fenced: boolean, platform = process.platform): boolean =>
  fenced && platform === 'darwin'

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
  if (autoRefused(fence !== undefined)) {
    if (setting.mode === 'auto') throw new Error(AUTO_IN_FENCE)
    cli = {
      ...AGY,
      async apply(session, change, before) {
        if (change.mode === 'auto') throw new Error(AUTO_IN_FENCE)
        await AGY.apply(session, change, before)
      }
    }
  }
  return openAcp(connect(located, cwd, fence), cwd, cli, setting, ways)
}
