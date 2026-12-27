import { Plus, SquareTerminal, X } from 'lucide-react'
import type { TerminalInfo } from '@shared/api'
import { TerminalView } from '@/components/session/terminal-view'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * The terminals of the session: a tab for each, as many as the user opens,
 * and under the tabs the one that is chosen. Each is a shell of the user in
 * the project folder; no fence holds it.
 */
export function TerminalPanel({
  session,
  terminals,
  active,
  onChoose,
  onOpen,
  onClose
}: {
  /** The id of the session. */
  session: string
  /** The terminals that are open, the oldest first. */
  terminals: TerminalInfo[]
  /** The id of the terminal on screen; none when no terminal is open. */
  active: string | undefined
  onChoose: (terminal: string) => void
  onOpen: () => void
  onClose: (terminal: string) => void
}): React.JSX.Element {
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Terminals">
      <div className="flex items-center gap-1 border-b bg-muted/60 px-2 py-1.5">
        <div
          role="tablist"
          aria-label="Open terminals"
          className="flex min-w-0 gap-1 overflow-x-auto"
        >
          {terminals.map((terminal) => {
            const on = terminal.id === active
            return (
              <div
                key={terminal.id}
                className={cn(
                  'flex shrink-0 items-center rounded-md border border-transparent text-sm text-muted-foreground',
                  on && 'border-border bg-background text-foreground shadow-xs'
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={on}
                  className="flex h-7 items-center gap-1.5 rounded-md pr-1 pl-2 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                  onClick={() => onChoose(terminal.id)}
                >
                  <SquareTerminal aria-hidden className="size-3.5" />
                  {terminal.title}
                </button>
                <button
                  type="button"
                  aria-label={`Close ${terminal.title}`}
                  title={`Close ${terminal.title}`}
                  className="mr-1 flex size-5 items-center justify-center rounded-sm outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                  onClick={() => onClose(terminal.id)}
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </div>
            )
          })}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          aria-label="New terminal"
          title="New terminal"
          onClick={onOpen}
        >
          <Plus />
        </Button>
      </div>
      {active === undefined ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-sm text-muted-foreground">
          <p>No terminal is open.</p>
          <Button variant="outline" size="sm" onClick={onOpen}>
            <Plus data-icon="inline-start" />
            New terminal
          </Button>
        </div>
      ) : (
        // A terminal of its own for each tab: the one before is taken down with its tab.
        <TerminalView key={active} session={session} terminal={active} />
      )}
    </section>
  )
}
