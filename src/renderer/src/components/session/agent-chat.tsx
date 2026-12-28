import { useState } from 'react'
import { Ban, ChevronRight, CircleAlert, Wrench } from 'lucide-react'
import type { Activity, AgentCatalog, AgentChange, AgentView, Session } from '@shared/api'
import { CopyButton } from '@/components/copy-button'
import { Markdown } from '@/components/markdown'
import { PlanLimitsLine } from '@/components/plan-limits'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Separator } from '@/components/ui/separator'
import { useStickToBottom } from '@/hooks/use-stick-to-bottom'
import { agentColor } from '@/lib/agents'
import { AgentBar } from './agent-bar'
import { Composer } from './composer'
import { turnsOf, type Numbered, type Turn } from './turns'

function Entry({
  entry,
  failed
}: {
  entry: Activity
  /** Results of finished tool calls, by tool id. */
  failed: Map<string, boolean>
}): React.JSX.Element | null {
  switch (entry.kind) {
    case 'text':
      // What the agent wrote, in a frame of its own colour; the button copies it as it was written.
      return (
        <div className="group/reply relative rounded-lg border border-(--who)/45 bg-(--who)/5 p-3">
          <Markdown text={entry.text} />
          <CopyButton
            text={entry.text}
            label="Copy what the agent wrote"
            className="absolute top-1.5 right-1.5 bg-background/80 opacity-0 group-hover/reply:opacity-100 focus-visible:opacity-100"
          />
        </div>
      )
    case 'sent':
      return (
        <Collapsible className="rounded-lg border border-(--tone-info)/25 bg-(--tone-info)/8 text-sm">
          <div className="flex items-center gap-1 pr-1.5">
            <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-1 px-3 py-2 text-left text-xs font-medium text-(--tone-info)">
              <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
              Sent to the agent
            </CollapsibleTrigger>
            <CopyButton text={entry.text} label="Copy what was sent to the agent" />
          </div>
          <CollapsibleContent>
            <p className="wrap-anywhere px-3 pb-3 whitespace-pre-wrap">{entry.text}</p>
          </CollapsibleContent>
        </Collapsible>
      )
    case 'tool': {
      const result = entry.toolId === undefined ? undefined : failed.get(entry.toolId)
      return (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Wrench className="size-3.5 shrink-0 text-(--who)" />
          <span className="font-medium text-(--who)">{entry.tool}</span>
          <code className="min-w-0 truncate" title={entry.detail}>
            {entry.detail}
          </code>
          {result === true && <Badge variant="destructive">failed</Badge>}
        </p>
      )
    }
    case 'refused':
      return (
        <p className="flex items-start gap-2 text-xs text-destructive">
          <Ban className="mt-0.5 size-3.5 shrink-0" />
          <span className="wrap-anywhere">
            You refused {entry.tool} {entry.detail}.
          </span>
        </p>
      )
    case 'error':
      return (
        <p className="flex items-start gap-2 text-xs text-destructive">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="wrap-anywhere">{entry.text}</span>
        </p>
      )
    case 'turn_end':
      return <Separator />
    case 'tool_done':
      return null
  }
}

/**
 * The steps of a turn, behind one line. They are open while the agent works,
 * so that the user can follow it, and closed once the turn has its result.
 */
function Steps({
  steps,
  running,
  failed
}: {
  steps: Numbered[]
  /** The agent is in this turn now. */
  running: boolean
  failed: Map<string, boolean>
}): React.JSX.Element {
  // What the user chose for this turn holds over the default.
  const [chosen, setChosen] = useState<boolean>()
  const count = `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`
  return (
    <Collapsible open={chosen ?? running} onOpenChange={setChosen}>
      <CollapsibleTrigger className="group flex items-center gap-1 rounded-md py-1 text-left text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
        {running ? `Working: ${count} so far` : `Worked in ${count}`}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-2 ml-1.5 flex flex-col gap-3 border-l pl-3.5">
          {steps.map(({ key, entry }) => (
            <Entry key={key} entry={entry} failed={failed} />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** One turn: what was sent, the steps behind one line, then what the agent gives back. */
function TurnView({
  turn,
  running,
  failed
}: {
  turn: Turn
  running: boolean
  failed: Map<string, boolean>
}): React.JSX.Element {
  const plain = (list: Numbered[]): React.JSX.Element[] =>
    list.map(({ key, entry }) => <Entry key={key} entry={entry} failed={failed} />)
  return (
    <>
      {plain(turn.sent)}
      {turn.steps.length > 0 && <Steps steps={turn.steps} running={running} failed={failed} />}
      {plain(turn.result)}
      {plain(turn.closing)}
    </>
  )
}

/** The number of the first entry of a turn: its key while the list grows. */
function firstEntryKey(turn: Turn): number {
  const all = [...turn.sent, ...turn.steps, ...turn.result, ...turn.closing]
  return Math.min(...all.map((numbered) => numbered.key))
}

/**
 * One agent's own side: its setting and the id of its conversation, what it
 * was sent, what it wrote and did, and a private line to it.
 */
export function AgentChat({
  agent,
  view,
  catalog,
  onSay,
  onStop,
  onConfigure,
  closed
}: {
  agent: Session['agents'][number]
  view: AgentView
  /** What its CLI offers; undefined when the app does not have it. */
  catalog?: AgentCatalog
  onSay: (text: string) => void
  /** Stops the turn the agent is in. */
  onStop: () => void
  onConfigure: (change: AgentChange) => void
  /** Why it takes no message, as when it left the session: shown in place of the field. */
  closed?: string
}): React.JSX.Element {
  const last = view.activity.at(-1)
  const [listRef, onListScroll] = useStickToBottom<HTMLDivElement>(
    `${view.activity.length}:${last?.kind === 'text' ? last.text.length : 0}`
  )
  const working = view.status === 'working'

  const failed = new Map<string, boolean>()
  for (const entry of view.activity) {
    if (entry.kind === 'tool_done') failed.set(entry.toolId, entry.failed)
  }
  const turns = turnsOf(view.activity)

  return (
    <div className="flex min-h-0 min-w-0 flex-1 basis-0 flex-col">
      {catalog !== undefined && (
        <AgentBar
          brand={agent.brand}
          catalog={catalog}
          setting={view.setting}
          sessionId={view.sessionId}
          working={view.status === 'working'}
          onChange={onConfigure}
        />
      )}
      {catalog !== undefined && <PlanLimitsLine usage={catalog.usage} title={agent.name} />}
      <div
        ref={listRef}
        onScroll={onListScroll}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 *:shrink-0"
        style={{ '--who': agentColor(agent.brand) } as React.CSSProperties}
        role="log"
        aria-label={`Activity of ${agent.name}`}
      >
        {view.activity.length === 0 && (
          <p className="text-sm text-muted-foreground">{agent.name} has done nothing yet.</p>
        )}
        {turns.map((turn, index) => (
          <TurnView
            key={firstEntryKey(turn)}
            turn={turn}
            running={!turn.finished && working && index === turns.length - 1}
            failed={failed}
          />
        ))}
      </div>
      {closed !== undefined ? (
        <p className="flex h-[65px] shrink-0 items-center border-t px-4 text-sm text-muted-foreground">
          {closed}
        </p>
      ) : (
        <Composer
          label={`Private message to ${agent.name}`}
          placeholder={
            working ? `${agent.name} is working on its turn…` : `Message only ${agent.name}…`
          }
          onSend={working ? undefined : onSay}
          onStop={working ? onStop : undefined}
        />
      )}
    </div>
  )
}
