import { useState } from 'react'
import { CircleAlert } from 'lucide-react'
import type { AgentView, RoomAgent, RoomEntry, SessionSnapshot } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import { AgentChat } from '@/components/session/agent-chat'
import { Button } from '@/components/ui/button'
import { agentColor } from '@/lib/agents'
import { cn } from '@/lib/utils'

/** The time of an entry, in hours and minutes. */
const clockTime = (time: string): string =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** What shows when no agent is chosen: no agent has this name. */
const EVENTS = ' events'

/**
 * The history of the agents of a session: what happened to them, in the
 * order it came, and all that each agent that left was sent, wrote and did.
 */
export function HistoryPanel({
  agents,
  entries,
  snapshot
}: {
  /** The agents that left the session, in the order they came. */
  agents: RoomAgent[]
  /** What was said in the room: what happened to the agents is taken from it. */
  entries: RoomEntry[]
  snapshot: SessionSnapshot
}): React.JSX.Element {
  const [shown, setShown] = useState(EVENTS)
  const agent = agents.find((one) => one.name === shown)
  const events = entries.filter((entry) => entry.kind === 'event')
  const view: AgentView | undefined =
    agent === undefined
      ? undefined
      : (snapshot.agents[agent.name] ?? {
          status: 'waiting',
          activity: [],
          setting: { model: agent.model, effort: agent.effort, mode: agent.mode }
        })
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3"
        role="tablist"
        aria-label="History"
      >
        <Button
          type="button"
          role="tab"
          size="sm"
          variant={agent === undefined ? 'secondary' : 'ghost'}
          aria-selected={agent === undefined}
          onClick={() => setShown(EVENTS)}
        >
          Events
        </Button>
        {agents.map((one) => (
          <Button
            key={one.name}
            type="button"
            role="tab"
            size="sm"
            variant={agent?.name === one.name ? 'secondary' : 'ghost'}
            aria-selected={agent?.name === one.name}
            onClick={() => setShown(one.name)}
          >
            <AgentLogo
              agent={one.brand}
              data-icon="inline-start"
              style={{ color: agentColor(one.brand) }}
            />
            {one.name}
          </Button>
        ))}
      </div>
      {agent !== undefined && view !== undefined ? (
        <AgentChat
          key={agent.name}
          agent={agent}
          view={view}
          onSay={() => {}}
          onStop={() => {}}
          onConfigure={() => {}}
          closed={`${agent.name} left the session: it takes no message.`}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4" role="log" aria-label="Events">
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing happened to the agents yet. An agent that joins, takes a break or leaves shows
              here, and an agent that left keeps all it did here.
            </p>
          ) : (
            <ol className="flex flex-col gap-2 text-sm">
              {events.map((event, index) => (
                <li
                  key={index}
                  className={cn(
                    'flex items-start gap-3',
                    event.kind === 'event' && event.failed && 'text-destructive'
                  )}
                >
                  <time
                    dateTime={event.time}
                    className="shrink-0 text-xs leading-5 text-muted-foreground"
                  >
                    {clockTime(event.time)}
                  </time>
                  {event.kind === 'event' && event.failed && (
                    <CircleAlert className="mt-0.5 size-4 shrink-0" />
                  )}
                  <span className="wrap-anywhere">{event.text}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  )
}
