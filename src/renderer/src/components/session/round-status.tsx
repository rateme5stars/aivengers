import { Combine, LoaderCircle } from 'lucide-react'
import type { AgentView, QnaState } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import { Button } from '@/components/ui/button'
import { agentColor } from '@/lib/agents'

/** What an agent did about the questions of the round, in a few words. */
function describeAgent(
  name: string,
  qna: QnaState,
  view: AgentView | undefined
): { text: string; missing: boolean } {
  const signal = qna.signals[name]
  if (signal?.kind === 'asked') {
    const count = signal.questions.length
    return { text: count === 1 ? '1 question' : `${count} questions`, missing: false }
  }
  if (signal?.kind === 'none') return { text: 'No questions', missing: false }
  if (view?.status === 'working') return { text: 'Working…', missing: false }
  // What went wrong in its last turn, when something did.
  const activity = view?.activity ?? []
  const lastSent = activity.findLastIndex((entry) => entry.kind === 'sent')
  const error =
    lastSent < 0 ? undefined : activity.slice(lastSent).find((entry) => entry.kind === 'error')
  if (error?.kind === 'error') return { text: `Handed in nothing: ${error.text}`, missing: true }
  return { text: 'Handed in nothing', missing: true }
}

/**
 * Where the round of questions is: what each agent handed in, and the button
 * that gathers the questions into one list. Nothing is gathered by itself:
 * the user sees who is missing first.
 */
export function RoundStatus({
  qna,
  agents,
  views,
  hasSecretary,
  onMerge,
  merging
}: {
  qna: QnaState
  /** The agents that discuss: a name tells its CLI, for the colour and the logo. */
  agents: { name: string; brand: string }[]
  /** What each agent does now, by its name. */
  views: Record<string, AgentView>
  hasSecretary: boolean
  onMerge: () => void
  /** While the request is on its way. */
  merging: boolean
}): React.JSX.Element {
  const rows = agents.map((agent) => ({
    ...agent,
    ...describeAgent(agent.name, qna, views[agent.name])
  }))
  const asked = agents.filter((agent) => qna.signals[agent.name]?.kind === 'asked').length
  const missing = rows.filter((row) => row.missing).map((row) => row.name)
  const working = agents.some(
    (agent) => qna.signals[agent.name] === undefined && views[agent.name]?.status === 'working'
  )
  const busy = merging || qna.merging
  if (qna.closed === 'no-questions') {
    return (
      <section className="flex flex-col gap-1 rounded-lg border p-3" aria-label="Questions closed">
        <h3 className="text-sm font-semibold">The questions are closed</h3>
        <p className="text-sm text-muted-foreground">
          No agent has a question left{qna.round > 1 ? ` after round ${qna.round - 1}` : ''}. Write
          to an agent if you want it to ask again.
        </p>
      </section>
    )
  }
  if (qna.closed === 'rounds') {
    return (
      <section className="flex flex-col gap-3 rounded-lg border p-3" aria-label="Questions closed">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-sm font-semibold">The questions are closed</h3>
          <p className="text-sm text-muted-foreground">
            You answered the last round. The agents read your answers and ask nothing more: what is
            still open, they state in the plan.
          </p>
        </div>
        <ul className="flex flex-col gap-1.5" aria-label="Who read the answers">
          {agents.map((agent) => (
            <li key={agent.name} className="flex items-baseline gap-2 text-sm">
              <span
                className="flex shrink-0 items-center gap-1.5 font-medium"
                style={{ color: agentColor(agent.brand) }}
              >
                <AgentLogo agent={agent.brand} className="size-3.5 self-center" />
                {agent.name}
              </span>
              <span className="text-muted-foreground">
                {qna.readBy.includes(agent.name)
                  ? 'Read the answers'
                  : views[agent.name]?.status === 'working'
                    ? 'Working…'
                    : 'Has not read the answers'}
              </span>
            </li>
          ))}
        </ul>
      </section>
    )
  }
  const verb = hasSecretary ? 'Merge' : 'Gather'
  return (
    <section
      className="flex flex-col gap-3 rounded-lg border p-3"
      aria-label={`Round ${qna.round} of questions`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-sm font-semibold">Round {qna.round}</h3>
          <p className="text-sm text-muted-foreground">
            Each agent hands its questions in. Nothing is {hasSecretary ? 'merged' : 'gathered'}{' '}
            until you say so.
          </p>
        </div>
        <Button type="button" disabled={busy || asked === 0} onClick={onMerge}>
          {qna.merging ? (
            <LoaderCircle
              data-icon="inline-start"
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            <Combine data-icon="inline-start" />
          )}
          {qna.merging ? 'Merging…' : `${verb} questions${qna.list === undefined ? '' : ' again'}`}
        </Button>
      </div>
      <ul className="flex flex-col gap-1.5" aria-label="What each agent handed in">
        {rows.map((row) => (
          <li key={row.name} className="flex items-baseline gap-2 text-sm">
            <span
              className="flex shrink-0 items-center gap-1.5 font-medium"
              style={{ color: agentColor(row.brand) }}
            >
              <AgentLogo agent={row.brand} className="size-3.5 self-center" />
              {row.name}
            </span>
            <span
              className={
                row.missing ? 'break-words text-destructive' : 'break-words text-muted-foreground'
              }
            >
              {row.text}
            </span>
          </li>
        ))}
      </ul>
      {(missing.length > 0 || working) && asked > 0 && !qna.merging && (
        <p className="text-sm text-muted-foreground">
          {missing.length > 0 &&
            `${missing.join(', ')} handed in nothing: write to ${missing.length === 1 ? 'it' : 'them'} to ask again, or go on without. `}
          {working && 'An agent that still works is left out if you go on now.'}
        </p>
      )}
    </section>
  )
}
