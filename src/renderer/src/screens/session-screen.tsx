import { useEffect, useRef, useState } from 'react'
import { EllipsisVertical, LoaderCircle, MessagesSquare, Square } from 'lucide-react'
import type { AgentCatalog, Project, Session, SessionSnapshot } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import { AppLogo } from '@/components/app-logo'
import { AgentChat } from '@/components/session/agent-chat'
import { Discussion } from '@/components/session/discussion'
import { PermissionDialog } from '@/components/session/permission-dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger
} from '@/components/ui/sidebar'
import { useTheme } from '@/hooks/use-theme'
import { agentColor } from '@/lib/agents'
import { errorText } from '@/lib/errors'
import type { Theme } from '@/lib/theme'

const PANEL = 'mt-0 flex min-h-0 min-w-0 flex-1 flex-col'

/** The foot of the sidebar: the app and the project, with a menu for how the window looks. */
function SessionFooter({ project }: { project: Project }): React.JSX.Element {
  const { theme, setTheme } = useTheme()
  return (
    <SidebarFooter className="border-t">
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton size="lg" aria-label="AIvengers: theme" title={project.path}>
                {/* In a frame of its own: the button would size a bare icon as a small one. */}
                <div className="flex aspect-square size-8 items-center justify-center">
                  <AppLogo className="size-6" />
                </div>
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate text-sm font-semibold">AIvengers</span>
                  <span className="truncate text-xs text-muted-foreground">{project.name}</span>
                </div>
                <EllipsisVertical className="ml-auto" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="end" className="min-w-44">
              <DropdownMenuLabel>Theme</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={theme}
                onValueChange={(value) => setTheme(value as Theme)}
              >
                <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarFooter>
  )
}

/** Before the first news of the main process: every agent waits, with what was chosen for it. */
function initialSnapshot(session: Session): SessionSnapshot {
  return {
    session: session.id,
    version: 0,
    agents: Object.fromEntries(
      session.agents.map(({ name, model, effort, mode }) => [
        name,
        { status: 'waiting', activity: [], setting: { model, effort, mode } }
      ])
    )
  }
}

/**
 * Of two snapshots, the newer: they may come out of order. A snapshot of
 * another session that runs at the same time is not this one's.
 */
const newerSnapshot = (now: SessionSnapshot, next: SessionSnapshot | null): SessionSnapshot =>
  next !== null && next.session === now.session && next.version >= now.version ? next : now

/**
 * What the CLI of each agent offers, asked again after each turn that ends:
 * a turn uses some of the plan.
 */
function useCatalogs(
  first: Record<string, AgentCatalog>,
  session: Session,
  snapshot: SessionSnapshot
): Record<string, AgentCatalog> {
  const [catalogs, setCatalogs] = useState(first)
  // The turns each CLI has ended, as "claude:2 agy:0": it changes when one more ends.
  const all = [...session.agents, ...(session.secretary === undefined ? [] : [session.secretary])]
  const ended = [...new Set(all.map((agent) => agent.brand))]
    .map((brand) => {
      const turns = all
        .filter((agent) => agent.brand === brand)
        .flatMap((agent) => snapshot.agents[agent.name]?.activity ?? [])
        .filter((entry) => entry.kind === 'turn_end').length
      return `${brand}:${turns}`
    })
    .join(' ')
  /**
   * What `ended` was when the CLIs were last asked. A CLI the form did not
   * read, as when a kept session opens again, is asked at once.
   */
  const asked = useRef(
    ended
      .split(' ')
      .map((pair) => (pair.split(':')[0] in first ? pair : `${pair.split(':')[0]}:unread`))
      .join(' ')
  )
  useEffect(() => {
    const before = new Map(
      asked.current.split(' ').map((pair) => pair.split(':') as [string, string])
    )
    asked.current = ended
    for (const [brand, turns] of ended.split(' ').map((pair) => pair.split(':'))) {
      if (before.get(brand) === turns) continue
      window.api
        .readCatalog(brand)
        .then((catalog) => setCatalogs((now) => ({ ...now, [brand]: catalog })))
        // The plan limits are an extra: without new ones the old ones stay.
        .catch(() => undefined)
    }
  }, [ended])
  return catalogs
}

/**
 * A session: the discussion, with the goal as the user's first message, and
 * the side of each agent, where the user talks to it alone.
 */
export function SessionScreen({
  session,
  catalogs: first,
  onClose,
  shown = true
}: {
  session: Session
  /** What the CLI of each agent offers, by CLI, as the form read it. */
  catalogs: Record<string, AgentCatalog>
  onClose: () => void
  /**
   * Whether its tab is the one on screen. A session in a tab behind goes on;
   * what its agents ask permission for waits until the user comes to it.
   */
  shown?: boolean
}): React.JSX.Element {
  const [snapshot, setSnapshot] = useState(() => initialSnapshot(session))
  const catalogs = useCatalogs(first, session, snapshot)
  /** "discussion", or the name of the agent whose side shows. */
  const [tab, setTab] = useState('discussion')
  const [problem, setProblem] = useState<string>()

  useEffect(() => {
    const stop = window.api.onSnapshot((next) => setSnapshot((now) => newerSnapshot(now, next)))
    // What happened before the screen listened: the agents get the goal as the session starts.
    void window.api
      .sessionSnapshot(session.id)
      .then((next) => setSnapshot((now) => newerSnapshot(now, next)))
    return stop
  }, [session.id])

  /** Runs a request; what goes wrong shows above the panel. */
  function runRequest(request: Promise<unknown>): void {
    setProblem(undefined)
    request.catch((error) => setProblem(errorText(error)))
  }

  function closeSession(): void {
    // The window leaves the session even when its agents could not be stopped cleanly.
    void window.api.closeSession(session.id).finally(onClose)
  }

  // The secretary is in sight once it has started.
  const { secretary } = session
  const inSight = [
    ...session.agents,
    ...(secretary !== undefined && snapshot.agents[secretary.name] !== undefined ? [secretary] : [])
  ]
  const side = inSight.find((agent) => agent.name === tab)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2 text-sm">
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={closeSession}>
            <Square data-icon="inline-start" />
            Close session
          </Button>
        </div>
      </div>

      <SidebarProvider
        className="relative min-h-0 flex-1"
        style={{ '--sidebar-width': '14rem' } as React.CSSProperties}
      >
        {/* The sidebar fills this row, under the status bar, and not the window. */}
        <Sidebar collapsible="icon" className="absolute h-full">
          <SidebarHeader>
            <SidebarTrigger aria-label="Collapse or expand the sidebar" />
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <nav aria-label="Session views">
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      tooltip="Discussion"
                      isActive={tab === 'discussion'}
                      aria-current={tab === 'discussion' ? 'page' : undefined}
                      onClick={() => setTab('discussion')}
                    >
                      <MessagesSquare />
                      <span>Discussion</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  {inSight.map((agent) => {
                    const status = snapshot.agents[agent.name]?.status ?? 'waiting'
                    return (
                      <SidebarMenuItem key={agent.name}>
                        <SidebarMenuButton
                          tooltip={agent.name}
                          isActive={tab === agent.name}
                          aria-current={tab === agent.name ? 'page' : undefined}
                          onClick={() => setTab(agent.name)}
                        >
                          {status === 'working' ? (
                            <LoaderCircle
                              className="animate-spin motion-reduce:animate-none"
                              style={{ color: agentColor(agent.brand) }}
                            />
                          ) : (
                            <AgentLogo
                              agent={agent.brand}
                              style={{ color: agentColor(agent.brand) }}
                            />
                          )}
                          <span>{agent.name}</span>
                        </SidebarMenuButton>
                        <SidebarMenuBadge className="font-normal text-muted-foreground">
                          {status}
                        </SidebarMenuBadge>
                      </SidebarMenuItem>
                    )
                  })}
                </SidebarMenu>
              </nav>
            </SidebarGroup>
          </SidebarContent>
          <SessionFooter project={session.project} />
        </Sidebar>

        <main className={PANEL}>
          {problem !== undefined && (
            <Alert variant="destructive" className="m-4 mb-0 w-auto">
              <AlertDescription>{problem}</AlertDescription>
            </Alert>
          )}
          {side === undefined ? (
            <Discussion
              messages={[
                {
                  seq: 1,
                  body: session.goal,
                  time: session.startedAt,
                  ...(session.files === undefined ? {} : { files: session.files })
                }
              ]}
            />
          ) : (
            <AgentChat
              key={side.name}
              agent={side}
              view={snapshot.agents[side.name] ?? initialSnapshot(session).agents[side.name]}
              catalog={catalogs[side.brand]}
              onSay={(text) => runRequest(window.api.sendUserMessage(session.id, side.name, text))}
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
          agents={inSight}
          snapshot={snapshot}
          onAnswer={(agent, id, allow) =>
            runRequest(window.api.answerPermission(session.id, agent, id, allow))
          }
        />
      )}
    </div>
  )
}
