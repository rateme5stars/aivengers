import type { Session, SessionSnapshot } from '@shared/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'

/** Puts the agents' permission requests to the user, one at a time, in the order of the agents. */
export function PermissionDialog({
  agents,
  snapshot,
  onAnswer
}: {
  agents: Session['agents']
  snapshot: SessionSnapshot
  onAnswer: (agent: string, id: string, allow: boolean) => void
}): React.JSX.Element {
  const pending = agents.flatMap(({ name }) =>
    (snapshot.agents[name]?.permissions ?? []).map((request) => ({ agent: name, request }))
  )
  const first = pending.at(0)

  return (
    <AlertDialog open={first !== undefined}>
      {first !== undefined && (
        // The parts are cells of a grid: without a minimum width of zero, one long word of a
        // command makes its cell, and the buttons with it, wider than the dialog.
        <AlertDialogContent className="*:min-w-0 data-[size=default]:sm:max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{first.agent} asks permission</AlertDialogTitle>
            <AlertDialogDescription className="max-h-32 overflow-y-auto wrap-anywhere">
              {/* A command shows whole below, with its lines: once is enough. */}
              {first.request.command !== undefined
                ? `${first.request.tool} wants to run this command:`
                : `${first.request.tool}: ${first.request.detail}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {first.request.command !== undefined && (
            <pre
              className="max-h-64 overflow-auto rounded-lg bg-muted p-3 text-xs wrap-anywhere whitespace-pre-wrap"
              // Reachable with the keyboard, to scroll a long command.
              tabIndex={0}
              aria-label="The command"
            >
              {first.request.command}
            </pre>
          )}
          {first.request.paths !== undefined && (
            <ul className="text-xs text-muted-foreground">
              {first.request.paths.map((path) => (
                <li key={path} className="wrap-anywhere">
                  {path}
                </li>
              ))}
            </ul>
          )}
          {pending.length > 1 && (
            <p className="text-xs text-muted-foreground">
              {pending.length - 1} more {pending.length === 2 ? 'request waits' : 'requests wait'}.
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => onAnswer(first.agent, first.request.id, false)}>
              Deny
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => onAnswer(first.agent, first.request.id, true)}>
              Allow
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  )
}
