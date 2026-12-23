import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project, Session, SessionSnapshot } from '@shared/api'
import App from './App'

const SHOP: Project = { name: 'tea-shop', path: '/work/tea-shop' }
const BLOG: Project = { name: 'blog', path: '/work/blog' }

const sessionOf = (project: Project): Session => ({
  id: `session-of-${project.name}`,
  project,
  goal: 'Make it.',
  agents: [],
  startedAt: '2026-12-21T12:00:00Z'
})

// The screens have tests of their own: here each one is a button or two that do what it would.
vi.mock('@/screens/projects-screen', () => ({
  ProjectsScreen: ({
    onOpen,
    onRemoved
  }: {
    onOpen: (project: Project) => void
    onRemoved: (path: string) => void
  }) => (
    <div>
      <button onClick={() => onOpen(SHOP)}>Open tea-shop</button>
      <button onClick={() => onOpen(BLOG)}>Open blog</button>
      <button onClick={() => onRemoved(SHOP.path)}>Remove tea-shop</button>
    </div>
  )
}))
vi.mock('@/screens/project-screen', () => ({
  ProjectScreen: ({
    project,
    onStart
  }: {
    project: Project
    onStart: (session: Session, catalogs: object) => void
  }) => (
    <div>
      <h2>{project.name}</h2>
      <button onClick={() => onStart(sessionOf(project), {})}>Start session</button>
    </div>
  )
}))
vi.mock('@/screens/session-screen', () => ({
  SessionScreen: ({ session, shown }: { session: Session; shown: boolean }) => (
    <p>
      Session of {session.project.name}
      {shown ? ', on screen' : ', behind'}
    </p>
  )
}))

/** Gives the window a snapshot, as the main process would. */
let push: (snapshot: SessionSnapshot) => void
const api = {
  onSnapshot: vi.fn((listener: (snapshot: SessionSnapshot) => void) => {
    push = listener
    return () => {}
  }),
  closeSession: vi.fn(async () => {})
}

beforeEach(() => {
  vi.clearAllMocks()
  window.api = api as unknown as Window['api']
})

const tabs = (): HTMLElement => screen.getByRole('navigation', { name: 'Tabs' })
/** The tab of a project, by its name: what its agents do follows it. */
const tab = (name: string): HTMLElement =>
  within(tabs()).getByRole('button', {
    name: (label) => label === name || label.startsWith(`${name}, `)
  })

/** Opens a project in the tab on screen and starts its session. */
async function start(name: string): Promise<void> {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: `Open ${name}` }))
  await user.click(screen.getByRole('button', { name: 'Start session' }))
}

describe('App', () => {
  it('starts with one tab, on the list of projects, named after the project it opens', async () => {
    render(<App />)

    expect(tab('Projects')).toHaveAttribute('aria-current', 'page')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open tea-shop' }))
    expect(tab('tea-shop')).toHaveAttribute('title', '/work/tea-shop')
    expect(screen.getByRole('heading', { name: 'tea-shop' })).toBeVisible()
  })

  it('runs a session in each tab: the one behind goes on', async () => {
    const user = userEvent.setup()
    render(<App />)
    await start('tea-shop')

    await user.click(screen.getByRole('button', { name: 'New tab' }))
    expect(tab('Projects')).toHaveAttribute('aria-current', 'page')
    await start('blog')

    expect(screen.getByText('Session of blog, on screen')).toBeVisible()
    // Still there, out of sight.
    expect(screen.getByText('Session of tea-shop, behind')).not.toBeVisible()
    await user.click(tab('tea-shop'))
    expect(screen.getByText('Session of tea-shop, on screen')).toBeVisible()
    expect(api.closeSession).not.toHaveBeenCalled()
  })

  it('goes to the tab a project is open in, rather than open it twice', async () => {
    const user = userEvent.setup()
    render(<App />)
    await start('tea-shop')

    await user.click(screen.getByRole('button', { name: 'New tab' }))
    await user.click(screen.getByRole('button', { name: 'Open tea-shop' }))

    // The new tab goes: one tab, one session for the project.
    expect(within(tabs()).getAllByRole('button', { name: /^Close the tab/ })).toHaveLength(1)
    expect(tab('tea-shop')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Session of tea-shop, on screen')).toBeVisible()
  })

  it('shows on the tab of a session behind that its agents work, or ask permission', async () => {
    const user = userEvent.setup()
    render(<App />)
    await start('tea-shop')
    await user.click(screen.getByRole('button', { name: 'New tab' }))

    const view = { activity: [], setting: { model: '', effort: '', mode: '' } }
    act(() =>
      push({
        session: 'session-of-tea-shop',
        version: 1,
        agents: { Planner: { ...view, status: 'working' } }
      })
    )
    expect(tab('tea-shop')).toHaveAccessibleName('tea-shop, agents at work')

    act(() =>
      push({
        session: 'session-of-tea-shop',
        version: 2,
        agents: {
          Planner: {
            ...view,
            status: 'working',
            permissions: [{ id: '1', tool: 'Bash', detail: 'npm test' }]
          }
        }
      })
    )
    expect(tab('tea-shop')).toHaveAccessibleName('tea-shop, an agent asks permission')
  })

  it('closes a tab and the session in it, and always keeps one tab', async () => {
    const user = userEvent.setup()
    render(<App />)
    await start('tea-shop')

    await user.click(screen.getByRole('button', { name: 'Close the tab tea-shop' }))

    expect(api.closeSession).toHaveBeenCalledExactlyOnceWith('session-of-tea-shop')
    expect(tab('Projects')).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByText(/Session of tea-shop/)).not.toBeInTheDocument()
  })

  it('closes the tab of a project removed from the list in another tab', async () => {
    const user = userEvent.setup()
    render(<App />)
    await start('tea-shop')
    await user.click(screen.getByRole('button', { name: 'New tab' }))

    await user.click(screen.getAllByRole('button', { name: 'Remove tea-shop' }).at(-1)!)

    expect(within(tabs()).queryByRole('button', { name: 'tea-shop' })).toBeNull()
    expect(tab('Projects')).toHaveAttribute('aria-current', 'page')
  })
})
