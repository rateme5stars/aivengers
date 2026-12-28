import type { AgentCatalog, ModelOption } from '@shared/api'

/**
 * What the user chose for an agent. A field is empty while it is not chosen,
 * and stays empty when its CLI offers nothing for it.
 */
export interface AgentChoice {
  model: string
  effort: string
  mode: string
}

/** The effort to keep when the model changes: the same if the model takes it, else its default. */
export function effortForModel(model: ModelOption | undefined, wanted: string): string {
  if (model === undefined) return ''
  if (model.efforts.includes(wanted)) return wanted
  return model.defaultEffort ?? ''
}

/**
 * The first choice for an agent: only what the CLI says it uses, its default
 * model with that model's default effort. The rest waits for the user.
 */
export function firstChoice(catalog: AgentCatalog): AgentChoice {
  const model = catalog.models.find((one) => one.isDefault)
  return { model: model?.id ?? '', effort: model?.defaultEffort ?? '', mode: '' }
}

/**
 * A choice with every field filled, for the agents the app adds by itself
 * while it is developed: what the CLI says it uses, and where it says
 * nothing, the first value it offers.
 */
export function filledChoice(catalog: AgentCatalog): AgentChoice {
  const model = catalog.models.find((one) => one.isDefault) ?? catalog.models.at(0)
  return {
    model: model?.id ?? '',
    effort: model?.defaultEffort ?? model?.efforts.at(0) ?? '',
    mode: catalog.modes.at(0)?.id ?? ''
  }
}

/**
 * While the app is developed (`npm run dev`), the form starts with one agent
 * for each CLI on this computer, every field chosen, so that a session can
 * start at once. The app a user installs starts with no agent.
 */
export const ADDS_AGENTS_BY_ITSELF = import.meta.env.MODE === 'development'

/** The fields of an agent still to choose: those its CLI offers values for. */
export function emptyFields(catalog: AgentCatalog, choice: AgentChoice): string[] {
  const model = catalog.models.find((one) => one.id === choice.model)
  return [
    catalog.models.length > 0 && model === undefined && 'Model',
    model !== undefined && model.efforts.length > 0 && choice.effort === '' && 'Effort',
    catalog.modes.length > 0 && choice.mode === '' && 'Permission mode'
  ].filter((field) => field !== false)
}

/**
 * An agent of the form. Several agents may run on the same CLI, each with
 * its own name and its own model, effort and mode.
 */
export interface FormAgent {
  /** Tells the agents of the form apart while their names change. */
  id: string
  /** The CLI it runs on: "claude", "codex"… */
  brand: string
  /** What the user calls it, in the form and in the room. */
  name: string
  /** What its CLI offers, as the form read it. */
  catalog: AgentCatalog
  choice: AgentChoice
  /** What only this agent is told when the session starts. */
  context: string
  /** The files only this agent gets, where they are on this computer. */
  files: string[]
}

/** The key of a name: names that differ only in case or spaces are the same name. */
const nameKey = (name: string): string => name.trim().toLowerCase()

/** The first name "<title> <number>", from 1, that is none of `taken`: "Claude Code 1", "Claude Code 2"… */
export function nextFreeName(taken: string[], title: string): string {
  const keys = new Set(taken.map(nameKey))
  let number = 1
  while (keys.has(nameKey(`${title} ${number}`))) number += 1
  return `${title} ${number}`
}

/** The first free name "<title> <number>" among the agents of the form. */
export function nextName(agents: FormAgent[], title: string): string {
  return nextFreeName(
    agents.map((agent) => agent.name),
    title
  )
}

/**
 * What is wrong with the name of an agent that comes into a session that
 * runs, or undefined when nothing is: `taken` are the names of every agent
 * that is or was in it.
 */
export function newNameProblem(taken: string[], name: string): string | undefined {
  if (name.trim() === '') return 'Give it a name.'
  if (taken.some((one) => nameKey(one) === nameKey(name))) {
    return 'This name was used in this session: give it another.'
  }
  return undefined
}

/** What is wrong with the name of an agent, or undefined when nothing is. */
export function nameProblem(agents: FormAgent[], agent: FormAgent): string | undefined {
  if (agent.name.trim() === '') return 'Give it a name.'
  const same = agents.filter((other) => nameKey(other.name) === nameKey(agent.name))
  if (same.length > 1) return 'Another agent has this name.'
  return undefined
}
