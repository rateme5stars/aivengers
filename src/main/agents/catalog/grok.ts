import type { ModelOption, Usage } from '../../../shared/api'
import type { Located } from '../agents'
import { flagValues } from '../help-values'
import { JsonLines } from '../json-lines'
import { readHelp, run } from '../run'
import { collect, list, modesOf, object, text, type Catalog } from './collect'

// Grok Build answers its models when an Agent Client Protocol client greets
// it (`initialize`): no session is opened, since one would be kept. Its modes
// come from its help, and its usage from `grok usage --json`.

/** Reads the models Grok lists when greeted, its current one marked as the default. */
export function grokModels(initialize: unknown): ModelOption[] {
  const state = object(object(object(initialize)._meta).modelState)
  const current = text(state.currentModelId)
  const models = list(state.availableModels)
    .map(object)
    .filter((model) => text(model.modelId) !== undefined)
    .map((model) => {
      const id = text(model.modelId)!
      const meta = object(model._meta)
      const defaultEffort = text(meta.reasoningEffort)
      return {
        id,
        label: text(model.name) ?? id,
        ...(text(model.description) ? { description: text(model.description) } : {}),
        efforts: list(meta.reasoningEfforts).flatMap((effort) => text(object(effort).value) ?? []),
        ...(defaultEffort ? { defaultEffort } : {}),
        ...(id === current ? { isDefault: true } : {})
      }
    })
  if (models.length === 0) throw new Error('Grok listed no models.')
  return models
}

/** Reads `grok usage --json`. Grok has not said in what form it answers, so any answer is unknown. */
export function grokUsage(): Usage {
  throw new Error('Grok answered its usage in a form the app does not know.')
}

export async function readGrok(
  located: Located,
  client: { name: string; version: string }
): Promise<Catalog> {
  const agent = JsonLines.start(located, ['agent', 'stdio'], true)
  try {
    const greeting = agent.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: client
    })
    return await collect({
      models: greeting.then(grokModels),
      modes: readHelp(located).then((help) =>
        modesOf(flagValues(help, '--permission-mode'), '--permission-mode')
      ),
      // While Grok cannot answer, the reason is its own words.
      usage: run(located, ['usage', '--json']).then(grokUsage)
    })
  } finally {
    agent.close()
  }
}
