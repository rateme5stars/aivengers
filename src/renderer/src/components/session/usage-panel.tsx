import { Fragment, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { RoomAgent, SessionSnapshot } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { agentColor } from '@/lib/agents'
import {
  formatCost,
  formatDuration,
  formatTokens,
  sumTurns,
  totalTokens,
  usedTurns,
  type UsedTotal,
  type UsedTurn
} from '@/lib/usage'
import { cn } from '@/lib/utils'

const NUMBER = 'text-right tabular-nums'
const NONE = '—'

/** The cells of the counts of a turn, or of several together. */
function Counts({
  ms,
  usage,
  running = false
}: {
  ms?: number
  usage?: UsedTotal['usage']
  /** The turn has not ended: its counts come with its end. */
  running?: boolean
}): React.JSX.Element {
  const none = running ? '…' : NONE
  return (
    <>
      <TableCell className={NUMBER}>{ms === undefined ? none : formatDuration(ms)}</TableCell>
      <TableCell className={NUMBER}>{usage ? formatTokens(usage.input) : none}</TableCell>
      <TableCell className={NUMBER}>{usage ? formatTokens(usage.cacheRead) : none}</TableCell>
      <TableCell className={NUMBER}>{usage ? formatTokens(usage.cacheWrite) : none}</TableCell>
      <TableCell className={NUMBER}>{usage ? formatTokens(usage.output) : none}</TableCell>
      <TableCell className={cn(NUMBER, 'font-medium')}>
        {usage ? formatTokens(totalTokens(usage)) : none}
      </TableCell>
      <TableCell className={NUMBER}>
        {usage?.costUsd === undefined ? NONE : formatCost(usage.costUsd)}
      </TableCell>
    </>
  )
}

/** The head of a column of counts, with the unit they are in under its name. */
function Unit({ label, unit }: { label: string; unit: string }): React.JSX.Element {
  return (
    <TableHead className={cn(NUMBER, 'h-auto py-2 leading-tight')}>
      {label}
      <span className="block text-xs font-normal text-muted-foreground">{unit}</span>
    </TableHead>
  )
}

/** The first line of a message, cut short. */
const firstLine = (message: string): string => {
  const line = message.split('\n').find((one) => one.trim() !== '') ?? ''
  return line.length > 60 ? `${line.slice(0, 60)}…` : line
}

/**
 * What the agents of a session used so far: for each agent, also one that
 * left, the time its turns ran and the tokens its CLI counted, and under it
 * the same for each of its turns.
 */
export function UsagePanel({
  agents,
  snapshot
}: {
  /** Every agent that is or was in the session, in the order they came. */
  agents: RoomAgent[]
  snapshot: SessionSnapshot
}): React.JSX.Element {
  const [open, setOpen] = useState<string[]>([])
  const rows = agents
    .filter((agent) => agent.presence !== 'joining' || snapshot.agents[agent.name] !== undefined)
    .map((agent) => {
      const turns = usedTurns(snapshot.agents[agent.name]?.activity ?? [])
      return { agent, turns, total: sumTurns(turns) }
    })
  const all = sumTurns(rows.flatMap((row) => row.turns))
  const uncounted = all.uncounted
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <Table aria-label="Usage">
        <TableHeader>
          <TableRow>
            <TableHead>Agent</TableHead>
            <TableHead className={NUMBER}>Turns</TableHead>
            <TableHead className={NUMBER}>Run time</TableHead>
            <Unit label="Input" unit="tokens" />
            <Unit label="Cache read" unit="tokens" />
            <Unit label="Cache write" unit="tokens" />
            <Unit label="Output" unit="tokens" />
            <Unit label="Total" unit="tokens" />
            <Unit label="Cost" unit="USD" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ agent, turns, total }) => {
            const shown = open.includes(agent.name)
            const Arrow = shown ? ChevronDown : ChevronRight
            return (
              <Fragment key={agent.name}>
                <TableRow data-agent={agent.name}>
                  <TableCell>
                    <button
                      type="button"
                      className="flex items-center gap-2 text-left font-medium disabled:opacity-100"
                      aria-expanded={shown}
                      aria-label={`Turns of ${agent.name}`}
                      disabled={turns.length === 0}
                      onClick={() =>
                        setOpen((now) =>
                          shown ? now.filter((one) => one !== agent.name) : [...now, agent.name]
                        )
                      }
                    >
                      <Arrow
                        className={cn('size-4 shrink-0', turns.length === 0 && 'invisible')}
                        aria-hidden
                      />
                      <AgentLogo
                        agent={agent.brand}
                        className="size-4 shrink-0"
                        style={{ color: agentColor(agent.brand) }}
                      />
                      <span>{agent.name}</span>
                      {agent.presence === 'left' && (
                        <span className="font-normal text-muted-foreground">left</span>
                      )}
                    </button>
                  </TableCell>
                  <TableCell className={NUMBER}>{total.turns}</TableCell>
                  <Counts ms={total.ms} usage={total.usage} />
                </TableRow>
                {shown &&
                  turns.map((turn: UsedTurn, index) => (
                    <TableRow key={index} className="bg-muted/30 text-muted-foreground">
                      <TableCell className="pl-12">
                        <span title={turn.message}>
                          {index + 1}. {firstLine(turn.message)}
                        </span>
                      </TableCell>
                      <TableCell />
                      <Counts
                        running={!turn.ended}
                        {...(turn.ms === undefined ? {} : { ms: turn.ms })}
                        {...(turn.usage === undefined ? {} : { usage: turn.usage })}
                      />
                    </TableRow>
                  ))}
              </Fragment>
            )
          })}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell className="font-medium">All agents</TableCell>
            <TableCell className={NUMBER}>{all.turns}</TableCell>
            <Counts ms={all.ms} usage={all.usage} />
          </TableRow>
        </TableFooter>
      </Table>
      <p className="mt-3 text-xs text-muted-foreground">
        Tokens are what each CLI counted for its own turns, read when a turn ends. Run time is from
        a message to the end of its turn. Cost shows only for a CLI that tells it.
        {uncounted > 0 &&
          ` ${uncounted} ${uncounted === 1 ? 'turn has' : 'turns have'} no count: the CLI gave none, or the turn ran before the app kept counts.`}
      </p>
    </div>
  )
}
