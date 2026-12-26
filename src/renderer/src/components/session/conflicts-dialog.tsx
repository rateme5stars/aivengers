import { useState } from 'react'
import type { AnswerChange, AnswerReview, WhiteboardView } from '@shared/api'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'

const keyOf = (round: number, question: number): string => `${round}:${question}`

/**
 * Puts the conflicts the secretary found in the user's changes to the
 * whiteboard before the user, wherever they are in the session. The user
 * takes the answers the secretary proposes and has them checked again, goes
 * to the whiteboard to write other ones, or saves the changes as they are.
 * Nothing is written while it shows.
 */
export function ConflictsDialog({
  review,
  board,
  blocked,
  onReview,
  onSaveAnyway,
  onEdit,
  onClose
}: {
  /** The changes that came back with conflicts. */
  review: AnswerReview
  board: WhiteboardView
  /** Why nothing can be sent now; undefined when it can. */
  blocked?: string
  onReview: (changes: AnswerChange[]) => Promise<void>
  onSaveAnyway: () => Promise<void>
  /** Closes the dialog and shows the whiteboard, where every answer can be written. */
  onEdit: () => void
  onClose: () => void
}): React.JSX.Element {
  const conflicts = review.conflicts ?? []
  /** The conflicts whose proposed answer the user takes, by the place of their question. */
  const [used, setUsed] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const pending = new Map(review.changes.map((one) => [keyOf(one.round, one.question), one.answer]))

  /** The changes of the user, with the proposed answers they took in place of their own. */
  function changesWithProposals(): AnswerChange[] {
    const answers = new Map(pending)
    for (const one of conflicts) {
      const key = keyOf(one.round, one.question)
      if (used.has(key)) answers.set(key, one.proposedAnswer)
    }
    return [...answers].flatMap(([key, answer]) => {
      const [round, question] = key.split(':').map(Number)
      // A proposal that takes an answer back to what is written is no change.
      return answer.trim() === board.rounds[round]?.[question]?.answer.trim()
        ? []
        : [{ round, question, answer }]
    })
  }

  /** Runs what the user asked for; what could not be done is told by the screen. */
  function run(work: () => Promise<void>): void {
    setBusy(true)
    work()
      .catch(() => undefined)
      .finally(() => setBusy(false))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col *:min-w-0 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            The secretary found {conflicts.length}{' '}
            {conflicts.length === 1 ? 'conflict' : 'conflicts'}
          </DialogTitle>
          <DialogDescription>
            Your changes to the whiteboard are not written yet, and no agent is told. Take the
            answers the secretary proposes and have it check again, write other answers on the
            whiteboard, or save your changes as they are.
          </DialogDescription>
        </DialogHeader>
        <ol
          className="flex min-h-0 flex-col gap-3 overflow-y-auto text-sm"
          aria-label="Conflicts the secretary found"
          // Reachable with the keyboard, to scroll a long list.
          tabIndex={0}
        >
          {conflicts.map((one) => {
            const key = keyOf(one.round, one.question)
            const answered = board.rounds[one.round]?.[one.question]
            const isUsed = used.has(key)
            return (
              <li key={key} className="flex flex-col gap-2 rounded-lg border p-3">
                <p className="font-medium wrap-anywhere">
                  <span className="text-muted-foreground">
                    Round {one.round + 1}, question {one.question + 1}.{' '}
                  </span>
                  {answered?.question}
                </p>
                <p className="wrap-anywhere whitespace-pre-wrap">
                  <span className="text-muted-foreground">
                    {pending.has(key) ? 'Your new answer: ' : 'The answer: '}
                  </span>
                  {pending.get(key) ?? answered?.answer.trim()}
                </p>
                <p className="wrap-anywhere whitespace-pre-wrap">
                  <span className="text-muted-foreground">Conflicts with: </span>
                  {one.conflictsWith}
                </p>
                <p className="text-destructive wrap-anywhere whitespace-pre-wrap">{one.reason}</p>
                <p className="wrap-anywhere whitespace-pre-wrap">
                  <span className="text-muted-foreground">The secretary proposes: </span>
                  {one.proposedAnswer}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant={isUsed ? 'secondary' : 'outline'}
                  className="self-start"
                  aria-pressed={isUsed}
                  aria-label={`Use the proposed answer for question ${one.question + 1} of round ${one.round + 1}`}
                  onClick={() => {
                    const next = new Set(used)
                    if (isUsed) next.delete(key)
                    else next.add(key)
                    setUsed(next)
                  }}
                >
                  {isUsed ? 'Proposed answer taken' : 'Use this answer'}
                </Button>
              </li>
            )
          })}
        </ol>
        {blocked !== undefined && <p className="text-sm text-muted-foreground">{blocked}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={onEdit}>
            Edit on the whiteboard
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy || blocked !== undefined}
            onClick={() => run(onSaveAnyway)}
          >
            Save anyway
          </Button>
          <Button
            type="button"
            disabled={busy || blocked !== undefined || used.size === 0}
            onClick={() => run(() => onReview(changesWithProposals()))}
          >
            Check again
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
