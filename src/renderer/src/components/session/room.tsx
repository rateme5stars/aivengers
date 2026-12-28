import { CircleAlert, Forward } from 'lucide-react'
import { toast } from 'sonner'
import type { RoomAgent, RoomEntry, SessionSnapshot } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import { Markdown } from '@/components/markdown'
import { Composer } from '@/components/session/composer'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useStickToBottom } from '@/hooks/use-stick-to-bottom'
import { agentColor } from '@/lib/agents'
import { errorText } from '@/lib/errors'
import { ALL_NAME, splitByMentions, type MessagePart } from '@/lib/mentions'
import { cn } from '@/lib/utils'

/** The time of an entry, in hours and minutes. */
const clockTime = (time: string): string =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** The names of several agents in a sentence: "Codex 1 and Grok 1". */
const listNames = (names: string[]): string =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/**
 * The room of a session: what the user told the agents and what each
 * wrote, in the order it came, and the field to tell the agents something.
 */
export function Room({
  entries,
  agents,
  snapshot,
  onSend,
  onHandOver
}: {
  entries: RoomEntry[]
  /** Every agent that is or was in the session, each as it stands now. */
  agents: RoomAgent[]
  snapshot: SessionSnapshot
  /** Tells agents something, by their names. */
  onSend: (agents: string[], text: string) => void
  /** Hands the work of an agent whose turn failed over to another. */
  onHandOver: (from: string, to: string) => void
}): React.JSX.Element {
  // Those that can be told something: an agent that left, or is not in yet, cannot.
  const inSession = agents.filter((agent) => ['present', 'away', 'break'].includes(agent.presence))
  const names = inSession.map((agent) => agent.name)
  // A message for everyone leaves out the agents on a break: one comes back when it is named.
  const everyone = inSession
    .filter((agent) => agent.presence !== 'break')
    .map((agent) => agent.name)
  const present = agents.filter((agent) => agent.presence === 'present').map((agent) => agent.name)
  /** The last turn of each agent that failed, by the place of its entry: its work can be handed over there. */
  const lastFailed = new Map<string, number>()
  entries.forEach((entry, index) => {
    if (entry.kind === 'failed') lastFailed.set(entry.by, index)
  })
  const [listRef, onListScroll] = useStickToBottom<HTMLDivElement>(entries.length)
  const brandOf = (name: string): string | undefined =>
    agents.find((agent) => agent.name === name)?.brand
  const isWorking = (name: string): boolean => snapshot.agents[name]?.status === 'working'

  /**
   * Sends the message: each agent it names gets its own part, "@all" names
   * every agent, and a message that names nobody goes to every agent too.
   * Nothing goes when one of them cannot take it.
   */
  function sendMessage(message: string): boolean {
    let parts: MessagePart[]
    try {
      parts = splitByMentions(message, names, everyone)
    } catch (error) {
      toast.error(errorText(error))
      return false
    }
    if (parts.length === 0) parts = [{ to: everyone, text: message }]
    if (parts.every((part) => part.to.length === 0)) {
      toast.error('Every agent is on a break: name the one you call back with @.')
      return false
    }
    const to = parts.flatMap((part) => part.to)
    const busy = to.filter(isWorking)
    if (busy.length > 0) {
      toast.error(
        `${listNames(busy)} ${busy.length === 1 ? 'is' : 'are'} in a turn: wait, or send to the others.`
      )
      return false
    }
    for (const part of parts) onSend(part.to, part.text)
    return true
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={listRef}
        onScroll={onListScroll}
        className="min-h-0 flex-1 overflow-y-auto p-4"
        role="log"
        aria-label="Room"
      >
        {entries.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nothing is said yet. Tell the agents what to do: every agent gets the message, or only
            those you name with @.
          </p>
        )}
        <ol className="flex flex-col gap-3">
          {entries.map((entry, index) => {
            if (entry.kind === 'event') {
              // What happened to the agents: a line across the room, and no bubble.
              return (
                <li
                  key={index}
                  className={cn(
                    'flex items-center justify-center gap-2 self-center text-center text-xs',
                    entry.failed ? 'text-destructive' : 'text-muted-foreground'
                  )}
                >
                  {entry.failed && <CircleAlert className="size-3.5 shrink-0" />}
                  <span className="wrap-anywhere">{entry.text}</span>
                  <time dateTime={entry.time}>{clockTime(entry.time)}</time>
                </li>
              )
            }
            const brand = entry.kind === 'user' ? undefined : brandOf(entry.by)
            const failedAgent =
              entry.kind === 'failed' && lastFailed.get(entry.by) === index
                ? agents.find((agent) => agent.name === entry.by)
                : undefined
            const takers = present.filter((name) => name !== failedAgent?.name)
            return (
              <li
                key={index}
                style={
                  {
                    '--who':
                      entry.kind === 'user'
                        ? 'var(--tone-you)'
                        : brand === undefined
                          ? 'currentColor'
                          : agentColor(brand)
                  } as React.CSSProperties
                }
                // As in a chat: what the user said on the right, what an agent wrote on the left.
                className={cn(
                  'max-w-[80%] min-w-0 rounded-lg border border-(--who)/45 bg-(--who)/5 p-3 text-sm',
                  entry.kind === 'user' ? 'self-end' : 'self-start'
                )}
              >
                <div
                  className={cn(
                    'mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground',
                    entry.kind === 'user' && 'justify-end'
                  )}
                >
                  <span className="flex items-center gap-1.5 font-semibold text-(--who)">
                    {brand !== undefined && <AgentLogo agent={brand} className="size-3.5" />}
                    {entry.kind === 'user' ? 'You' : entry.by}
                  </span>
                  {entry.kind === 'user' && (
                    <span>
                      to{' '}
                      {(entry.everyone ?? entry.to.length === agents.length)
                        ? 'every agent'
                        : listNames(entry.to)}
                    </span>
                  )}
                  {/* What an agent asked another while it worked; the answer is the next of the other. */}
                  {entry.kind === 'question' && <span>asks {entry.to}</span>}
                  {entry.kind === 'failed' && <span>its turn failed</span>}
                  <time dateTime={entry.time}>{clockTime(entry.time)}</time>
                </div>
                {entry.kind === 'failed' ? (
                  <>
                    <p className="flex items-start gap-2 text-destructive">
                      <CircleAlert className="mt-0.5 size-4 shrink-0" />
                      <span className="wrap-anywhere">{entry.text}</span>
                    </p>
                    {/* While it is away, another agent can go on with its work. */}
                    {failedAgent?.presence === 'away' &&
                      (failedAgent.handedTo !== undefined ? (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Its work was handed over to {failedAgent.handedTo}.
                        </p>
                      ) : (
                        takers.length > 0 && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button type="button" variant="outline" size="sm" className="mt-2">
                                <Forward data-icon="inline-start" />
                                Hand its work over to…
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                              {takers.map((name) => (
                                <DropdownMenuItem
                                  key={name}
                                  onSelect={() => onHandOver(entry.by, name)}
                                >
                                  {name}
                                </DropdownMenuItem>
                              ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )
                      ))}
                  </>
                ) : entry.kind !== 'agent' ? (
                  <p className="break-words whitespace-pre-wrap">{entry.text}</p>
                ) : (
                  <Markdown text={entry.text} />
                )}
              </li>
            )
          })}
        </ol>
      </div>

      <Composer
        label="Message to the room"
        placeholder={
          names.length === 1
            ? `Message ${names[0]}…`
            : 'Tell the agents what to do… @all is for every agent, @name for one; names side by side share what follows.'
        }
        onSend={sendMessage}
        // Nobody to name when one agent is alone.
        {...(inSession.length > 1 ? { mentions: [{ name: ALL_NAME }, ...inSession] } : {})}
      />
    </div>
  )
}
