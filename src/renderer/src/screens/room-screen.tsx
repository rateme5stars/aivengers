import { useEffect, useState } from 'react'
import {
  ClipboardList,
  History,
  LayoutDashboard,
  MessagesSquare,
  SquareTerminal
} from 'lucide-react'
import { toast } from 'sonner'
import type { AgentCatalog, RoomAgent, RoomState, Session, TerminalInfo } from '@shared/api'
import { AgentChat } from '@/components/session/agent-chat'
import { AgentDialog } from '@/components/session/agent-dialog'
import { RemoveDialog } from '@/components/session/remove-dialog'
import { HistoryPanel } from '@/components/session/history-panel'
import { NotesPanel } from '@/components/session/notes-panel'
import { PermissionDialog } from '@/components/session/permission-dialog'
import { Room } from '@/components/session/room'
import { SessionSidebar } from '@/components/session/session-sidebar'
import { TerminalPanel } from '@/components/session/terminal-panel'
import { UsagePanel } from '@/components/session/usage-panel'
import { SidebarProvider } from '@/components/ui/sidebar'
import { useCatalogs } from '@/hooks/use-catalogs'
import { errorText } from '@/lib/errors'
import { initialSnapshot, newerSnapshot } from '@/lib/snapshots'

const PANEL = 'mt-0 flex min-h-0 min-w-0 flex-1 flex-col'

/** The views that are no agent's own side. No agent has these names: a name starts with no space. */
const ROOM_TAB = ' room'
const WHITEBOARD_TAB = ' whiteboard'
const TERMINAL_TAB = ' terminal'
const HISTORY_TAB = ' history'
const USAGE_TAB = ' usage'

const EMPTY_ROOM: RoomState = { entries: [], notes: [], agents: [] }

/** What the user is asked about an agent, in a dialog: to add one, to swap one or to remove one. */
type Asked = { kind: 'add' } | { kind: 'swap'; agent: string } | { kind: 'remove'; agent: string }

/**
 * A session: the room, where the user tells the agents what to do and
 * reads what each wrote; the whiteboard of notes; the terminals of the user
 * in the project folder; and the side of each agent.
 */
export function RoomScreen({
  session,
  catalogs: first,
  onClose,
  shown = true
}: {
  session: Session
  /** What the CLI of each agent offers, by CLI, as the form read it. */
  catalogs: Record<string, AgentCatalog>
  onClose: () => void
  /** Whether its tab is the one on screen: what agents ask permission for waits until it is. */
  shown?: boolean
}): React.JSX.Element {
  const [snapshot, setSnapshot] = useState(() => initialSnapshot(session))
  const [tab, setTab] = useState(ROOM_TAB)
  const [room, setRoom] = useState<RoomState>(EMPTY_ROOM)
  const [asked, setAsked] = useState<Asked>()
  /**
   * Every agent that is or was in the session, as the room knows them now:
   * agents come and leave while it runs. Before the room is read, those it
   * started with.
   */
  const agents: RoomAgent[] =
    room.agents.length > 0
      ? room.agents
      : session.agents.map((agent) => ({ ...agent, presence: 'present' }))
  const catalogs = useCatalogs(first, { ...session, agents }, snapshot)
  /** The terminals the user opened in the session, and the one on screen. */
  const [terminals, setTerminals] = useState<TerminalInfo[]>([])
  const [terminal, setTerminal] = useState<string>()

  useEffect(() => {
    const stop = window.api.onRoom((id, next) => {
      if (id === session.id) setRoom(next)
    })
    // What was said before the screen listened.
    void window.api.sessionRoom(session.id).then((next) => {
      if (next !== null) setRoom(next)
    })
    return stop
  }, [session.id])

  useEffect(() => {
    const stop = window.api.onSnapshot((next) => setSnapshot((now) => newerSnapshot(now, next)))
    // What happened before the screen listened: each agent is told of the room as the session starts.
    void window.api
      .sessionSnapshot(session.id)
      .then((next) => setSnapshot((now) => newerSnapshot(now, next)))
    return stop
  }, [session.id])

  useEffect(() => {
    // A terminal whose shell ended by itself, as after "exit", closes its tab.
    const stop = window.api.onTerminal((id, ended, event) => {
      if (id === session.id && event.kind === 'exit') forgetTerminal(ended)
    })
    // The terminals opened before the screen listened, as after the window is loaded again.
    void window.api.listTerminals(session.id).then((open) => {
      setTerminals(open)
      setTerminal((now) => now ?? open.at(-1)?.id)
    })
    return stop
  }, [session.id])

  /** Takes a terminal off the tabs; the one beside it shows when it was on screen. */
  function forgetTerminal(id: string): void {
    setTerminals((open) => {
      const left = open.filter((one) => one.id !== id)
      setTerminal((now) => (now === id ? left.at(-1)?.id : now))
      return left
    })
  }

  function openTerminal(): void {
    // The view tells the shell its real size as soon as it is on screen.
    window.api
      .openTerminal(session.id, 80, 24)
      .then((opened) => {
        setTerminals((open) => [...open, opened])
        setTerminal(opened.id)
      })
      .catch((error) => toast.error(errorText(error)))
  }

  function closeTerminal(id: string): void {
    forgetTerminal(id)
    runRequest(window.api.closeTerminal(session.id, id))
  }

  /** Shows a view of the session; the terminals open their first shell when they are empty. */
  function showTab(next: string): void {
    setTab(next)
    if (next === TERMINAL_TAB && terminals.length === 0) openTerminal()
  }

  /** Runs a request; what goes wrong shows in a notice, for a moment. */
  function runRequest(request: Promise<unknown>): void {
    request.catch((error) => toast.error(errorText(error)))
  }

  function closeSession(): void {
    // The window leaves the session even when its agents could not be stopped cleanly.
    void window.api.closeSession(session.id).finally(onClose)
  }

  // An agent that left has no side of its own: all it did is in the history.
  const gone = agents.filter((agent) => agent.presence === 'left')
  const side = agents.find((agent) => agent.name === tab && agent.presence !== 'left')
  const present = agents.filter((agent) => agent.presence === 'present')
  const askedAgent =
    asked === undefined || asked.kind === 'add'
      ? undefined
      : agents.find((agent) => agent.name === asked.agent)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SidebarProvider
        className="relative min-h-0 flex-1"
        style={{ '--sidebar-width': '14rem' } as React.CSSProperties}
      >
        <SessionSidebar
          views={[
            {
              key: ROOM_TAB,
              label: 'Room',
              tooltip: 'Room',
              icon: MessagesSquare
            },
            {
              key: WHITEBOARD_TAB,
              label: 'Whiteboard',
              tooltip: 'Whiteboard',
              icon: ClipboardList,
              ...(room.notes.length === 0 ? {} : { badge: room.notes.length })
            },
            {
              key: TERMINAL_TAB,
              label: 'Terminal',
              tooltip: 'Terminal',
              icon: SquareTerminal,
              ...(terminals.length < 2 ? {} : { badge: terminals.length })
            },
            {
              key: HISTORY_TAB,
              label: 'History',
              tooltip: 'History',
              icon: History,
              ...(gone.length === 0 ? {} : { badge: gone.length })
            },
            {
              key: USAGE_TAB,
              label: 'Dashboard',
              tooltip: 'Dashboard',
              icon: LayoutDashboard
            }
          ]}
          agents={agents.filter((agent) => agent.presence !== 'left')}
          snapshot={snapshot}
          tab={tab}
          unfenced={session.unfenced === true}
          onTab={showTab}
          onClose={closeSession}
          onAdd={() => setAsked({ kind: 'add' })}
          onBreak={(agent) => runRequest(window.api.startAgentBreak(session.id, agent))}
          onSwap={(agent) => setAsked({ kind: 'swap', agent })}
          onRemove={(agent) => setAsked({ kind: 'remove', agent })}
        />

        <main className={PANEL}>
          {tab === WHITEBOARD_TAB ? (
            <NotesPanel
              notes={room.notes}
              agents={agents}
              onWrite={(text) =>
                window.api.writeNote(session.id, text).catch((error) => {
                  toast.error(errorText(error))
                  throw error
                })
              }
              onRemove={(note) => runRequest(window.api.removeNote(session.id, note))}
            />
          ) : tab === TERMINAL_TAB ? (
            <TerminalPanel
              session={session.id}
              terminals={terminals}
              active={terminal}
              onChoose={setTerminal}
              onOpen={openTerminal}
              onClose={closeTerminal}
            />
          ) : tab === HISTORY_TAB ? (
            <HistoryPanel agents={gone} entries={room.entries} snapshot={snapshot} />
          ) : tab === USAGE_TAB ? (
            <UsagePanel agents={agents} snapshot={snapshot} catalogs={catalogs} />
          ) : side === undefined ? (
            <Room
              entries={room.entries}
              agents={agents}
              snapshot={snapshot}
              onSend={(to, text) => runRequest(window.api.sendRoomMessage(session.id, to, text))}
              onHandOver={(from, to) => runRequest(window.api.handOverWork(session.id, from, to))}
            />
          ) : (
            <AgentChat
              key={side.name}
              agent={side}
              view={
                snapshot.agents[side.name] ?? {
                  status: 'waiting',
                  activity: [],
                  setting: { model: side.model, effort: side.effort, mode: side.mode }
                }
              }
              {...(side.presence === 'joining'
                ? { closed: `${side.name} is not in the session yet.` }
                : {})}
              catalog={catalogs[side.brand]}
              // What is said here is said in the room too: the agent is told it alone got it.
              onSay={(text) =>
                runRequest(window.api.sendRoomMessage(session.id, [side.name], text))
              }
              onStop={() => runRequest(window.api.stopAgent(session.id, side.name))}
              onConfigure={(change) =>
                runRequest(window.api.configureAgent(session.id, side.name, change))
              }
            />
          )}
        </main>
      </SidebarProvider>

      {shown && (
        <PermissionDialog
          agents={agents}
          snapshot={snapshot}
          onAnswer={(agent, id, allow) =>
            runRequest(window.api.answerPermission(session.id, agent, id, allow))
          }
        />
      )}

      {asked?.kind === 'add' && (
        <AgentDialog
          title="Add an agent"
          description="It joins the session now: it is told what the others were told at the start, and to read the whiteboard and the room. The others are told that it came."
          submit="Add agent"
          taken={agents.map((agent) => agent.name)}
          onSubmit={(agent) => window.api.addAgent(session.id, agent)}
          onClose={() => setAsked(undefined)}
        />
      )}
      {asked?.kind === 'swap' && askedAgent !== undefined && (
        <AgentDialog
          title={`Swap ${askedAgent.name}`}
          description={`A new agent takes the place of ${askedAgent.name}. ${askedAgent.name} leaves for good once the new one is in, and its conversation in its CLI is deleted; it stays when the new one cannot start.`}
          submit="Swap"
          taken={agents.map((agent) => agent.name)}
          handOver={{
            from: askedAgent.name,
            note:
              askedAgent.presence === 'present'
                ? `${askedAgent.name} writes the handover in a last turn, before the new agent starts.`
                : `${askedAgent.name} cannot write now: the new agent gets what the app kept of its work.`
          }}
          onSubmit={(agent, handOver) =>
            window.api.swapAgent(session.id, askedAgent.name, agent, handOver)
          }
          onClose={() => setAsked(undefined)}
        />
      )}
      {asked?.kind === 'remove' && askedAgent !== undefined && (
        <RemoveDialog
          agent={askedAgent.name}
          others={present.map((agent) => agent.name).filter((name) => name !== askedAgent.name)}
          canWrite={askedAgent.presence === 'present'}
          onRemove={(to) => runRequest(window.api.removeAgent(session.id, askedAgent.name, to))}
          onClose={() => setAsked(undefined)}
        />
      )}
    </div>
  )
}
