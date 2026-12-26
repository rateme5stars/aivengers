import { useState } from 'react'
import { toast } from 'sonner'
import type { HelpRequest, RoomEntry, Session, SessionSnapshot } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import { Markdown } from '@/components/markdown'
import { Composer } from '@/components/session/composer'
import { Button } from '@/components/ui/button'
import { useStickToBottom } from '@/hooks/use-stick-to-bottom'
import { agentColor } from '@/lib/agents'
import { errorText } from '@/lib/errors'
import { splitByMentions, type MessagePart } from '@/lib/mentions'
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
 * The room of a free session: what the user told the agents and what each
 * wrote, in the order it came; the help requests of the agents, which go on
 * only when the user passes them on; and the field to tell the agents something.
 */
export function Room({
  entries,
  helpRequests,
  agents,
  snapshot,
  onSend,
  onHelp
}: {
  entries: RoomEntry[]
  helpRequests: HelpRequest[]
  agents: Session['agents']
  snapshot: SessionSnapshot
  /** Tells agents something, by their names. */
  onSend: (agents: string[], text: string) => void
  /** Passes a help request on, or declines it. */
  onHelp: (id: string, passOn: boolean) => void
}): React.JSX.Element {
  const names = agents.map((agent) => agent.name)
  /** The agents the next message is for; every agent to begin with. */
  const [chosen, setChosen] = useState<string[]>(names)
  const [listRef, onListScroll] = useStickToBottom<HTMLDivElement>(
    `${entries.length}:${helpRequests.length}`
  )
  const brandOf = (name: string): string | undefined =>
    agents.find((agent) => agent.name === name)?.brand
  const isWorking = (name: string): boolean => snapshot.agents[name]?.status === 'working'
  const everyone = chosen.length === names.length

  /**
   * Sends the message: each agent it names gets its own part, and a message
   * that names nobody goes to the agents chosen. Nothing goes when one of
   * them cannot take it.
   */
  function sendMessage(message: string): boolean {
    let parts: MessagePart[]
    try {
      parts = splitByMentions(message, names)
    } catch (error) {
      toast.error(errorText(error))
      return false
    }
    if (parts.length === 0) parts = [{ to: chosen, text: message }]
    const to = parts.flatMap((part) => part.to)
    if (to.length === 0) {
      toast.error('Choose the agents the message is for.')
      return false
    }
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
            those you choose.
          </p>
        )}
        <ol className="flex flex-col gap-3">
          {entries.map((entry, index) => {
            const brand = entry.kind === 'agent' ? brandOf(entry.by) : undefined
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
                      to {entry.to.length === names.length ? 'every agent' : listNames(entry.to)}
                    </span>
                  )}
                  <time dateTime={entry.time}>{clockTime(entry.time)}</time>
                </div>
                {entry.kind === 'user' ? (
                  <p className="break-words whitespace-pre-wrap">{entry.text}</p>
                ) : (
                  <Markdown text={entry.text} />
                )}
              </li>
            )
          })}
        </ol>
      </div>

      {helpRequests.length > 0 && (
        <section className="border-t p-3" aria-labelledby="help-requests">
          <h3 id="help-requests" className="mb-2 text-sm font-medium">
            Help requests
          </h3>
          <ul className="flex max-h-56 flex-col gap-2 overflow-y-auto">
            {helpRequests.map((request) => {
              const busy = isWorking(request.to)
              return (
                <li key={request.id} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                  <p className="font-medium">
                    {request.from} asks {request.to} for help
                  </p>
                  <p className="break-words whitespace-pre-wrap text-muted-foreground">
                    {request.text}
                  </p>
                  {request.passedOn ? (
                    <p className="text-xs text-muted-foreground">
                      Passed on: {request.to} works on it, and its answer goes back to{' '}
                      {request.from}.
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {busy && (
                        <p className="mr-auto text-xs text-muted-foreground">
                          {request.to} is in a turn: it can take the request once it has ended.
                        </p>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Decline the request of ${request.from} to ${request.to}`}
                        onClick={() => onHelp(request.id, false)}
                      >
                        Decline
                      </Button>
                      <Button
                        size="sm"
                        disabled={busy}
                        aria-label={`Pass the request of ${request.from} on to ${request.to}`}
                        onClick={() => onHelp(request.id, true)}
                      >
                        Pass on to {request.to}
                      </Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {/* An agent that is alone gets every message: there is nobody to choose. */}
      {names.length > 1 && (
        <div
          className="flex flex-wrap items-center gap-2 border-t px-3 pt-3 text-sm"
          role="group"
          aria-label="Who gets the message"
        >
          <span className="text-muted-foreground">To</span>
          <Button
            type="button"
            size="sm"
            variant={everyone ? 'secondary' : 'outline'}
            aria-pressed={everyone}
            onClick={() => setChosen(everyone ? [] : names)}
          >
            Every agent
          </Button>
          {agents.map((agent) => {
            const on = chosen.includes(agent.name)
            return (
              <Button
                key={agent.name}
                type="button"
                size="sm"
                variant="outline"
                aria-label={`To ${agent.name}`}
                aria-pressed={on}
                style={{ '--who': agentColor(agent.brand) } as React.CSSProperties}
                className={cn(on && 'border-(--who)/60 bg-(--who)/10 text-(--who)')}
                onClick={() =>
                  setChosen(
                    names.filter((name) => (name === agent.name ? !on : chosen.includes(name)))
                  )
                }
              >
                <AgentLogo agent={agent.brand} />
                {agent.name}
              </Button>
            )
          })}
        </div>
      )}
      <Composer
        label="Message to the room"
        placeholder={
          names.length === 1
            ? `Message ${names[0]}…`
            : 'Tell the agents what to do… Type @ to name an agent: what follows a name is for it.'
        }
        onSend={sendMessage}
        // Nobody to name when one agent is alone.
        {...(agents.length > 1 ? { mentions: agents } : {})}
      />
    </div>
  )
}
