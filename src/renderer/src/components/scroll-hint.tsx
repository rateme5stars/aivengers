import { useEffect, useState } from 'react'
import { ArrowDown } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Points down to something that came out of sight, such as the agent just
 * added below a short window: a button at the foot of the screen, with an
 * arrow, that takes the user there. It shows only while the target is out of
 * sight; `onDone` says it is no longer needed: the user came to the target,
 * by the button or on their own. Give it a new `key` for a new target.
 */
export function ScrollHint({
  target,
  label,
  onDone
}: {
  target: HTMLElement | null
  label: string
  onDone: () => void
}): React.JSX.Element | null {
  /** Whether the target is out of sight; unknown until it is looked at. */
  const [away, setAway] = useState(false)

  useEffect(() => {
    if (target === null) return
    const observer = new IntersectionObserver(
      ([entry]) => (entry.isIntersecting ? onDone() : setAway(true)),
      // In sight when most of it is: a line of its top at the foot of the screen is not enough.
      { threshold: 0.6 }
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [target, onDone])

  if (target === null || !away) return null

  function scrollToTarget(): void {
    if (target === null) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' })
    // Ready to type: its first field to type in, such as the name of the agent.
    target.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true })
    onDone()
  }

  return (
    <Button
      type="button"
      className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full shadow-lg"
      onClick={scrollToTarget}
    >
      <ArrowDown data-icon="inline-start" className="motion-safe:animate-bounce" />
      {label}
    </Button>
  )
}
