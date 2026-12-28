import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AgentCatalog } from '@shared/api'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AgentBar } from './agent-bar'

const catalog = (name: string): AgentCatalog => ({
  name,
  models: [],
  modes: [],
  usage: { windows: [] },
  problems: {}
})

function bar(brand: string): void {
  render(
    <TooltipProvider>
      <AgentBar
        brand={brand}
        catalog={catalog(brand)}
        setting={{ model: '', effort: '', mode: '' }}
        sessionId="6a1c0f3e"
        onChange={vi.fn()}
      />
    </TooltipProvider>
  )
}

describe('AgentBar', () => {
  it.each([
    ['claude', 'claude --resume 6a1c0f3e'],
    ['codex', 'codex resume 6a1c0f3e'],
    ['agy', 'agy --resume 6a1c0f3e'],
    ['grok', 'grok --resume 6a1c0f3e']
  ])('shows the id of a conversation of %s, and copies its command', async (brand, command) => {
    const user = userEvent.setup()
    bar(brand)

    expect(screen.getByText('6a1c0f3e')).toBeInTheDocument()
    const copy = screen.getByRole('button', { name: 'Copy the command to resume' })
    await user.hover(copy)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      `Copy “${command}”, to run in the project folder`
    )

    await user.click(copy)
    expect(await navigator.clipboard.readText()).toBe(command)
  })

  it('copies the bare id for a CLI whose command the app does not know', async () => {
    const user = userEvent.setup()
    bar('other')

    await user.click(screen.getByRole('button', { name: 'Copy the session id' }))
    expect(await navigator.clipboard.readText()).toBe('6a1c0f3e')
  })

  it('locks the model and the effort while the agent is in a turn, and not its mode', () => {
    const full: AgentCatalog = {
      ...catalog('claude'),
      models: [{ id: 'opus', label: 'Opus', efforts: ['low', 'high'] }],
      modes: [{ id: 'plan', label: 'plan' }]
    }
    const setting = { model: 'opus', effort: 'low', mode: 'plan' }
    const { rerender } = render(
      <TooltipProvider>
        <AgentBar brand="claude" catalog={full} setting={setting} working onChange={vi.fn()} />
      </TooltipProvider>
    )
    // A turn keeps its model and its effort; its mode can change.
    expect(screen.getByRole('combobox', { name: 'Model' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Effort' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Mode' })).toBeEnabled()

    rerender(
      <TooltipProvider>
        <AgentBar brand="claude" catalog={full} setting={setting} onChange={vi.fn()} />
      </TooltipProvider>
    )
    expect(screen.getAllByRole('combobox')).toHaveLength(3)
    for (const box of screen.getAllByRole('combobox')) expect(box).toBeEnabled()
  })
})
