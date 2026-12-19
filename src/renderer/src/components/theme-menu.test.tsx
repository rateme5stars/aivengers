import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ThemeMenu } from './theme-menu'

async function choose(option: RegExp): Promise<void> {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Theme' }))
  await user.click(await screen.findByRole('menuitemradio', { name: option }))
}

describe('ThemeMenu', () => {
  it('offers system, light and dark, with system selected at first', async () => {
    render(<ThemeMenu />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Theme' }))

    expect(await screen.findByRole('menuitemradio', { name: 'System' })).toBeChecked()
    expect(screen.getByRole('menuitemradio', { name: 'Light' })).not.toBeChecked()
    expect(screen.getByRole('menuitemradio', { name: 'Dark' })).not.toBeChecked()
  })

  it('applies and remembers a pinned theme', async () => {
    render(<ThemeMenu />)
    await choose(/^Dark$/)

    expect(document.documentElement).toHaveClass('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
    expect(localStorage.getItem('color-scheme')).toBe('dark')
  })

  it('forgets the pinned theme when the user returns to system', async () => {
    localStorage.setItem('color-scheme', 'dark')
    render(<ThemeMenu />)
    await choose(/^System$/)

    expect(localStorage.getItem('color-scheme')).toBeNull()
    expect(document.documentElement).not.toHaveClass('dark')
    expect(document.documentElement.style.colorScheme).toBe('light dark')
  })
})
