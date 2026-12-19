import { useCallback, useEffect, useState } from 'react'
import {
  applyTheme,
  onSystemThemeChange,
  saveTheme,
  storedTheme,
  systemTheme,
  type Theme
} from '@/lib/theme'

export function useTheme(): {
  theme: Theme
  system: 'light' | 'dark'
  setTheme: (theme: Theme) => void
} {
  const [theme, setThemeState] = useState<Theme>(storedTheme)
  const [system, setSystem] = useState(systemTheme)

  // Follow the OS while no theme is pinned.
  useEffect(
    () =>
      onSystemThemeChange(() => {
        setSystem(systemTheme())
        applyTheme(storedTheme())
      }),
    []
  )

  const setTheme = useCallback((next: Theme) => {
    saveTheme(next)
    setThemeState(next)
  }, [])

  return { theme, system, setTheme }
}
