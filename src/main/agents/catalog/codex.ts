import type { ModelOption, ModeOption, Usage, UsageWindow } from '../../../shared/api'
import type { Located } from '../agents'
import { JsonLines } from '../json-lines'
import {
  collectCatalogParts,
  isoTime,
  asList,
  asNumber,
  asObject,
  clampPercent,
  asText,
  type Catalog
} from './collect'

// Codex answers through its app server, which other programs drive it with.
// Listing models, permission profiles and limits starts no thread.

/** Reads `model/list`: the models Codex offers, those it hides left out. */
export function codexModels(answer: unknown): ModelOption[] {
  return asList(asObject(answer).data)
    .map(asObject)
    .filter((model) => asText(model.id) !== undefined && model.hidden !== true)
    .map((model) => {
      const defaultEffort = asText(model.defaultReasoningEffort)
      return {
        id: asText(model.id)!,
        label: asText(model.displayName) ?? asText(model.id)!,
        ...(asText(model.description) ? { description: asText(model.description) } : {}),
        efforts: asList(model.supportedReasoningEfforts).flatMap(
          (effort) => asText(asObject(effort).reasoningEffort) ?? []
        ),
        ...(defaultEffort ? { defaultEffort } : {}),
        ...(model.isDefault === true ? { isDefault: true } : {})
      }
    })
}

/**
 * Puts on the models what the user's settings choose, as `config/read` gives
 * them: their model is the default, and their effort goes with every model
 * that takes it. What the settings leave out stays as `model/list` has it.
 */
export function codexConfigured(models: ModelOption[], answer: unknown): ModelOption[] {
  const config = asObject(asObject(answer).config)
  const model = asText(config.model)
  const effort = asText(config.model_reasoning_effort)
  const listed = model !== undefined && models.some((one) => one.id === model)
  return models.map(({ isDefault, ...one }) => ({
    ...one,
    ...(effort !== undefined && one.efforts.includes(effort) ? { defaultEffort: effort } : {}),
    ...((listed ? one.id === model : isDefault) ? { isDefault: true } : {})
  }))
}

/** Reads `permissionProfile/list`: the profiles the user's settings allow. */
export function codexModes(answer: unknown): ModeOption[] {
  return asList(asObject(answer).data)
    .map(asObject)
    .filter((profile) => asText(profile.id) !== undefined && profile.allowed !== false)
    .map((profile) => ({
      id: asText(profile.id)!,
      // Built-in profiles start with ":", which is not part of their name.
      label: asText(profile.id)!.replace(/^:/, ''),
      ...(asText(profile.description) ? { description: asText(profile.description) } : {})
    }))
}

const countWithUnit = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`

/** The name of a window by its length in minutes: "5 hours", "Week", "3 days". */
export function windowName(minutes: number): string {
  if (minutes === 7 * 1440) return 'Week'
  if (minutes % 1440 === 0) return countWithUnit(minutes / 1440, 'day')
  if (minutes % 60 === 0) return countWithUnit(minutes / 60, 'hour')
  return countWithUnit(minutes, 'minute')
}

/** Reads `account/rateLimits/read`: each limit and its windows, by how much is used. */
export function codexUsage(answer: unknown): Usage {
  const result = asObject(answer)
  const byId = Object.values(asObject(result.rateLimitsByLimitId)).map(asObject)
  const snapshots = byId.length > 0 ? byId : [asObject(result.rateLimits)]
  const named = snapshots.length > 1
  const windows: UsageWindow[] = []
  let plan: string | undefined
  for (const snapshot of snapshots) {
    plan ??= asText(snapshot.planType)
    for (const one of [snapshot.primary, snapshot.secondary]) {
      const window = asObject(one)
      const used = asNumber(window.usedPercent)
      if (used === undefined) continue
      const minutes = asNumber(window.windowDurationMins)
      const name = named ? (asText(snapshot.limitName) ?? asText(snapshot.limitId)) : undefined
      const resetsAt = isoTime(window.resetsAt)
      windows.push({
        label: [name, minutes === undefined ? undefined : windowName(minutes)]
          .filter(Boolean)
          .join(' · '),
        usedPercent: clampPercent(used),
        ...(resetsAt ? { resetsAt } : {})
      })
    }
  }
  if (windows.length === 0) throw new Error('Codex gave no limits the app can read.')
  return { ...(plan ? { plan } : {}), windows }
}

/** Every model, page by page. */
async function allModels(server: JsonLines): Promise<ModelOption[]> {
  const models: ModelOption[] = []
  let cursor: string | undefined
  do {
    const page = asObject(await server.sendRequest('model/list', cursor ? { cursor } : {}))
    models.push(...codexModels(page))
    cursor = asText(page.nextCursor)
  } while (cursor !== undefined)
  return models
}

export async function readCodex(
  located: Located,
  client: { name: string; version: string }
): Promise<Catalog> {
  const server = JsonLines.start(located, ['app-server'], false)
  try {
    const ready = server.sendRequest('initialize', { clientInfo: client }).then(() => {
      server.sendNotification('initialized')
    })
    return await collectCatalogParts({
      models: ready.then(async () => {
        const models = await allModels(server)
        // Without the settings, the models are still there, with Codex's own defaults.
        const config = await server.sendRequest('config/read', {}).catch(() => undefined)
        return codexConfigured(models, config)
      }),
      modes: ready.then(async () =>
        codexModes(await server.sendRequest('permissionProfile/list', {}))
      ),
      usage: ready.then(async () =>
        codexUsage(await server.sendRequest('account/rateLimits/read', null))
      )
    })
  } finally {
    server.closeConnection()
  }
}
