import { useEffect, useState } from 'react'
import { LoaderCircle, Plus, ShieldQuestion, X } from 'lucide-react'
import type { AgentCatalog, Project, Session } from '@shared/api'
import { AppLogo } from '@/components/app-logo'
import { ThemeMenu } from '@/components/theme-menu'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { ProjectScreen } from '@/screens/project-screen'
import { ProjectsScreen } from '@/screens/projects-screen'
import { RoomScreen } from '@/screens/room-screen'
import { SessionScreen } from '@/screens/session-screen'

/**
 * A tab of the window: the list of projects, one project, or the session
 * that runs in it. A project is open in one tab at most, so that it runs one
 * session at a time.
 */
interface Tab {
  key: string
  /** The project open in it; none shows the list of projects. */
  project: Project | null
  /** The session in it, with what the CLI of each agent offers; it covers its project. */
  open: { session: Session; catalogs: Record<string, AgentCatalog> } | null
}

const newBlankTab = (): Tab => ({ key: crypto.randomUUID(), project: null, open: null })

/** Whether the agents of a running session work, and whether one asks permission. */
interface Busy {
  working: boolean
  asking: boolean
}

/** What the agents of each running session do, by the session's id, for the tabs behind. */
function useSessionActivity(): Record<string, Busy> {
  const [busy, setBusy] = useState<Record<string, Busy>>({})
  useEffect(
    () =>
      // The main process sends the snapshots in order: the last one is the news.
      window.api.onSnapshot((snapshot) => {
        const agents = Object.values(snapshot.agents)
        setBusy((now) => ({
          ...now,
          [snapshot.session]: {
            working: agents.some((agent) => agent.status === 'working'),
            asking: agents.some((agent) => (agent.permissions ?? []).length > 0)
          }
        }))
      }),
    []
  )
  return busy
}

function App(): React.JSX.Element {
  const [tabs, setTabs] = useState<Tab[]>(() => [newBlankTab()])
  const [active, setActive] = useState(() => tabs[0].key)
  const busy = useSessionActivity()

  const change = (key: string, next: Partial<Tab>): void =>
    setTabs((now) => now.map((tab) => (tab.key === key ? { ...tab, ...next } : tab)))

  function addTab(): void {
    const tab = newBlankTab()
    setTabs((now) => [...now, tab])
    setActive(tab.key)
  }

  /** Opens a project in a tab, or goes to the tab it is open in: then this tab goes. */
  function openProjectInTab(key: string, project: Project): void {
    const there = tabs.find((tab) => tab.key !== key && tab.project?.path === project.path)
    if (there === undefined) return change(key, { project })
    setTabs((now) => now.filter((tab) => tab.key !== key))
    setActive(there.key)
  }

  /** Closes a tab, and the session in it: its agents stop, and it is kept. */
  function closeTab(key: string): void {
    const tab = tabs.find((each) => each.key === key)
    if (tab?.open) void window.api.closeSession(tab.open.session.id).catch(() => undefined)
    const index = tabs.findIndex((each) => each.key === key)
    const rest = tabs.filter((each) => each.key !== key)
    // The window always has a tab: closing the last one leaves the list of projects.
    const left = rest.length > 0 ? rest : [newBlankTab()]
    setTabs(left)
    if (key === active) setActive(left[Math.min(index, left.length - 1)].key)
  }

  /** A project left the list: the other tabs it is open in go, with what runs in them. */
  function closeTabsOfProject(key: string, path: string): void {
    const left = tabs.filter((tab) => tab.key === key || tab.project?.path !== path)
    setTabs(left)
  }

  return (
    <TooltipProvider>
      <div className="flex h-screen flex-col bg-background text-foreground">
        <header className="flex shrink-0 items-center gap-3 border-b px-4 py-2">
          <h1 className="flex shrink-0 items-center gap-2 text-base font-semibold">
            <AppLogo className="size-6" />
            AIvengers
          </h1>
          <nav aria-label="Tabs" className="flex min-w-0 items-center gap-1 overflow-x-auto">
            {tabs.map((tab) => {
              const label = tab.project?.name ?? 'Projects'
              const state = tab.open ? busy[tab.open.session.id] : undefined
              return (
                <div
                  key={tab.key}
                  className={cn(
                    'flex shrink-0 items-center rounded-md border',
                    tab.key === active ? 'bg-muted' : 'border-transparent'
                  )}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-current={tab.key === active ? 'page' : undefined}
                    title={tab.project?.path}
                    className="max-w-48 hover:bg-transparent"
                    onClick={() => setActive(tab.key)}
                  >
                    {state?.asking ? (
                      <ShieldQuestion data-icon="inline-start" className="text-destructive" />
                    ) : (
                      state?.working && (
                        <LoaderCircle
                          data-icon="inline-start"
                          className="animate-spin motion-reduce:animate-none"
                        />
                      )
                    )}
                    <span className="truncate">{label}</span>
                    {(state?.asking || state?.working) && (
                      <span className="sr-only">
                        {state.asking ? ', an agent asks permission' : ', agents at work'}
                      </span>
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Close the tab ${label}`}
                    className="mr-1 text-muted-foreground"
                    onClick={() => closeTab(tab.key)}
                  >
                    <X />
                  </Button>
                </div>
              )
            })}
          </nav>
          <Button variant="ghost" size="icon-sm" aria-label="New tab" onClick={addTab}>
            <Plus />
          </Button>
          <div className="ml-auto shrink-0">
            <ThemeMenu />
          </div>
        </header>
        {/* Every tab stays: a session behind goes on, and a form keeps what was typed. */}
        {tabs.map((tab) => (
          <div key={tab.key} hidden={tab.key !== active} className="flex min-h-0 flex-1 flex-col">
            {tab.open !== null ? (
              // Closing a session goes back to its project.
              tab.open.session.mode === 'free' ? (
                <RoomScreen
                  session={tab.open.session}
                  catalogs={tab.open.catalogs}
                  shown={tab.key === active}
                  onClose={() => change(tab.key, { open: null })}
                />
              ) : (
                <SessionScreen
                  session={tab.open.session}
                  catalogs={tab.open.catalogs}
                  shown={tab.key === active}
                  onClose={() => change(tab.key, { open: null })}
                />
              )
            ) : (
              <div className="relative min-h-0 flex-1 overflow-y-auto">
                {tab.project ? (
                  <ProjectScreen
                    project={tab.project}
                    onBack={() => change(tab.key, { project: null })}
                    onStart={(session, catalogs) =>
                      change(tab.key, { open: { session, catalogs } })
                    }
                  />
                ) : (
                  <ProjectsScreen
                    onOpen={(project) => openProjectInTab(tab.key, project)}
                    onRemoved={(path) => closeTabsOfProject(tab.key, path)}
                  />
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {/* The short notices of every screen, such as a request that could not be done. */}
      <Toaster position="top-center" richColors closeButton />
    </TooltipProvider>
  )
}

export default App
