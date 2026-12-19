import { ArrowLeft } from 'lucide-react'
import type { Project } from '@shared/api'
import { Button } from '@/components/ui/button'

/** The screen of one project. It holds nothing more yet. */
export function ProjectScreen({
  project,
  onBack
}: {
  project: Project
  onBack: () => void
}): React.JSX.Element {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-6">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="Back to projects" onClick={onBack}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{project.name}</h2>
          <p className="truncate text-sm text-muted-foreground">{project.path}</p>
        </div>
      </div>
    </main>
  )
}
