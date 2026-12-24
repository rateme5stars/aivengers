import type { AgentCatalog, CatalogPart, ModelOption, ModeOption, Usage } from '../../../shared/api'

export type Json = Record<string, unknown>

export const asObject = (value: unknown): Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {}
export const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
export const asText = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined
export const asNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

/** A percentage between 0 and 100, to one decimal. */
export const clampPercent = (value: number): number =>
  Math.round(Math.min(100, Math.max(0, value)) * 10) / 10

/** A time as ISO text, from ISO text or from seconds since 1970. */
export function isoTime(value: unknown): string | undefined {
  const date =
    typeof value === 'number' ? new Date(value * 1000) : new Date(asText(value) ?? Number.NaN)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

/** What the CLI of an agent offers, before it is named. */
export type Catalog = Omit<AgentCatalog, 'name'>

/**
 * Waits for the three parts of a catalog, read at once. A part that fails
 * stays empty and gives its reason; the others are kept.
 */
export async function collectCatalogParts(parts: {
  models: Promise<ModelOption[]>
  modes: Promise<ModeOption[]>
  usage: Promise<Usage>
}): Promise<Catalog> {
  const [models, modes, usage] = await Promise.allSettled([parts.models, parts.modes, parts.usage])
  const problems: Partial<Record<CatalogPart, string>> = {}
  const reason = (part: CatalogPart, result: PromiseRejectedResult): void => {
    problems[part] = result.reason instanceof Error ? result.reason.message : String(result.reason)
  }
  if (models.status === 'rejected') reason('models', models)
  if (modes.status === 'rejected') reason('modes', modes)
  if (usage.status === 'rejected') reason('usage', usage)
  return {
    models: models.status === 'fulfilled' ? models.value : [],
    modes: modes.status === 'fulfilled' ? modes.value : [],
    usage: usage.status === 'fulfilled' ? usage.value : { windows: [] },
    problems
  }
}

/** The modes a flag of the CLI takes, as its help lists them; each is named by its id. */
export function modesFromFlag(values: string[], flag: string): ModeOption[] {
  if (values.length === 0) throw new Error(`The help of the CLI lists no values for ${flag}.`)
  return values.map((id) => ({ id, label: id }))
}
