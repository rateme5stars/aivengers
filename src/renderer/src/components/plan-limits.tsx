import type { Usage, UsageWindow } from '@shared/api'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { leftText, LOW_LEFT, titleOf, untilText } from '@/lib/limits'
import { cn } from '@/lib/utils'

/** What is left of a window, in percent: the CLIs say what is used. */
const leftOf = (window: UsageWindow): number => 100 - window.usedPercent

const resetText = (window: UsageWindow): string | undefined => {
  const until = window.resetsAt === undefined ? undefined : untilText(window.resetsAt)
  return until === undefined ? undefined : `starts again ${until}`
}

/** The windows of an agent's plan, one bar each, with the time each starts again. */
export function PlanLimits({
  usage,
  problem,
  title
}: {
  /** Undefined while it is read. */
  usage: Usage | undefined
  /** Why the CLI gave no usage, in its own words. */
  problem?: string
  /** The agent's product name. */
  title: string
}): React.JSX.Element {
  if (usage === undefined) {
    return (
      <div className="flex flex-col gap-2" aria-label={`Reading the plan limits of ${title}`}>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
      </div>
    )
  }
  if (usage.windows.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        Plan limits: not shown. {problem ?? 'Its CLI reports none.'}
      </p>
    )
  }
  return (
    <ul className="flex flex-col gap-2" aria-label={`Plan limits of ${title}`}>
      <li className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
        <span>What is left of your plan</span>
        {usage.plan !== undefined && <span>Plan: {usage.plan}</span>}
      </li>
      {usage.windows.map((window) => {
        const name = titleOf(window.label)
        const left = leftOf(window)
        const reset = resetText(window)
        const low = left < LOW_LEFT
        return (
          <li key={name} className="flex flex-col gap-1 text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{name}</span>
              <span className={cn('text-muted-foreground', low && 'font-medium text-destructive')}>
                {leftText(left)}
                {reset !== undefined && <> · {reset}</>}
              </span>
            </div>
            <Progress
              value={left}
              aria-label={`${name}: ${leftText(left)}`}
              // The bar takes the colour of its agent, where the place gives one.
              className={cn(
                '*:data-[slot=progress-indicator]:bg-[var(--who,var(--primary))]',
                low && '*:data-[slot=progress-indicator]:bg-destructive'
              )}
            />
          </li>
        )
      })}
    </ul>
  )
}
