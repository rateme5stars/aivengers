import { useEffect, useState } from 'react'
import { ClipboardList, MessagesSquare } from 'lucide-react'
import { toast } from 'sonner'
import type { AgentCatalog, RoomState, Session } from '@shared/api'
import { AgentChat } from '@/components/session/agent-chat'
import { NotesPanel } from '@/components/session/notes-panel'
import { PermissionDialog } from '@/components/session/permission-dialog'
import { Room } from '@/components/session/room'
import { SessionSidebar } from '@/components/session/session-sidebar'
import { SidebarProvider } from '@/components/ui/sidebar'
import { useCatalogs } from '@/hooks/use-catalogs'
import { errorText } from '@/lib/errors'
import { initialSnapshot, newerSnapshot } from '@/lib/snapshots'

const PANEL = 'mt-0 flex min-h-0 min-w-0 flex-1 flex-col'

/** The views that are no agent's own side. No agent has these names: a name starts with no space. */
const ROOM_TAB = ' room'
const WHITEBOARD_TAB = ' whiteboard'

const EMPTY_ROOM: RoomState = { entries: [], notes: [] }

/**
 * A session: the room, where the user tells the agents what to do and
 * reads what each wrote; the whiteboard of notes; and the side of each agent.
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
  const catalogs = useCatalogs(first, session, snapshot)
  const [tab, setTab] = useState(ROOM_TAB)
  const [room, setRoom] = useState<RoomState>(EMPTY_ROOM)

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

  /** Runs a request; what goes wrong shows in a notice, for a moment. */
  function runRequest(request: Promise<unknown>): void {
    request.catch((error) => toast.error(errorText(error)))
  }

  function closeSession(): void {
    // The window leaves the session even when its agents could not be stopped cleanly.
    void window.api.closeSession(session.id).finally(onClose)
  }

  const side = session.agents.find((agent) => agent.name === tab)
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
            }
          ]}
          agents={session.agents}
          snapshot={snapshot}
          tab={tab}
          onTab={setTab}
          onClose={closeSession}
        />

        <main className={PANEL}>
          {tab === WHITEBOARD_TAB ? (
            <NotesPanel
              notes={room.notes}
              agents={session.agents}
              onWrite={(text) =>
                window.api.writeNote(session.id, text).catch((error) => {
                  toast.error(errorText(error))
                  throw error
                })
              }
              onRemove={(note) => runRequest(window.api.removeNote(session.id, note))}
            />
          ) : side === undefined ? (
            <Room
              entries={room.entries}
              agents={session.agents}
              snapshot={snapshot}
              onSend={(agents, text) =>
                runRequest(window.api.sendRoomMessage(session.id, agents, text))
              }
            />
          ) : (
            <AgentChat
              key={side.name}
              agent={side}
              view={snapshot.agents[side.name] ?? initialSnapshot(session).agents[side.name]}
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
          agents={session.agents}
          snapshot={snapshot}
          onAnswer={(agent, id, allow) =>
            runRequest(window.api.answerPermission(session.id, agent, id, allow))
          }
        />
      )}
    </div>
  )
}
