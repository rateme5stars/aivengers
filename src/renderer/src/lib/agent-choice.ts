import type { AgentCatalog, ModelOption } from '@shared/api'

/** What the user chose for an agent. An empty effort or mode leaves it to the CLI. */
export interface AgentChoice {
  model: string
  effort: string
  mode: string
}

/** The effort to keep when the model changes: the same if the model takes it, else its default. */
export function effortWith(model: ModelOption | undefined, wanted: string): string {
  if (model === undefined) return ''
  if (model.efforts.includes(wanted)) return wanted
  return model.defaultEffort ?? ''
}

/** The first choice for an agent: the CLI's default model with its default effort, and its own mode. */
export function firstChoice(catalog: AgentCatalog): AgentChoice {
  const model = catalog.models.find((one) => one.isDefault) ?? catalog.models[0]
  return { model: model?.id ?? '', effort: model?.defaultEffort ?? '', mode: '' }
}
