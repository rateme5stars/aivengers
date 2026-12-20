import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { AgentCatalog } from '@shared/api'
import { firstChoice, type AgentChoice } from '@/lib/agent-choice'
import { AgentFields } from './agent-fields'

const CATALOG: AgentCatalog = {
  name: 'codex',
  models: [
    {
      id: 'astra',
      label: 'Astra',
      efforts: ['low', 'high', 'max'],
      defaultEffort: 'low',
      isDefault: true
    },
    { id: 'luna', label: 'Luna', efforts: ['low', 'medium'], defaultEffort: 'medium' },
    { id: 'opus', label: 'Opus', efforts: ['low', 'high'] },
    { id: 'plain', label: 'Plain', efforts: [] }
  ],
  modes: [
    { id: ':read-only', label: 'read-only' },
    { id: ':workspace', label: 'workspace' }
  ],
  usage: { windows: [] },
  problems: {}
}

/** The fields with their own state, and the last choice made. */
function Fields({
  catalog,
  seen
}: {
  catalog: AgentCatalog
  seen: AgentChoice[]
}): React.JSX.Element {
  const [choice, setChoice] = useState(firstChoice(catalog))
  return (
    <AgentFields
      catalog={catalog}
      value={choice}
      onChange={(next) => {
        seen.push(next)
        setChoice(next)
      }}
    />
  )
}

async function pick(field: string, option: string): Promise<void> {
  const user = userEvent.setup()
  await user.click(screen.getByRole('combobox', { name: field }))
  await user.click(await screen.findByRole('option', { name: option }))
}

describe('AgentFields', () => {
  it("shows the CLI's default model and effort, and leaves the mode to choose", () => {
    render(<Fields catalog={CATALOG} seen={[]} />)

    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent('Astra')
    expect(screen.getByRole('combobox', { name: 'Effort' })).toHaveTextContent('low')
    expect(screen.getByRole('combobox', { name: 'Permission mode' })).toHaveTextContent('Choose…')
  })

  it('offers only the values of the CLI, with no "Default"', async () => {
    const user = userEvent.setup()
    render(<Fields catalog={CATALOG} seen={[]} />)

    await user.click(screen.getByRole('combobox', { name: 'Permission mode' }))

    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'read-only',
      'workspace'
    ])
  })

  it('keeps the effort when the next model takes it, and takes its default when not', async () => {
    const seen: AgentChoice[] = []
    render(<Fields catalog={CATALOG} seen={seen} />)

    await pick('Model', 'Luna')
    expect(seen.at(-1)).toEqual({ model: 'luna', effort: 'low', mode: '' })

    await pick('Effort', 'medium')
    await pick('Model', 'Astra')
    expect(seen.at(-1)).toEqual({ model: 'astra', effort: 'low', mode: '' })
  })

  it('leaves the effort to choose for a model with no default effort', async () => {
    const seen: AgentChoice[] = []
    render(<Fields catalog={CATALOG} seen={seen} />)

    await pick('Model', 'Plain')
    await pick('Model', 'Opus')

    expect(seen.at(-1)).toEqual({ model: 'opus', effort: '', mode: '' })
    expect(screen.getByRole('combobox', { name: 'Effort' })).toHaveTextContent('Choose…')
  })

  it('has no effort for a model that names none', async () => {
    render(<Fields catalog={CATALOG} seen={[]} />)

    await pick('Model', 'Plain')

    expect(screen.queryByRole('combobox', { name: 'Effort' })).not.toBeInTheDocument()
  })

  it('leaves the model to choose for a CLI that names no default, and locks its effort until then', async () => {
    const seen: AgentChoice[] = []
    const models = CATALOG.models.map((model) => ({ ...model, isDefault: undefined }))
    render(<Fields catalog={{ ...CATALOG, models }} seen={seen} />)

    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent('Choose…')
    // The effort is there, locked: its list comes with the model.
    const effort = screen.getByRole('combobox', { name: 'Effort' })
    expect(effort).toBeDisabled()
    expect(effort).toHaveTextContent('Choose a model first')

    await pick('Model', 'Luna')
    expect(seen.at(-1)).toEqual({ model: 'luna', effort: 'medium', mode: '' })
    expect(screen.getByRole('combobox', { name: 'Effort' })).toBeEnabled()
    expect(screen.getByRole('combobox', { name: 'Effort' })).toHaveTextContent('medium')
  })

  it('sets the mode chosen', async () => {
    const seen: AgentChoice[] = []
    render(<Fields catalog={CATALOG} seen={seen} />)

    await pick('Permission mode', 'workspace')

    expect(seen.at(-1)?.mode).toBe(':workspace')
  })
})
