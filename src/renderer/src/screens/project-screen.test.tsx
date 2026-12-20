import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Api } from '@shared/api'
import { ProjectScreen } from './project-screen'

const project = { name: 'my-site', path: '/work/my-site' }

beforeEach(() => {
  // The tree of the project's files reads an empty folder; the form finds one agent.
  window.api = {
    listFolder: vi.fn().mockResolvedValue([]),
    agents: vi
      .fn()
      .mockResolvedValue([
        { name: 'claude', title: 'Claude Code', binary: 'claude', available: true }
      ]),
    catalog: vi.fn(() => new Promise(() => {}))
  } as unknown as Api
})

describe('ProjectScreen', () => {
  it('shows the project and the card of a new session, without the form', () => {
    render(<ProjectScreen project={project} onBack={vi.fn()} />)

    expect(screen.getByRole('heading', { name: 'my-site' })).toBeInTheDocument()
    expect(screen.getByText('/work/my-site')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New session' })).toBeInTheDocument()
    expect(screen.getByText('The files of the project')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'What you want' })).not.toBeInTheDocument()
  })

  it('opens the form of a new session from its card', async () => {
    const user = userEvent.setup()
    render(<ProjectScreen project={project} onBack={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'New session' }))

    expect(screen.getByText('Idea')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'What you want' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New session' })).not.toBeInTheDocument()
    expect(screen.queryByText('The files of the project')).not.toBeInTheDocument()
    expect(await screen.findByText('Claude Code')).toBeInTheDocument()
  })

  it('goes back to the project from the form, and keeps what was typed', async () => {
    const user = userEvent.setup()
    render(<ProjectScreen project={project} onBack={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'New session' }))
    await user.type(screen.getByRole('textbox', { name: 'What you want' }), 'A shop')

    await user.click(screen.getByRole('button', { name: 'Back to the project' }))
    expect(screen.getByRole('button', { name: 'New session' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New session' }))
    expect(screen.getByRole('textbox', { name: 'What you want' })).toHaveValue('A shop')
  })

  it('goes back to the projects from the project', async () => {
    const onBack = vi.fn()
    render(<ProjectScreen project={project} onBack={onBack} />)

    await userEvent.setup().click(screen.getByRole('button', { name: 'Back to projects' }))

    expect(onBack).toHaveBeenCalledOnce()
  })
})
