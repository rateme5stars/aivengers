import { describe, expect, it } from 'vitest'
import type { AgentCatalog } from '@shared/api'
import {
  emptyFields,
  filledChoice,
  firstChoice,
  nameProblem,
  nextName,
  type FormAgent
} from './agent-choice'

const CATALOG: AgentCatalog = {
  name: 'claude',
  models: [
    { id: 'opus', label: 'Opus', efforts: ['low', 'high'], isDefault: true },
    { id: 'luna', label: 'Luna', efforts: ['low', 'medium'], defaultEffort: 'medium' },
    { id: 'plain', label: 'Plain', efforts: [] }
  ],
  modes: [{ id: 'plan', label: 'plan' }],
  usage: { windows: [] },
  problems: {}
}

const agent = (id: string, name: string): FormAgent => ({
  id,
  brand: 'claude',
  name,
  catalog: CATALOG,
  choice: { model: '', effort: '', mode: '' },
  context: '',
  files: []
})

describe('firstChoice', () => {
  it('takes only what the CLI says it uses', () => {
    expect(firstChoice(CATALOG)).toEqual({ model: 'opus', effort: '', mode: '' })
    // A CLI that names no default model: the user chooses it.
    const models = CATALOG.models.map((model) => ({ ...model, isDefault: undefined }))
    expect(firstChoice({ ...CATALOG, models })).toEqual({ model: '', effort: '', mode: '' })
    // A default model with a default effort: both are taken.
    const luna = CATALOG.models.map((model) => ({ ...model, isDefault: model.id === 'luna' }))
    expect(firstChoice({ ...CATALOG, models: luna })).toEqual({
      model: 'luna',
      effort: 'medium',
      mode: ''
    })
  })
})

describe('filledChoice', () => {
  it('fills every field: what the CLI uses, else the first value it offers', () => {
    const filled = filledChoice(CATALOG)

    expect(filled).toEqual({ model: 'opus', effort: 'low', mode: 'plan' })
    expect(emptyFields(CATALOG, filled)).toEqual([])
    // No default model: the first one, with its default effort.
    const noDefault = { ...CATALOG, models: CATALOG.models.slice(1) }
    expect(filledChoice(noDefault)).toEqual({ model: 'luna', effort: 'medium', mode: 'plan' })
    // A CLI that offers nothing leaves the fields empty.
    expect(filledChoice({ ...CATALOG, models: [], modes: [] })).toEqual({
      model: '',
      effort: '',
      mode: ''
    })
  })
})

describe('emptyFields', () => {
  it('names each field the CLI offers values for and the user has not chosen', () => {
    expect(emptyFields(CATALOG, { model: '', effort: '', mode: '' })).toEqual([
      'Model',
      'Permission mode'
    ])
    expect(emptyFields(CATALOG, { model: 'opus', effort: '', mode: '' })).toEqual([
      'Effort',
      'Permission mode'
    ])
    expect(emptyFields(CATALOG, { model: 'plain', effort: '', mode: 'plan' })).toEqual([])
    expect(emptyFields(CATALOG, { model: 'opus', effort: 'high', mode: 'plan' })).toEqual([])
  })

  it('needs nothing the CLI does not offer', () => {
    const none: AgentCatalog = { ...CATALOG, models: [], modes: [] }
    expect(emptyFields(none, { model: '', effort: '', mode: '' })).toEqual([])
  })
})

describe('nextName', () => {
  it('numbers the agents of a CLI from 1, taking the first free number', () => {
    expect(nextName([], 'Claude Code')).toBe('Claude Code 1')
    expect(nextName([agent('a', 'Claude Code 1')], 'Claude Code')).toBe('Claude Code 2')
    // The first was removed: its number is free again.
    expect(nextName([agent('b', 'Claude Code 2')], 'Claude Code')).toBe('Claude Code 1')
  })
})

describe('nameProblem', () => {
  it('needs a name, and one that no other agent has, whatever its case', () => {
    const agents = [agent('a', 'Planner'), agent('b', ' planner '), agent('c', '  ')]

    expect(nameProblem(agents, agents[0])).toBe('Another agent has this name.')
    expect(nameProblem(agents, agents[2])).toBe('Give it a name.')
    expect(nameProblem([agents[0]], agents[0])).toBeUndefined()
  })
})
