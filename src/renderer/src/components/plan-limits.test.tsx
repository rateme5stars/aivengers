import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlanLimits } from './plan-limits'

afterEach(() => {
  vi.useRealTimers()
})

describe('PlanLimits', () => {
  it('shows what is left of each window, and when it starts again', () => {
    vi.useFakeTimers({ now: new Date('2026-12-19T12:00:00Z') })
    render(
      <PlanLimits
        title="Codex"
        usage={{
          plan: 'plus',
          windows: [
            { label: '5 hours', usedPercent: 25, resetsAt: '2026-12-19T13:30:00Z' },
            { label: 'weekly', usedPercent: 0 }
          ]
        }}
      />
    )

    expect(screen.getByText('Plan: plus')).toBeInTheDocument()
    expect(screen.getByText('5 hours')).toBeInTheDocument()
    expect(screen.getByText(/75% left · starts again in 1 h 30 min/)).toBeInTheDocument()
    // A name from the CLI starts with a capital letter.
    expect(screen.getByText('Weekly')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: '5 hours: 75% left' })).toBeInTheDocument()
  })

  it('marks a window nearly used up', () => {
    render(<PlanLimits title="Codex" usage={{ windows: [{ label: 'Week', usedPercent: 95 }] }} />)

    expect(screen.getByText('5% left')).toHaveClass('text-destructive')
  })

  it("gives the CLI's reason when it shows no limits", () => {
    render(<PlanLimits title="Grok" usage={{ windows: [] }} problem="Not here yet." />)

    expect(screen.getByText('Plan limits: not shown. Not here yet.')).toBeInTheDocument()
  })
})
