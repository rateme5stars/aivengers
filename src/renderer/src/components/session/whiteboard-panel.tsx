import { useId, useState } from 'react'
import { Pencil } from 'lucide-react'
import type { WhiteboardView } from '@shared/api'
import { Badge } from '@/components/ui/badge'
import { AskedBy } from '@/components/session/asked-by'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

/**
 * The whiteboard of the session, as every agent reads it: the goal, and the
 * questions the user answered, round by round. The user can change an answer
 * that is on it: every agent is then told to read it again.
 */
export function WhiteboardPanel({
  board,
  agents,
  onChangeAnswer,
  agentsWork = false
}: {
  board: WhiteboardView
  agents: { name: string; brand: string }[]
  /**
   * Changes an answer, by the places of its round and of its question, from
   * 0; settles when it is done. Without it, the whiteboard is only read.
   */
  onChangeAnswer?: (round: number, question: number, answer: string) => Promise<void>
  /** While an agent is in a turn: an answer cannot be changed then. */
  agentsWork?: boolean
}): React.JSX.Element {
  const id = useId()
  /** The answer the user is changing, and what is written for it so far; null when none. */
  const [editing, setEditing] = useState<{ round: number; place: number; text: string } | null>(
    null
  )
  const [saving, setSaving] = useState(false)

  /** Sends the changed answer; the field stays open when it could not go. */
  function saveAnswer(): void {
    if (editing === null || onChangeAnswer === undefined) return
    setSaving(true)
    onChangeAnswer(editing.round, editing.place, editing.text)
      .then(
        () => setEditing(null),
        () => undefined
      )
      .finally(() => setSaving(false))
  }
  return (
    <section className="min-h-0 flex-1 overflow-y-auto p-4" aria-labelledby={`${id}-title`}>
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h2 id={`${id}-title`} className="text-base font-semibold">
            Whiteboard
          </h2>
          <p className="text-sm text-muted-foreground">
            What every agent of the session can read. The app writes on it; the agents do not.
          </p>
        </div>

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
                {round.map((one, index) => (
                  <li key={index} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                    <p className="flex gap-2 font-medium">
                      <span className="text-muted-foreground">{index + 1}.</span>
                      <span className="break-words whitespace-pre-wrap">{one.question}</span>
                    </p>
                    <AskedBy names={one.askedBy} agents={agents} />
                    {editing?.round === at && editing.place === index ? (
                      <form
                        className="flex flex-col gap-2"
                        aria-label={`Change the answer of question ${index + 1}`}
                        onSubmit={(event) => {
                          event.preventDefault()
                          if (!saving) saveAnswer()
                        }}
                      >
                        <Textarea
                          aria-label="New answer"
                          className="max-h-60"
                          autoFocus
                          value={editing.text}
                          onChange={(event) => setEditing({ ...editing, text: event.target.value })}
                        />
                        <p className="text-muted-foreground">
                          The whiteboard keeps the answer as it was, and every agent is told to read
                          it again.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="submit"
                            size="sm"
                            disabled={
                              saving ||
                              editing.text.trim() === '' ||
                              editing.text.trim() === one.answer.trim()
                            }
                          >
                            Save and tell the agents
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={saving}
                            onClick={() => setEditing(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </form>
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
                        <div className="flex flex-wrap items-center gap-2">
                          {one.decidedBySecretary && (
                            <Badge variant="secondary">Decided by the secretary</Badge>
                          )}
                          {one.changedByUser && <Badge variant="secondary">Changed by you</Badge>}
                          {onChangeAnswer !== undefined && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={agentsWork || editing !== null}
                              title={
                                agentsWork
                                  ? 'Wait until every agent has ended its turn.'
                                  : undefined
                              }
                              aria-label={`Change the answer of question ${index + 1} of round ${at + 1}`}
                              onClick={() =>
                                setEditing({ round: at, place: index, text: one.answer.trim() })
                              }
                            >
                              <Pencil data-icon="inline-start" />
                              Change
                            </Button>
                          )}
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </section>
      </div>
    </section>
  )
}
