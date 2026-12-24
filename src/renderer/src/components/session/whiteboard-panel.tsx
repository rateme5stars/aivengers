import { useId } from 'react'
import type { WhiteboardView } from '@shared/api'
import { AskedBy } from '@/components/session/asked-by'

/**
 * The whiteboard of the session, as every agent reads it: the goal, and the
 * questions the user answered, round by round.
 */
export function WhiteboardPanel({
  board,
  agents
}: {
  board: WhiteboardView
  agents: { name: string; brand: string }[]
}): React.JSX.Element {
  const id = useId()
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
                    {one.answer.trim() === '' ? (
                      <p className="text-muted-foreground italic">You gave no answer.</p>
                    ) : (
                      <p className="break-words whitespace-pre-wrap">{one.answer.trim()}</p>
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
