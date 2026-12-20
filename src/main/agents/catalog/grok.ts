import type { ModelOption, Usage } from '../../../shared/api'
import type { Located } from '../agents'
import { flagValues } from '../help-values'
import { JsonLines } from '../json-lines'
import { readHelp, run } from '../run'
import {
  collect,
  isoTime,
  list,
  modesOf,
  number,
  object,
  percent,
  text,
  type Catalog
} from './collect'

// Grok Build lists its models with `grok models`, its modes in its help and
// its plan's limit with `grok usage --json`; none of them opens a session.
// When an Agent Client Protocol client greets it (`initialize`), it may also
// name its models and their efforts: Grok's background service does not.

/**
 * Reads `grok models`: the ids under "Available models:", one a line, the
 * default marked "*" or "(default)". What Grok said of a model when greeted,
 * its name and its efforts, joins it.
 */
export function grokModels(listing: string, initialize?: unknown): ModelOption[] {
  const told = new Map(
    list(object(object(object(initialize)._meta).modelState).availableModels)
      .map(object)
      .flatMap((model) => (text(model.modelId) ? [[text(model.modelId)!, model] as const] : []))
  )
  const lines = listing.split('\n').map((line) => line.trim())
  // Without a sign-in, Grok still lists a model: the reason it gives is what counts.
  const unsigned = lines.find((line) => /\bnot (authenticated|signed in|logged in)\b/i.test(line))
  if (unsigned !== undefined) throw new Error(unsigned)
  const start = lines.indexOf('Available models:')
  const models: ModelOption[] = []
  for (const line of start < 0 ? [] : lines.slice(start + 1)) {
    const match = /^(\*\s+)?([^\s(]+)(.*)$/.exec(line)
    if (match === null) continue
    const [, star, id, rest] = match
    const model = told.get(id) ?? {}
    const meta = object(model._meta)
    const defaultEffort = text(meta.reasoningEffort)
    models.push({
      id,
      label: text(model.name) ?? id,
      ...(text(model.description) ? { description: text(model.description) } : {}),
      efforts: list(meta.reasoningEfforts).flatMap((effort) => text(object(effort).value) ?? []),
      ...(defaultEffort ? { defaultEffort } : {}),
      ...(star !== undefined || rest.includes('(default)') ? { isDefault: true } : {})
    })
  }
  if (models.length === 0) throw new Error('`grok models` listed no models.')
  return models
}

/** The name of a period as the other limits are named: "weekly" is "Week". */
const PERIODS: Record<string, string> = { daily: 'Day', weekly: 'Week', monthly: 'Month' }

/** Reads `grok usage --json`: the plan's limit over its period, by how much is used. */
export function grokUsage(output: string): Usage {
  const data = object(JSON.parse(output))
  const used = number(data.usedPercent)
  if (data.status !== 'ok' || used === undefined) {
    throw new Error('`grok usage` gave no limit the app can read.')
  }
  const plan = text(data.plan)
  const resetsAt = isoTime(data.resetsAt)
  return {
    ...(plan ? { plan } : {}),
    windows: [
      {
        label: PERIODS[text(data.period) ?? ''] ?? text(data.period) ?? 'Limit',
        usedPercent: percent(used),
        ...(resetsAt ? { resetsAt } : {})
      }
    ]
  }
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
      models: Promise.all([run(located, ['models']), greeting.catch(() => undefined)]).then(
        ([listing, hello]) => grokModels(listing, hello)
      ),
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
