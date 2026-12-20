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
  it("starts on the CLI's default model, its default effort and the CLI's own mode", () => {
    render(<Fields catalog={CATALOG} seen={[]} />)

    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent('Astra')
    expect(screen.getByRole('combobox', { name: 'Effort' })).toHaveTextContent('low')
    expect(screen.getByRole('combobox', { name: 'Permission mode' })).toHaveTextContent('Default')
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

  it('has no effort for a model that names none', async () => {
    render(<Fields catalog={CATALOG} seen={[]} />)

    await pick('Model', 'Plain')

    expect(screen.queryByRole('combobox', { name: 'Effort' })).not.toBeInTheDocument()
  })

  it('offers the modes of the CLI after its default', async () => {
    const seen: AgentChoice[] = []
    render(<Fields catalog={CATALOG} seen={seen} />)

    await pick('Permission mode', 'workspace')

    expect(seen.at(-1)?.mode).toBe(':workspace')
  })

  it('offers "Default" for the effort of a model that has no default of its own', () => {
    const claude: AgentCatalog = {
      ...CATALOG,
      models: [{ id: 'opus', label: 'Opus', efforts: ['low', 'high'] }]
    }
    render(<Fields catalog={claude} seen={[]} />)

    expect(screen.getByRole('combobox', { name: 'Effort' })).toHaveTextContent('Default')
  })
})
