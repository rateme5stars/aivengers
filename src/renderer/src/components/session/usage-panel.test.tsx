import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Activity, RoomAgent, SessionSnapshot } from '@shared/api'
import { UsagePanel } from './usage-panel'

const agent: RoomAgent = {
  brand: 'claude',
  name: 'Builder',
  title: 'Claude Code',
  model: 'm',
  effort: '',
  mode: '',
  presence: 'present'
}

const snapshotOf = (turns: number): SessionSnapshot => ({
  session: 's',
  version: 1,
  agents: {
    Builder: {
      status: 'waiting',
      setting: { model: 'm', effort: '', mode: '' },
      activity: Array.from({ length: turns }, (_, index): Activity[] => [
        { kind: 'sent', text: `Message ${index + 1}` },
        { kind: 'tool', tool: 'Read', detail: 'a.ts', toolId: `t${index}` },
        { kind: 'tool_done', toolId: `t${index}`, failed: index === 48 },
        {
          kind: 'turn_end',
          ms: 1000,
          context: 1000 + index,
          ...(index === 49 ? { failed: true as const } : {})
        }
      ]).flat()
    }
  }
})

describe('UsagePanel', () => {
  it('draws the newest turns of an agent first, and older ones as the scroll nears them', async () => {
    render(<UsagePanel agents={[agent]} snapshot={snapshotOf(50)} />)
    const table = within(screen.getByRole('table', { name: 'Usage' }))

    await userEvent.setup().click(table.getByRole('button', { name: 'Turns of Builder' }))

    expect(table.getByText('50. Message 50')).toBeInTheDocument()
    expect(table.getByText('31. Message 31')).toBeInTheDocument()
    expect(table.queryByText('30. Message 30')).toBeNull()

    fireEvent.scroll(table.getByText('50. Message 50').closest('div')!, {
      target: { scrollTop: 0 }
    })

    expect(table.getByText('11. Message 11')).toBeInTheDocument()
    expect(table.queryByText('10. Message 10')).toBeNull()
  })

  it('counts the turns that failed and tells how many tokens the conversation holds', async () => {
    render(<UsagePanel agents={[agent]} snapshot={snapshotOf(50)} />)
    const table = within(screen.getByRole('table', { name: 'Usage' }))
    const cells = (row: HTMLElement): string[] =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent ?? '')

    // The context of the agent is the one of its newest turn.
    expect(cells(table.getAllByRole('row')[1]!).slice(0, 5)).toEqual([
      'Builder',
      '50',
      '1',
      '50s',
      '1,049'
    ])

    await userEvent.setup().click(table.getByRole('button', { name: 'Turns of Builder' }))

    expect(cells(table.getByText('50. Message 50').closest('tr')!).slice(0, 4)).toEqual([
      '50. Message 50',
      '',
      'failed',
      '1.0s'
    ])
    expect(cells(table.getByText('49. Message 49').closest('tr')!).slice(2, 5)).toEqual([
      '',
      '1.0s',
      '1,048'
    ])
  })
})
