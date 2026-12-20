import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Session } from '@shared/api'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SessionScreen } from './session-screen'

const session: Session = {
  project: { name: 'my-site', path: '/work/my-site' },
  goal: 'A shop that sells tea.\nIn two languages.',
  agents: [
    {
      brand: 'claude',
      name: 'Planner',
      title: 'Claude Code',
      model: 'opus',
      effort: '',
      mode: ''
    }
  ],
  startedAt: '2026-12-19T12:00:00Z'
}

function show(onClose = vi.fn()): void {
  render(
    <TooltipProvider>
      <SessionScreen session={session} onClose={onClose} />
    </TooltipProvider>
  )
}

describe('SessionScreen', () => {
  it('shows the goal as the first message of the user in the discussion', () => {
    show()

    const message = within(screen.getByRole('log', { name: 'Discussion' })).getByRole('listitem')
    expect(message).toHaveTextContent('You')
    expect(message).toHaveTextContent('#1')
    expect(message).toHaveTextContent('A shop that sells tea. In two languages.')
    expect(screen.getByRole('button', { name: 'Discussion' })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })

  it('names the app and the project at the foot of the sidebar', () => {
    show()

    expect(screen.getByRole('button', { name: 'AIvengers: theme' })).toHaveAttribute(
      'title',
      '/work/my-site'
    )
    expect(screen.getByText('my-site')).toBeInTheDocument()
  })

  it('closes the session', async () => {
    const onClose = vi.fn()
    show(onClose)

    await userEvent.setup().click(screen.getByRole('button', { name: 'Close session' }))

    expect(onClose).toHaveBeenCalledOnce()
  })
})
