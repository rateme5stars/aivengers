import { useEffect, useLayoutEffect, useRef } from 'react'

/** How close to the end counts as "at the end", in pixels. */
const SLACK = 48

/**
 * Keeps a scrolling list at its end while content arrives, unless the user
 * scrolled up to read. `content` is any value that changes when the list grows.
 */
export function useStickToBottom<T extends HTMLElement>(
  content: unknown
): [ref: React.RefObject<T | null>, onScroll: () => void] {
  const ref = useRef<T>(null)
  const atEnd = useRef(true)

  useLayoutEffect(() => {
    const element = ref.current
    if (element !== null && atEnd.current) element.scrollTop = element.scrollHeight
  }, [content])

  // What comes late, such as a picture that has just been read, makes the list
  // taller with no change of `content`. The list stays at its end then too.
  useEffect(() => {
    const element = ref.current
    if (element === null) return
    const stick = (): void => {
      if (atEnd.current) element.scrollTop = element.scrollHeight
    }
    const observer = new MutationObserver(stick)
    observer.observe(element, { childList: true, subtree: true })
    // A picture has its size only when it has loaded.
    element.addEventListener('load', stick, true)
    return () => {
      observer.disconnect()
      element.removeEventListener('load', stick, true)
    }
  }, [])

  const onScroll = (): void => {
    const element = ref.current
    if (element === null) return
    atEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight < SLACK
  }
  return [ref, onScroll]
}
