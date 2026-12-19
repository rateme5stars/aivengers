import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Api, FolderEntry } from '@shared/api'
import { ProjectFiles } from './project-files'

/** The folders of a project, by path from the project folder. */
let tree: Record<string, FolderEntry[]>
let listFolder: ReturnType<typeof vi.fn>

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
  window.api = { listFolder } as unknown as Api
})

describe('ProjectFiles', () => {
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
})
