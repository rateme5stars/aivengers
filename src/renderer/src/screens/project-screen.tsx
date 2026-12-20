import { useId, useState } from 'react'
import { ArrowLeft, MessagesSquare } from 'lucide-react'
import type { Project } from '@shared/api'
import { AgentCards } from '@/components/agent-cards'
import { ProjectFiles } from '@/components/project-files'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

/** The first step of a setup: the card that opens the form of a new session. */
function NewSession({ onChoose }: { onChoose: () => void }): React.JSX.Element {
  return (
    // The whole card is the button's target: the button stretches over it.
    <Card className="relative border transition-colors hover:border-primary/60 has-[:focus-visible]:border-ring has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessagesSquare className="size-5 text-muted-foreground" aria-hidden />
          <button
            type="button"
            className="outline-none after:absolute after:inset-0 after:rounded-[inherit]"
            aria-describedby="new-session"
            onClick={onChoose}
          >
            New session
          </button>
        </CardTitle>
        <CardDescription id="new-session">
          You give an idea. The agents ask what only you can say, discuss it, and write the plan of
          the project. The session ends when you approve the plan.
        </CardDescription>
      </CardHeader>
    </Card>
  )
}

/** The screen of one project, and the form of a new session. */
export function ProjectScreen({
  project,
  onBack
}: {
  project: Project
  onBack: () => void
}): React.JSX.Element {
  const id = useId()
  /** Whether the form of a new session shows: the screen of the project comes first. */
  const [setting, setSetting] = useState(false)
  const [shared, setShared] = useState('')

  return (
    <main
      className={cn('mx-auto flex w-full flex-col gap-6 p-6', setting ? 'max-w-5xl' : 'max-w-7xl')}
    >
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label={setting ? 'Back to the project' : 'Back to projects'}
          onClick={setting ? () => setSetting(false) : onBack}
        >
          <ArrowLeft />
        </Button>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{project.name}</h2>
          <p className="truncate text-sm text-muted-foreground">{project.path}</p>
        </div>
      </div>

      {/* On the screen of the project: its files on the left, the start of a new session on the right. */}
      {!setting && (
        <div className="flex flex-col gap-6 lg:grid lg:min-h-[28rem] lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
          <ProjectFiles key={project.path} dir={project.path} />
          {/* Beside the files, this column is as tall as they are. */}
          <div className="min-w-0 lg:relative">
            <div className="flex flex-col gap-6 lg:absolute lg:inset-0">
              <div className="shrink-0">
                <NewSession onChoose={() => setSetting(true)} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* The form stays while the user chooses again, so that nothing typed is lost. */}
      <form className="flex flex-col gap-6" hidden={!setting}>
        <Card>
          <CardHeader>
            <CardTitle>Idea</CardTitle>
            <CardDescription>
              Every agent sees this text. Give as much or as little as you know: the agents ask what
              only you can say, and the session ends with a plan of the project.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-shared`}>What you want</Label>
              <Textarea
                id={`${id}-shared`}
                className="max-h-80"
                required
                value={shared}
                onChange={(event) => setShared(event.target.value)}
                placeholder="Describe what you want. Name a technology or a rule only if you want to fix it."
              />
            </div>
          </CardContent>
        </Card>

        {/* Mounted each time the form opens: the agents are looked for anew. */}
        {setting && <AgentCards />}
      </form>
    </main>
  )
}
