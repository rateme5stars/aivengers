// Colour scheme: follow the system unless the user pinned light or dark.
// Nothing is stored for "system", so the app keeps following the OS.

export type Theme = 'system' | 'light' | 'dark'

const KEY = 'color-scheme'
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

export function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

export function systemTheme(): 'light' | 'dark' {
  return systemDark.matches ? 'dark' : 'light'
}

/** Applies a theme to the page: shadcn's `.dark` class and the native colour scheme. */
export function applyTheme(theme: Theme): void {
  const resolved = theme === 'system' ? systemTheme() : theme
  const root = document.documentElement
  root.classList.toggle('dark', resolved === 'dark')
  // Keeps scrollbars and form controls in step with the page.
  root.style.colorScheme = theme === 'system' ? 'light dark' : theme
}

export function saveTheme(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, theme)
  } catch {
    // The theme still applies for this run; it is just not remembered.
  }
  applyTheme(theme)
}

/** Calls back when the system preference changes. Returns the unsubscribe function. */
export function onSystemThemeChange(callback: () => void): () => void {
  systemDark.addEventListener('change', callback)
  return () => systemDark.removeEventListener('change', callback)
}
