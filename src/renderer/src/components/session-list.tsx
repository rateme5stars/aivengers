import { useId, useState } from 'react'
import { Loader2, Pencil, Trash2 } from 'lucide-react'
import type { SessionInfo } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { agentColor } from '@/lib/agents'

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** The longest name of a session, as the main process keeps it. */
const TITLE_MAX = 80

/** How many agents of each CLI a session has, in the order they come. */
function agentCountByBrand(
  agents: SessionInfo['agents']
): { brand: string; title: string; count: number }[] {
  const brands = new Map<string, { brand: string; title: string; count: number }>()
  for (const { brand, title } of agents) {
    const known = brands.get(brand) ?? { brand, title, count: 0 }
    known.count += 1
    brands.set(brand, known)
  }
  return [...brands.values()]
}

/** The kept sessions of a project: each can be opened again, or deleted. */
export function SessionList({
  sessions,
  busy,
  deleting,
  onOpen,
  onRename,
  onDelete
}: {
  sessions: SessionInfo[]
  /** Something is under way: nothing can be opened or deleted now. */
  busy: boolean
  /** The session being deleted: its agents' CLIs take a few seconds. */
  deleting?: string
  onOpen: (session: string) => void
  /** An empty name goes back to the first line of the session's goal. */
  onRename: (session: string, title: string) => void
  /** Deletes the session, and the conversation each agent has in its own CLI. */
  onDelete: (session: string) => void
}): React.JSX.Element | null {
  /** The session being renamed, and the name as typed. */
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const renameId = useId()
  if (sessions.length === 0) return null

  function submitRename(event: React.FormEvent): void {
    event.preventDefault()
    if (renaming !== null) onRename(renaming, draft)
    setRenaming(null)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sessions</CardTitle>
        <CardDescription>
          Open a session to continue where the agents stopped, or start a new one below. A new
          session leaves these as they are.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y" aria-label="Sessions of this project">
          {sessions.map((session) => (
            <li key={session.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" title={session.title}>
                  {session.title}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  {deleting === session.id ? (
                    <span role="status">Deleting the conversations of its agents…</span>
                  ) : (
                    <time dateTime={session.updatedAt}>
                      {day.format(new Date(session.updatedAt))}
                    </time>
                  )}
                  <span aria-hidden>·</span>
                  <span className="flex items-center gap-2">
                    {agentCountByBrand(session.agents).map(({ brand, title, count }) => (
                      <span
                        key={brand}
                        className="flex items-center gap-0.5"
                        title={`${count} × ${title}`}
                      >
                        <AgentLogo agent={brand} style={{ color: agentColor(brand) }} />
                        <span className="sr-only">{title}</span>
                        <span>×{count}</span>
                      </span>
                    ))}
                  </span>
                </p>
              </div>
              <Button size="sm" disabled={busy} onClick={() => onOpen(session.id)}>
                Open
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled={busy}
                aria-label={`Rename the session ${session.title}`}
                onClick={() => {
                  setDraft(session.title)
                  setRenaming(session.id)
                }}
              >
                <Pencil />
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={busy}
                    aria-label={`Delete the session ${session.title}`}
                  >
                    {deleting === session.id ? (
                      <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden />
                    ) : (
                      <Trash2 />
                    )}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this session?</AlertDialogTitle>
                    <AlertDialogDescription>
                      What the agents were sent and did in it is deleted, and so is the conversation
                      each agent has in its own CLI: it can no longer be resumed in a terminal. This
                      cannot be undone. The files of the project and the other sessions stay.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Keep it</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={() => onDelete(session.id)}>
                      Delete session
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </li>
          ))}
        </ul>
        <Dialog open={renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
          <DialogContent>
            <form className="flex flex-col gap-4" onSubmit={submitRename}>
              <DialogHeader>
                <DialogTitle>Rename the session</DialogTitle>
                <DialogDescription>
                  The name shows in this list. The goal of the session and what the agents did in it
                  stay as they are.
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-2">
                <Label htmlFor={renameId}>Name</Label>
                <Input
                  id={renameId}
                  autoFocus
                  maxLength={TITLE_MAX}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  A session starts with the first line of its goal. Leave it empty to go back to
                  that.
                </p>
              </div>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline">
                    Cancel
                  </Button>
                </DialogClose>
                <Button type="submit">Save</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}
