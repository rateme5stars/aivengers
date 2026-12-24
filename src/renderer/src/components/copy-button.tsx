import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/**
 * A small button that copies a text. For a moment after it shows a tick, and
 * its hint says "Copied".
 */
export function CopyButton({
  text,
  label,
  hint = label,
  className
}: {
  /** What is copied. */
  text: string
  /** The name of the button, as a screen reader says it. */
  label: string
  /** What the hint says before the text is copied. */
  hint?: string
  className?: string
}): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn('shrink-0', className)}
          aria-label={label}
          onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
        >
          {copied ? <Check /> : <Copy />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{copied ? 'Copied' : hint}</TooltipContent>
    </Tooltip>
  )
}
