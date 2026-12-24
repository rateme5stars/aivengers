import { useSyncExternalStore } from 'react'

const MOBILE_BREAKPOINT = 768
const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

function subscribeToWidth(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

/** Reports whether the window is too narrow for a sidebar next to the content. */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribeToWidth, () => window.innerWidth < MOBILE_BREAKPOINT)
}
