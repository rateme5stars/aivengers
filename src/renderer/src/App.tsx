import { useState } from 'react'
import type { Project } from '@shared/api'
import { AppLogo } from '@/components/app-logo'
import { ThemeMenu } from '@/components/theme-menu'
import { ProjectScreen } from '@/screens/project-screen'
import { ProjectsScreen } from '@/screens/projects-screen'

function App(): React.JSX.Element {
  // The project open on screen; none shows the list of projects.
  const [project, setProject] = useState<Project | null>(null)

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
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
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {project ? (
          <ProjectScreen project={project} onBack={() => setProject(null)} />
        ) : (
          <ProjectsScreen onOpen={setProject} />
        )}
      </div>
    </div>
  )
}

export default App
