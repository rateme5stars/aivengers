import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FileDrop } from './file-drop'

/** The field, with the files it holds kept as a form keeps them. */
function Field({ start = [] }: { start?: string[] }): React.JSX.Element {
  const [files, setFiles] = useState(start)
  return (
    <FileDrop who="every agent" files={files} onChange={setFiles}>
      <textarea aria-label="What you want" />
    </FileDrop>
  )
}

/** What the system drops: each file, or folder, with the path the bridge knows it by. */
function dropped(entries: { path: string; folder?: boolean }[]): DataTransfer {
  const items = entries.map(({ path, folder = false }) => {
    const file = new File(['x'], path.slice(path.lastIndexOf('/') + 1))
    paths.set(file, path)
    return {
      kind: 'file',
      getAsFile: () => file,
      webkitGetAsEntry: () => ({ isDirectory: folder })
    }
  })
  return { types: ['Files'], items, dropEffect: 'none' } as unknown as DataTransfer
}

const paths = new Map<File, string>()

beforeEach(() => {
  paths.clear()
  // @ts-expect-error: only what the field uses
  window.api = {
    pickFiles: vi.fn().mockResolvedValue(['/Users/ann/mockup.png', '/Users/ann/spec.pdf']),
    filePathOf: (file: File) => paths.get(file) ?? ''
  }
})

describe('FileDrop', () => {
  it('takes the files the user chooses, once each, and shows each by its name', async () => {
    const user = userEvent.setup()
    render(<Field start={['/Users/ann/mockup.png']} />)

    await user.click(screen.getByRole('button', { name: 'Attach files for every agent…' }))

    const list = screen.getByRole('list', { name: 'Files attached for every agent' })
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['mockup.png', 'spec.pdf'])
    // The whole path shows when pointed at.
    expect(within(list).getByText('spec.pdf').closest('li')).toHaveAttribute(
      'title',
      '/Users/ann/spec.pdf'
    )
  })

  it('takes a file off the list', async () => {
    const user = userEvent.setup()
    render(<Field start={['/Users/ann/mockup.png', '/Users/ann/spec.pdf']} />)

    await user.click(screen.getByRole('button', { name: 'Remove mockup.png' }))

    expect(screen.queryByText('mockup.png')).not.toBeInTheDocument()
    expect(screen.getByText('spec.pdf')).toBeInTheDocument()
  })

  it('takes the files dropped on it, and says why it leaves a folder', () => {
    render(<Field />)
    const field = screen.getByRole('textbox', { name: 'What you want' })

    fireEvent.dragOver(field, { dataTransfer: dropped([]) })
    expect(screen.getByText('Drop to attach for every agent.')).toBeInTheDocument()

    fireEvent.drop(field, {
      dataTransfer: dropped([
        { path: '/Users/ann/a.png' },
        { path: '/Users/ann/designs', folder: true }
      ])
    })

    const list = screen.getByRole('list', { name: 'Files attached for every agent' })
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['a.png'])
    expect(screen.getByRole('status')).toHaveTextContent(
      'Folders are not taken: drop the files in them.'
    )
    expect(screen.getByText('Or drop files, pictures and documents here.')).toBeInTheDocument()
  })
})
