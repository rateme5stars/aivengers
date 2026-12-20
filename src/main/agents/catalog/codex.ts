import type { ModelOption, ModeOption, Usage, UsageWindow } from '../../../shared/api'
import type { Located } from '../agents'
import { JsonLines } from '../json-lines'
import { collect, isoTime, list, number, object, percent, text, type Catalog } from './collect'

// Codex answers through its app server, which other programs drive it with.
// Listing models, permission profiles and limits starts no thread.

/** Reads `model/list`: the models Codex offers, those it hides left out. */
export function codexModels(answer: unknown): ModelOption[] {
  return list(object(answer).data)
    .map(object)
    .filter((model) => text(model.id) !== undefined && model.hidden !== true)
    .map((model) => {
      const defaultEffort = text(model.defaultReasoningEffort)
      return {
        id: text(model.id)!,
        label: text(model.displayName) ?? text(model.id)!,
        ...(text(model.description) ? { description: text(model.description) } : {}),
        efforts: list(model.supportedReasoningEfforts).flatMap(
          (effort) => text(object(effort).reasoningEffort) ?? []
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
  const config = object(object(answer).config)
  const model = text(config.model)
  const effort = text(config.model_reasoning_effort)
  const listed = model !== undefined && models.some((one) => one.id === model)
  return models.map(({ isDefault, ...one }) => ({
    ...one,
    ...(effort !== undefined && one.efforts.includes(effort) ? { defaultEffort: effort } : {}),
    ...((listed ? one.id === model : isDefault) ? { isDefault: true } : {})
  }))
}

/** Reads `permissionProfile/list`: the profiles the user's settings allow. */
export function codexModes(answer: unknown): ModeOption[] {
  return list(object(answer).data)
    .map(object)
    .filter((profile) => text(profile.id) !== undefined && profile.allowed !== false)
    .map((profile) => ({
      id: text(profile.id)!,
      // Built-in profiles start with ":", which is not part of their name.
      label: text(profile.id)!.replace(/^:/, ''),
      ...(text(profile.description) ? { description: text(profile.description) } : {})
    }))
}

const count = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`

/** The name of a window by its length in minutes: "5 hours", "Week", "3 days". */
export function duration(minutes: number): string {
  if (minutes === 7 * 1440) return 'Week'
  if (minutes % 1440 === 0) return count(minutes / 1440, 'day')
  if (minutes % 60 === 0) return count(minutes / 60, 'hour')
  return count(minutes, 'minute')
}

/** Reads `account/rateLimits/read`: each limit and its windows, by how much is used. */
export function codexUsage(answer: unknown): Usage {
  const result = object(answer)
  const byId = Object.values(object(result.rateLimitsByLimitId)).map(object)
  const snapshots = byId.length > 0 ? byId : [object(result.rateLimits)]
  const named = snapshots.length > 1
  const windows: UsageWindow[] = []
  let plan: string | undefined
  for (const snapshot of snapshots) {
    plan ??= text(snapshot.planType)
    for (const one of [snapshot.primary, snapshot.secondary]) {
      const window = object(one)
      const used = number(window.usedPercent)
      if (used === undefined) continue
      const minutes = number(window.windowDurationMins)
      const name = named ? (text(snapshot.limitName) ?? text(snapshot.limitId)) : undefined
      const resetsAt = isoTime(window.resetsAt)
      windows.push({
        label: [name, minutes === undefined ? undefined : duration(minutes)]
          .filter(Boolean)
          .join(' · '),
        usedPercent: percent(used),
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
    const page = object(await server.request('model/list', cursor ? { cursor } : {}))
    models.push(...codexModels(page))
    cursor = text(page.nextCursor)
  } while (cursor !== undefined)
  return models
}

export async function readCodex(
  located: Located,
  client: { name: string; version: string }
): Promise<Catalog> {
  const server = JsonLines.start(located, ['app-server'], false)
  try {
    const ready = server.request('initialize', { clientInfo: client }).then(() => {
      server.notify('initialized')
    })
    return await collect({
      models: ready.then(async () => {
        const models = await allModels(server)
        // Without the settings, the models are still there, with Codex's own defaults.
        const config = await server.request('config/read', {}).catch(() => undefined)
        return codexConfigured(models, config)
      }),
      modes: ready.then(async () => codexModes(await server.request('permissionProfile/list', {}))),
      usage: ready.then(async () =>
        codexUsage(await server.request('account/rateLimits/read', null))
      )
    })
  } finally {
    server.close()
  }
}
