import { useState } from 'react'
import type { AgentCatalog, Project, Session } from '@shared/api'
import { AppLogo } from '@/components/app-logo'
import { ThemeMenu } from '@/components/theme-menu'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ProjectScreen } from '@/screens/project-screen'
import { ProjectsScreen } from '@/screens/projects-screen'
import { SessionScreen } from '@/screens/session-screen'

function App(): React.JSX.Element {
  // The project open on screen; none shows the list of projects.
  const [project, setProject] = useState<Project | null>(null)
  // The session on screen, with what the CLI of each agent offers; it covers its project.
  const [open, setOpen] = useState<{
    session: Session
    catalogs: Record<string, AgentCatalog>
  } | null>(null)

  return (
    <TooltipProvider>
      <div className="flex h-screen flex-col bg-background text-foreground">
        {/* A session has the app's name and the theme at the foot of its sidebar. */}
        {open === null && (
          <header className="flex shrink-0 items-center gap-3 border-b px-4 py-2">
            <h1 className="flex items-center gap-2 text-base font-semibold">
              <AppLogo className="size-6" />
              AIvengers
            </h1>
            {project && (
              <span className="truncate text-sm text-muted-foreground" title={project.path}>
                {project.name}
              </span>
            )}
            <div className="ml-auto">
              <ThemeMenu />
            </div>
          </header>
        )}
        {open !== null ? (
          // Closing a session goes back to its project.
          <SessionScreen
            session={open.session}
            catalogs={open.catalogs}
            onClose={() => setOpen(null)}
          />
        ) : (
          <div className="relative min-h-0 flex-1 overflow-y-auto">
            {project ? (
              <ProjectScreen
                project={project}
                onBack={() => setProject(null)}
                onStart={(session, catalogs) => setOpen({ session, catalogs })}
              />
            ) : (
              <ProjectsScreen onOpen={setProject} />
            )}
          </div>
        )}
      </div>
    </TooltipProvider>
  )
}

export default App
