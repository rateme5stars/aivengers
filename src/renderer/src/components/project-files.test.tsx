import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClosedPath, FenceState, FolderEntry } from '@shared/api'
import { ProjectFiles } from './project-files'

/** The folders of a project, by path from the project folder. */
let tree: Record<string, FolderEntry[]>
let listFolder: ReturnType<typeof vi.fn>
let kept: ClosedPath[]
let fence: FenceState
let setClosedPaths: ReturnType<typeof vi.fn>

beforeEach(() => {
  tree = {
    '': [
      { name: 'empty', path: 'empty', dir: true },
      { name: 'src', path: 'src', dir: true },
      { name: 'README.md', path: 'README.md', dir: false }
    ],
    empty: [],
    src: [{ name: 'main.ts', path: 'src/main.ts', dir: false }]
  }
  listFolder = vi.fn(async (_dir: string, path: string) => tree[path] ?? [])
  kept = []
  fence = { enforced: true, platform: 'darwin' }
  setClosedPaths = vi.fn(async (_dir: string, closed: ClosedPath[]) => (kept = closed))
  window.api = {
    listFolder,
    closedPaths: vi.fn(async () => kept),
    setClosedPaths,
    fenceState: vi.fn(async () => fence)
  } as unknown as Window['api']
})

describe('ProjectFiles', () => {
  it('opens the project folder in the file manager of the system, and tells when it cannot', async () => {
    const user = userEvent.setup()
    const showProjectFolder = vi.fn(async () => undefined)
    window.api = { ...window.api, showProjectFolder } as unknown as Window['api']
    const onError = vi.fn()
    render(<ProjectFiles dir="/work/site" onError={onError} />)

    await user.click(await screen.findByRole('button', { name: 'Show in Finder' }))
    expect(showProjectFolder).toHaveBeenCalledWith('/work/site')

    showProjectFolder.mockRejectedValueOnce(new Error('The folder is gone.'))
    await user.click(screen.getByRole('button', { name: 'Show in Finder' }))
    await waitFor(() => expect(onError).toHaveBeenCalledWith('The folder is gone.'))
  })

  it('shows the entries of the project folder', async () => {
    render(<ProjectFiles dir="/work/site" />)

    const list = await screen.findByRole('list', { name: 'The files of the project' })
    expect(within(list).getByText('src')).toBeInTheDocument()
    expect(within(list).getByText('README.md')).toBeInTheDocument()
    expect(listFolder).toHaveBeenCalledWith('/work/site', '')
  })

  it('opens a folder to show what it holds, and closes it again', async () => {
    const user = userEvent.setup()
    render(<ProjectFiles dir="/work/site" />)

    await user.click(await screen.findByRole('button', { name: 'Open the folder src' }))
    expect(await screen.findByText('main.ts')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Close the folder src' }))
    expect(screen.queryByText('main.ts')).not.toBeInTheDocument()
  })

  it('reads a folder only the first time it is opened', async () => {
    const user = userEvent.setup()
    render(<ProjectFiles dir="/work/site" />)

    await user.click(await screen.findByRole('button', { name: 'Open the folder src' }))
    await screen.findByText('main.ts')
    await user.click(screen.getByRole('button', { name: 'Close the folder src' }))
    await user.click(screen.getByRole('button', { name: 'Open the folder src' }))

    expect(screen.getByText('main.ts')).toBeInTheDocument()
    expect(listFolder.mock.calls.filter(([, path]) => path === 'src')).toHaveLength(1)
  })

  it('says when a folder is empty', async () => {
    const user = userEvent.setup()
    render(<ProjectFiles dir="/work/site" />)

    await user.click(await screen.findByRole('button', { name: 'Open the folder empty' }))

    expect(await screen.findByText('Empty')).toBeInTheDocument()
  })

  it('says when the project folder is empty', async () => {
    tree[''] = []
    render(<ProjectFiles dir="/work/site" />)

    expect(await screen.findByText('The project folder is empty.')).toBeInTheDocument()
  })

  describe('closing paths to the agents', () => {
    it('closes a folder with all it holds, and opens it again', async () => {
      const user = userEvent.setup()
      render(<ProjectFiles dir="/work/site" />)

      await user.click(await screen.findByRole('checkbox', { name: 'Close src to the agents' }))
      expect(setClosedPaths).toHaveBeenLastCalledWith('/work/site', [{ path: 'src' }])
      expect(await screen.findByText('1 closed')).toBeInTheDocument()
      expect(screen.getByText('src')).toHaveClass('line-through')

      // What it holds is closed with it, and cannot be ticked on its own.
      await user.click(screen.getByRole('button', { name: 'Open the folder src' }))
      const inside = await screen.findByRole('checkbox', {
        name: 'Close src/main.ts to the agents'
      })
      expect(inside).toBeChecked()
      expect(inside).toBeDisabled()

      await user.click(screen.getByRole('checkbox', { name: 'Close src to the agents' }))
      expect(setClosedPaths).toHaveBeenLastCalledWith('/work/site', [])
      expect(screen.queryByText('1 closed')).not.toBeInTheDocument()
    })

    it('keeps the reason the user gives, and drops the paths inside a folder closed later', async () => {
      kept = [{ path: 'src/main.ts' }]
      const user = userEvent.setup()
      render(<ProjectFiles dir="/work/site" />)

      await user.click(
        await screen.findByRole('checkbox', { name: 'Close README.md to the agents' })
      )
      const why = await screen.findByRole('textbox', { name: 'Why README.md is closed (optional)' })
      await user.type(why, '  drafts only {Enter}')
      expect(setClosedPaths).toHaveBeenLastCalledWith('/work/site', [
        { path: 'src/main.ts' },
        { path: 'README.md', why: 'drafts only' }
      ])

      await user.click(screen.getByRole('checkbox', { name: 'Close src to the agents' }))
      expect(setClosedPaths).toHaveBeenLastCalledWith('/work/site', [
        { path: 'README.md', why: 'drafts only' },
        { path: 'src' }
      ])
    })

    it('shows the paths as they were, and why, when they cannot be kept', async () => {
      setClosedPaths.mockRejectedValueOnce(new Error('The disk is full.'))
      const onError = vi.fn()
      const user = userEvent.setup()
      render(<ProjectFiles dir="/work/site" onError={onError} />)

      await user.click(await screen.findByRole('checkbox', { name: 'Close src to the agents' }))
      await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('The disk is full.'))
      expect(screen.getByRole('checkbox', { name: 'Close src to the agents' })).not.toBeChecked()
    })

    it('says so where nothing holds the agents to the list', async () => {
      fence = { enforced: false, platform: 'linux' }
      render(<ProjectFiles dir="/work/site" />)

      expect(await screen.findByText('Nothing holds the agents to it')).toBeInTheDocument()
      expect(screen.getByText(/no working bubblewrap/)).toBeInTheDocument()
    })
  })
})
