import { useId, useState } from 'react'
import { Pencil } from 'lucide-react'
import type { AnswerChange, AnswerReview, WhiteboardView } from '@shared/api'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { AskedBy } from '@/components/session/asked-by'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

/** What the user does with the answers of the whiteboard; each settles when it is done. */
export interface WhiteboardEditing {
  /** Why the answers cannot be changed now; undefined when they can. */
  blocked?: string
  /** Hands the changes to the secretary, which checks them before they are written. */
  onReview: (changes: AnswerChange[]) => Promise<void>
  /** Writes the changes that wait as they are, whatever the secretary said. */
  onSaveAnyway: () => Promise<void>
  /** Drops the changes that wait. */
  onDrop: () => Promise<void>
}

const keyOf = (round: number, question: number): string => `${round}:${question}`

/**
 * The whiteboard of the session, as every agent reads it: the goal, and the
 * questions the user answered, round by round. The user can change the
 * answers: the secretary checks the changes for conflicts, and only then are
 * they written and the agents told. Give it a new `key` when `review` changes.
 */
export function WhiteboardPanel({
  board,
  agents,
  review,
  editing
}: {
  board: WhiteboardView
  agents: { name: string; brand: string }[]
  /** The changes that wait for the secretary's check, or for the user. */
  review?: AnswerReview
  /** Without it, the whiteboard is only read. */
  editing?: WhiteboardEditing
}): React.JSX.Element {
  const id = useId()
  const reviewing = review?.reviewing === true
  /** The changes that came back from the secretary: the user goes on with them. */
  const back = review !== undefined && !reviewing
  /** What is written for each answer while the user edits; null when the whiteboard is only read. */
  const [drafts, setDrafts] = useState<Record<string, string> | null>(() =>
    back
      ? Object.fromEntries(
          review.changes.map((one) => [keyOf(one.round, one.question), one.answer])
        )
      : null
  )
  const [busy, setBusy] = useState(false)

  const isEditing = drafts !== null && !reviewing
  const textOf = (round: number, question: number): string =>
    drafts?.[keyOf(round, question)] ?? board.rounds[round][question].answer.trim()
  /** The answers that differ from the whiteboard. */
  const changes: AnswerChange[] = isEditing
    ? board.rounds.flatMap((round, at) =>
        round.flatMap((one, index) => {
          const answer = textOf(at, index).trim()
          return answer === one.answer.trim() ? [] : [{ round: at, question: index, answer }]
        })
      )
    : []
  const hasEmpty = changes.some((one) => one.answer === '')
  /** What waits for the secretary, by the place of its question. */
  const waiting = new Map(
    (reviewing ? review.changes : []).map((one) => [keyOf(one.round, one.question), one.answer])
  )
  const conflicts = new Map(
    (back ? (review.conflicts ?? []) : []).map((one) => [keyOf(one.round, one.question), one])
  )

  /** Runs what the user asked for; what could not be done is told by the screen. */
  function run(work: () => Promise<void>, then: () => void = () => {}): void {
    setBusy(true)
    work()
      .then(then, () => undefined)
      .finally(() => setBusy(false))
  }

  return (
    <section className="min-h-0 flex-1 overflow-y-auto p-4" aria-labelledby={`${id}-title`}>
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 id={`${id}-title`} className="text-base font-semibold">
              Whiteboard
            </h2>
            <p className="text-sm text-muted-foreground">
              What every agent of the session can read. The app writes on it; the agents do not.
            </p>
          </div>
          {editing !== undefined && board.rounds.length > 0 && !isEditing && !reviewing && (
            <div className="flex flex-col items-end gap-1">
              <Button
                type="button"
                variant="outline"
                disabled={editing.blocked !== undefined}
                onClick={() => setDrafts({})}
              >
                <Pencil data-icon="inline-start" />
                Edit answers
              </Button>
              {editing.blocked !== undefined && (
                <p className="text-sm text-muted-foreground">{editing.blocked}</p>
              )}
            </div>
          )}
        </div>

        {reviewing && (
          <Alert>
            <AlertTitle>The secretary is checking your changes</AlertTitle>
            <AlertDescription>
              Nothing is written yet, and no agent is told. If the secretary finds no conflict, the
              changes are written and the agents read the whiteboard again.
            </AlertDescription>
          </Alert>
        )}
        {back && review.conflicts !== undefined && (
          <Alert variant="destructive">
            <AlertTitle>
              The secretary found {review.conflicts.length}{' '}
              {review.conflicts.length === 1 ? 'conflict' : 'conflicts'}
            </AlertTitle>
            <AlertDescription>
              Nothing is written yet. Each conflict shows at its answer below: change what you want,
              then have the secretary check again, or save your changes as they are.
            </AlertDescription>
          </Alert>
        )}
        {back && review.problem !== undefined && (
          <Alert variant="destructive">
            <AlertTitle>The secretary did not check your changes</AlertTitle>
            <AlertDescription>
              <span className="break-words whitespace-pre-wrap">{review.problem}</span>
            </AlertDescription>
          </Alert>
        )}

        <section className="flex flex-col gap-2" aria-labelledby={`${id}-goal`}>
          <h3 id={`${id}-goal`} className="text-sm font-medium">
            Goal
          </h3>
          <p className="rounded-lg border p-3 text-sm break-words whitespace-pre-wrap">
            {board.goal}
          </p>
        </section>

        <section className="flex flex-col gap-3" aria-labelledby={`${id}-answers`}>
          <h3 id={`${id}-answers`} className="text-sm font-medium">
            Questions and answers
          </h3>
          {board.rounds.length === 0 && (
            <p className="text-sm text-muted-foreground">You have answered no question yet.</p>
          )}
          {board.rounds.map((round, at) => (
            <section key={at} className="flex flex-col gap-3" aria-labelledby={`${id}-round-${at}`}>
              <h4 id={`${id}-round-${at}`} className="text-sm text-muted-foreground">
                Round {at + 1}
              </h4>
              <ol className="flex flex-col gap-3" aria-label={`Answers of round ${at + 1}`}>
                {round.map((one, index) => {
                  const key = keyOf(at, index)
                  const conflict = conflicts.get(key)
                  const pending = waiting.get(key)
                  const text = isEditing ? textOf(at, index) : ''
                  const changed = isEditing && text.trim() !== one.answer.trim()
                  return (
                    <li key={index} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                      <p className="flex gap-2 font-medium">
                        <span className="text-muted-foreground">{index + 1}.</span>
                        <span className="break-words whitespace-pre-wrap">{one.question}</span>
                      </p>
                      <AskedBy names={one.askedBy} agents={agents} />
                      {isEditing ? (
                        <>
                          <Textarea
                            aria-label={`Answer of question ${index + 1} of round ${at + 1}`}
                            className="max-h-60"
                            value={text}
                            onChange={(event) =>
                              setDrafts({ ...drafts, [key]: event.target.value })
                            }
                          />
                          {changed && (
                            <p className="break-words whitespace-pre-wrap text-muted-foreground">
                              Before: {one.answer.trim()}
                            </p>
                          )}
                          {conflict !== undefined && (
                            <Alert variant="destructive">
                              <AlertTitle>Conflicts with: {conflict.conflictsWith}</AlertTitle>
                              <AlertDescription className="flex flex-col items-start gap-2">
                                <span className="break-words whitespace-pre-wrap">
                                  {conflict.reason}
                                </span>
                                <span className="break-words whitespace-pre-wrap">
                                  The secretary proposes: {conflict.proposedAnswer}
                                </span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={text.trim() === conflict.proposedAnswer.trim()}
                                  aria-label={`Use the proposed answer for question ${index + 1} of round ${at + 1}`}
                                  onClick={() =>
                                    setDrafts({ ...drafts, [key]: conflict.proposedAnswer })
                                  }
                                >
                                  Use this answer
                                </Button>
                              </AlertDescription>
                            </Alert>
                          )}
                        </>
                      ) : pending !== undefined ? (
                        <>
                          <p className="break-words whitespace-pre-wrap">{pending}</p>
                          <p className="break-words whitespace-pre-wrap text-muted-foreground">
                            Before: {one.answer.trim()}
                          </p>
                          <Badge variant="secondary" className="self-start">
                            Not written yet
                          </Badge>
                        </>
                      ) : (
                        <>
                          {one.answer.trim() === '' ? (
                            <p className="text-muted-foreground italic">You gave no answer.</p>
                          ) : (
                            <p className="break-words whitespace-pre-wrap">{one.answer.trim()}</p>
                          )}
                          {one.changedByUser && one.before !== undefined && (
                            <p className="break-words whitespace-pre-wrap text-muted-foreground">
                              Before: {one.before}
                            </p>
                          )}
                          {(one.decidedBySecretary || one.changedByUser) && (
                            <div className="flex flex-wrap items-center gap-2">
                              {one.decidedBySecretary && (
                                <Badge variant="secondary">Decided by the secretary</Badge>
                              )}
                              {one.changedByUser && (
                                <Badge variant="secondary">Changed by you</Badge>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </li>
                  )
                })}
              </ol>
            </section>
          ))}
        </section>
      </div>

      {isEditing && editing !== undefined && (
        // The panel has a padding of 4: the bar goes down by as much, so nothing shows under it.
        <div className="sticky -bottom-4 mx-auto mt-6 flex max-w-7xl flex-wrap items-center justify-end gap-2 border-t bg-background py-3">
          <p className="mr-auto text-sm text-muted-foreground">
            {changes.length === 0
              ? 'Nothing is changed yet.'
              : `${changes.length} ${changes.length === 1 ? 'answer' : 'answers'} changed.`}
            {hasEmpty && ' An answer cannot be empty.'}
            {changes.length > 0 &&
              !hasEmpty &&
              ' The secretary checks them for conflicts before they are written.'}
            {editing.blocked !== undefined && ` ${editing.blocked}`}
          </p>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => (back ? run(editing.onDrop) : setDrafts(null))}
          >
            Cancel
          </Button>
          {back && (
            <Button
              type="button"
              variant="outline"
              disabled={busy || editing.blocked !== undefined}
              onClick={() => run(editing.onSaveAnyway)}
            >
              Save anyway
            </Button>
          )}
          <Button
            type="button"
            disabled={busy || changes.length === 0 || hasEmpty || editing.blocked !== undefined}
            onClick={() => run(() => editing.onReview(changes))}
          >
            {back ? 'Check again' : 'Save'}
          </Button>
        </div>
      )}
    </section>
  )
}
