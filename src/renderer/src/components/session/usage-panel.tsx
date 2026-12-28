import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { AgentCatalog, RoomAgent, SessionSnapshot } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import { PlanLimits } from '@/components/plan-limits'
import { UsageCharts } from '@/components/session/usage-charts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
  cutFirstLine,
  formatCost,
  formatDuration,
  formatTokens,
  readContext,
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
  context,
  running = false
}: {
  ms?: number
  /** How many tokens the conversation holds: of one agent only, so none for several. */
  context?: number | undefined
  usage?: UsedTotal['usage']
  /** The turn has not ended: its counts come with its end. */
  running?: boolean
}): React.JSX.Element {
  const none = running ? '…' : NONE
  return (
    <>
      <TableCell className={NUMBER}>{ms === undefined ? none : formatDuration(ms)}</TableCell>
      <TableCell className={NUMBER}>
        {context === undefined ? none : formatTokens(context)}
      </TableCell>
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

/** How many turns ended failed: red when some did. */
function Failed({ count }: { count: number }): React.JSX.Element {
  return (
    <TableCell className={cn(NUMBER, count > 0 && 'font-medium text-destructive')}>
      {count}
    </TableCell>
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

/** How many turns of an agent show at once, how high one is, and how many more come with each step back. */
const TURNS_SHOWN = 5
const TURN_HEIGHT = 37
const TURNS_MORE = 20

/**
 * The turns of an agent, under its row: the newest five show, the older ones
 * by scrolling up in this part alone. Only the newest are drawn at first;
 * older ones are drawn as the scroll nears them.
 */
function TurnRows({
  turns,
  widths
}: {
  turns: UsedTurn[]
  /** How wide each column of the table around is. */
  widths: number[]
}): React.JSX.Element {
  const [drawn, setDrawn] = useState(TURNS_MORE)
  const scroller = useRef<HTMLDivElement>(null)
  /** How high the turns were before older ones were drawn over them. */
  const before = useRef<number | undefined>(undefined)
  const first = Math.max(0, turns.length - drawn)
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    // At first the newest show; after older ones come, what was on screen stays there.
    element.scrollTop =
      before.current === undefined
        ? element.scrollHeight
        : element.scrollTop + element.scrollHeight - before.current
    before.current = element.scrollHeight
  }, [first])
  return (
    <div
      ref={scroller}
      className="overflow-y-auto bg-muted/30"
      style={{ maxHeight: TURNS_SHOWN * TURN_HEIGHT }}
      tabIndex={turns.length > TURNS_SHOWN ? 0 : undefined}
      onScroll={(event) => {
        if (first > 0 && event.currentTarget.scrollTop < TURN_HEIGHT * 2) {
          before.current = event.currentTarget.scrollHeight
          setDrawn((now) => now + TURNS_MORE)
        }
      }}
    >
      <table className="w-full table-fixed text-sm text-muted-foreground">
        <colgroup>
          {widths.map((width, index) => (
            <col key={index} style={{ width }} />
          ))}
        </colgroup>
        <tbody>
          {turns.slice(first).map((turn, index) => (
            <TableRow key={first + index} style={{ height: TURN_HEIGHT }}>
              <TableCell className="max-w-0 pl-12">
                <span className="block truncate" title={turn.message}>
                  {first + index + 1}. {cutFirstLine(turn.message)}
                </span>
              </TableCell>
              <TableCell />
              <TableCell className={cn(NUMBER, turn.failed && 'font-medium text-destructive')}>
                {turn.failed ? 'failed' : ''}
              </TableCell>
              <Counts
                running={!turn.ended}
                context={turn.context}
                {...(turn.ms === undefined ? {} : { ms: turn.ms })}
                {...(turn.usage === undefined ? {} : { usage: turn.usage })}
              />
            </TableRow>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** What is left of the plan of each CLI of the session, one card a CLI. */
function PlanLimitsByCli({
  agents,
  catalogs
}: {
  agents: RoomAgent[]
  catalogs: Record<string, AgentCatalog>
}): React.JSX.Element {
  // Each CLI once, in the order its first agent came.
  const clis = agents.filter(
    (agent, index) => agents.findIndex((one) => one.brand === agent.brand) === index
  )
  return (
    <section aria-label="Plan limits" className="mb-6">
      <h3 className="text-sm font-medium">Plan limits</h3>
      <ul className="mt-2 grid gap-3 sm:grid-cols-2">
        {clis.map(({ brand, title }) => {
          const catalog = catalogs[brand]
          return (
            <li key={brand}>
              <Card
                className="h-full gap-3 py-4"
                style={{ '--who': agentColor(brand) } as React.CSSProperties}
              >
                <CardHeader className="px-4">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <AgentLogo
                      agent={brand}
                      className="size-4 shrink-0"
                      style={{ color: agentColor(brand) }}
                    />
                    {title}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4">
                  <PlanLimits
                    usage={catalog?.usage}
                    title={title}
                    {...(catalog?.problems.usage === undefined
                      ? {}
                      : { problem: catalog.problems.usage })}
                  />
                </CardContent>
              </Card>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * What the agents of a session used so far: for each agent, also one that
 * left, the time its turns ran and the tokens its CLI counted, and under it
 * the same for each of its turns.
 */
export function UsagePanel({
  agents,
  snapshot,
  catalogs = {}
}: {
  /** Every agent that is or was in the session, in the order they came. */
  agents: RoomAgent[]
  snapshot: SessionSnapshot
  /** What the CLI of each agent reports, by CLI: the limits of the plan are there. */
  catalogs?: Record<string, AgentCatalog>
}): React.JSX.Element {
  const [open, setOpen] = useState<string[]>([])
  // How wide each column of the table is: the turns of an agent, in a table of their own, follow them.
  const head = useRef<HTMLTableRowElement>(null)
  const [widths, setWidths] = useState<number[]>([])
  useEffect(() => {
    const row = head.current
    if (!row) return
    const readWidths = (): void =>
      setWidths([...row.cells].map((cell) => cell.getBoundingClientRect().width))
    const sizes = new ResizeObserver(readWidths)
    for (const cell of row.cells) sizes.observe(cell)
    return () => sizes.disconnect()
  }, [])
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
      <PlanLimitsByCli agents={agents} catalogs={catalogs} />
      <UsageCharts rows={rows} />
      <Table aria-label="Usage">
        <TableHeader>
          <TableRow ref={head}>
            {/* The names take what the counts leave, and are cut there. */}
            <TableHead className="w-full">Agent</TableHead>
            <TableHead className={NUMBER}>Turns</TableHead>
            <TableHead className={NUMBER}>Failed</TableHead>
            <TableHead className={NUMBER}>Run time</TableHead>
            <Unit label="Context" unit="tokens" />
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
                  <Failed count={total.failed} />
                  <Counts ms={total.ms} usage={total.usage} context={readContext(turns)} />
                </TableRow>
                {shown && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={11} className="p-0">
                      <TurnRows turns={turns} widths={widths} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            )
          })}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell className="font-medium">All agents</TableCell>
            <TableCell className={NUMBER}>{all.turns}</TableCell>
            <Failed count={all.failed} />
            <Counts ms={all.ms} usage={all.usage} />
          </TableRow>
        </TableFooter>
      </Table>
      {uncounted > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          {uncounted} {uncounted === 1 ? 'turn has' : 'turns have'} no count: the CLI gave none, or
          the turn ran before the app kept counts.
        </p>
      )}
    </div>
  )
}
