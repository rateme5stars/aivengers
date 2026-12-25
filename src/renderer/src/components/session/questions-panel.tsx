import { useId, useRef } from 'react'
import { ArrowDown, Check, Gavel, LoaderCircle, SendHorizontal } from 'lucide-react'
import type { QuestionsList, SecretaryDecision } from '@shared/api'
import { AskedBy } from '@/components/session/asked-by'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

/**
 * The questions the agents ask the user, one round at a time: each with who
 * asked it, and a field for the answer. The answers go to every agent at once.
 */
export function QuestionsPanel({
  round,
  questions,
  status,
  agents,
  answers,
  onChange,
  onSend,
  sending,
  onDecide
}: {
  /** The number of the round the questions are of. */
  round: number
  questions: QuestionsList
  /** Where the round is, shown above the questions. */
  status: React.ReactNode
  /** The agents of the session: a name tells its CLI, for the colour and the logo. */
  agents: { name: string; brand: string }[]
  /** What the user wrote so far, one for each question. */
  answers: string[]
  onChange: (answers: string[]) => void
  onSend: () => void
  /** While the answers are on their way. */
  sending: boolean
  /**
   * Leaves questions to the secretary, by their place in the list: one, or
   * all that have no answer at once. Absent in a session without a secretary.
   */
  onDecide?: (places: number[]) => void
}): React.JSX.Element {
  const id = useId()
  const count = questions.questions.length
  /** Puts an answer in its place, the others as they are. */
  const setAnswer = (index: number, answer: string): void =>
    onChange(questions.questions.map((_, at) => (at === index ? answer : (answers[at] ?? ''))))
  const answered = answers.filter((answer) => answer.trim() !== '').length
  const deciding = questions.deciding ?? []
  const busy = deciding.length > 0
  /** The questions without an answer, by their place: the ones one click leaves to the secretary. */
  const unanswered = questions.questions.flatMap((_, index) =>
    (answers[index] ?? '').trim() === '' ? [index] : []
  )
  /** The decision of the secretary that stands as the answer of a question; undefined once the user changed it. */
  const decidedAt = (index: number): SecretaryDecision | undefined => {
    const decision = questions.decisions?.[index]
    return decision !== undefined && (answers[index] ?? '').trim() === decision.answer
      ? decision
      : undefined
  }
  /** The box of each question, by its place in the list. */
  const boxes = useRef(new Map<number, HTMLLIElement>())
  /** The question the user was last taken to: the next one is looked for after it. */
  const lastShown = useRef(-1)

  /**
   * Takes the user to the next question without an answer, after the one
   * shown last and round again from the top: its box comes into sight, and
   * its field takes the keys.
   */
  function showNextUnanswered(): void {
    const isEmpty = (index: number): boolean => (answers[index] ?? '').trim() === ''
    const order = questions.questions.map((_, step) => (lastShown.current + 1 + step) % count)
    const next = order.find(isEmpty)
    if (next === undefined) return
    lastShown.current = next
    const box = boxes.current.get(next)
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    box?.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
    // The field takes the keys without a jump of its own: the box is already on its way.
    box?.querySelector('textarea')?.focus({ preventScroll: true })
  }

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      aria-labelledby={`${id}-title`}
      onSubmit={(event) => {
        event.preventDefault()
        if (!sending && !busy && answered === count) onSend()
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto flex max-w-7xl flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id={`${id}-title`} className="text-base font-semibold">
              Questions for you
            </h2>
            <p className="text-sm text-muted-foreground">
              Round {round}: {count === 1 ? '1 question' : `${count} questions`}. Your answers go on
              the whiteboard word for word, and every agent reads them.
            </p>
          </div>
          {status}
          {questions.problem !== undefined && (
            <Alert variant="destructive">
              <AlertTitle>The questions are not merged</AlertTitle>
              <AlertDescription>
                {questions.problem} Here is every question as it was asked.
              </AlertDescription>
            </Alert>
          )}
          {questions.decideProblem !== undefined && (
            <Alert variant="destructive">
              <AlertTitle>The secretary decided nothing</AlertTitle>
              <AlertDescription>{questions.decideProblem}</AlertDescription>
            </Alert>
          )}
          <ol className="flex flex-col gap-3" aria-label="Questions of the agents">
            {questions.questions.map((question, index) => (
              <li
                key={index}
                ref={(box) => {
                  if (box === null) boxes.current.delete(index)
                  else boxes.current.set(index, box)
                }}
                className="flex flex-col gap-3 rounded-lg border p-3"
              >
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`${id}-${index}`} className="items-start text-sm leading-normal">
                    <span className="text-muted-foreground">{index + 1}.</span>
                    <span className="break-words whitespace-pre-wrap">{question.text}</span>
                  </Label>
                  <AskedBy names={question.askedBy} agents={agents} />
                </div>
                {question.suggestedAnswers !== undefined && (
                  <ul className="flex flex-wrap gap-2" aria-label="Suggested answers">
                    {question.suggestedAnswers.map((suggested) => {
                      const picked = (answers[index] ?? '').trim() === suggested
                      return (
                        <li key={suggested} className="max-w-full">
                          {/* A click writes it in the field, where the user can still change it. */}
                          <Button
                            type="button"
                            variant={picked ? 'default' : 'outline'}
                            size="sm"
                            className="h-auto max-w-full py-1.5 text-left whitespace-normal"
                            aria-pressed={picked}
                            onClick={() => setAnswer(index, picked ? '' : suggested)}
                          >
                            {/* Told apart by more than colour: the one picked has a tick. */}
                            {picked && <Check data-icon="inline-start" />}
                            {suggested}
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                )}
                {onDecide !== undefined && (
                  <div className="flex flex-wrap items-center gap-2">
                    {deciding.includes(index) ? (
                      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                        <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" />
                        The secretary is deciding…
                      </p>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => onDecide([index])}
                      >
                        <Gavel data-icon="inline-start" />
                        Let the secretary decide
                      </Button>
                    )}
                    {decidedAt(index) !== undefined && (
                      <>
                        <Badge variant="secondary">Decided by the secretary</Badge>
                        <p className="text-sm text-muted-foreground">
                          Why: {decidedAt(index)!.reason}
                        </p>
                      </>
                    )}
                  </div>
                )}
                <Textarea
                  id={`${id}-${index}`}
                  className="max-h-60"
                  value={answers[index] ?? ''}
                  placeholder={
                    question.suggestedAnswers === undefined
                      ? 'Your answer…'
                      : 'Pick an answer above, or write your own…'
                  }
                  onChange={(event) => setAnswer(index, event.target.value)}
                />
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 border-t p-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {answered}/{count} answered.
          {answered < count &&
            (onDecide === undefined
              ? ' Answer every question to send.'
              : ' Answer every question, or let the secretary decide the rest, to send.')}
        </p>
        {answered < count && (
          <Button type="button" variant="outline" onClick={showNextUnanswered}>
            <ArrowDown data-icon="inline-start" />
            Next unanswered
          </Button>
        )}
        {onDecide !== undefined && unanswered.length > 0 && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onDecide(unanswered)}
          >
            {busy ? (
              <LoaderCircle
                data-icon="inline-start"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Gavel data-icon="inline-start" />
            )}
            {busy
              ? 'The secretary is deciding…'
              : `Let the secretary decide the ${unanswered.length} unanswered`}
          </Button>
        )}
        <Button type="submit" disabled={sending || busy || answered < count}>
          <SendHorizontal data-icon="inline-start" />
          Send answers
        </Button>
      </div>
    </form>
  )
}
