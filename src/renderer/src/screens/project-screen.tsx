import { useCallback, useEffect, useId, useState } from 'react'
import { ArrowLeft, MessagesSquare, Play } from 'lucide-react'
import {
  MIN_AGENTS,
  type AgentCatalog,
  type Project,
  type Session,
  type SessionInfo
} from '@shared/api'
import { AgentCards } from '@/components/agent-cards'
import { FileDrop } from '@/components/file-drop'
import { ProjectFiles } from '@/components/project-files'
import { SessionList } from '@/components/session-list'
import { StartProblems } from '@/components/start-problems'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { emptyFields, nameProblem, type FormAgent } from '@/lib/agent-choice'
import { errorText } from '@/lib/errors'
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
  onBack,
  onStart
}: {
  project: Project
  onBack: () => void
  /**
   * Shows a session that started or opened again, with what the CLI of each
   * of its agents offers, as far as the form read it.
   */
  onStart: (session: Session, catalogs: Record<string, AgentCatalog>) => void
}): React.JSX.Element {
  const id = useId()
  /** Whether the form of a new session shows: the screen of the project comes first. */
  const [setting, setSetting] = useState(false)
  const [shared, setShared] = useState('')
  /** The files every agent gets with the goal, where they are on this computer. */
  const [files, setFiles] = useState<string[]>([])
  /** The agents of the session to start: as many as the user adds, on any CLI. */
  const [agents, setAgents] = useState<FormAgent[]>([])
  /** While the main process checks a start. */
  const [busy, setBusy] = useState(false)
  /** Why the last start, opening or deletion failed, and which it was; null when none did. */
  const [problems, setProblems] = useState<string[] | null>(null)
  const [failed, setFailed] = useState<string>()
  /** Shows why the paths closed to the agents could not be kept. */
  const closingFailed = useCallback((message: string) => {
    setFailed('The closed paths could not be kept')
    setProblems([message])
  }, [])
  /** The kept sessions of the project; undefined until they are read. */
  const [sessions, setSessions] = useState<SessionInfo[]>()
  const [deleting, setDeleting] = useState<string>()

  useEffect(() => {
    let live = true
    window.api
      .listSessions(project.path)
      .then((list) => live && setSessions(list))
      // Without the list, a new session can still start.
      .catch(() => live && setSessions([]))
    return () => {
      live = false
    }
  }, [project.path])

  /** Shows why something done with a session failed. */
  function fail(what: string, reasons: string[]): void {
    setFailed(what)
    setProblems(reasons)
  }

  function open(session: string): void {
    setBusy(true)
    window.api
      .openSession(session)
      .then((opened) => onStart(opened, {}))
      .catch((error: unknown) => fail('The session could not open', [errorText(error)]))
      .finally(() => setBusy(false))
  }

  function rename(session: string, title: string): void {
    window.api
      .renameSession(session, title)
      .then((info) => setSessions((list) => list?.map((one) => (one.id === info.id ? info : one))))
      .catch((error: unknown) => fail('The session could not be renamed', [errorText(error)]))
  }

  function remove(session: string): void {
    setBusy(true)
    setDeleting(session)
    window.api
      .deleteSession(session)
      .then(() => setSessions((list) => list?.filter((one) => one.id !== session)))
      .catch((error: unknown) => fail('The session could not be deleted', [errorText(error)]))
      .finally(() => {
        setBusy(false)
        setDeleting(undefined)
      })
  }

  /** The first thing the start waits for, in the order of the page; none when it is ready. */
  const missing =
    shared.trim() === ''
      ? 'Write what you want.'
      : agents.length < MIN_AGENTS
        ? `Add ${MIN_AGENTS} agents or more.`
        : agents.some((agent) => nameProblem(agents, agent) !== undefined)
          ? 'Give each agent a name of its own.'
          : agents.some((agent) => emptyFields(agent.catalog, agent.choice).length > 0)
            ? 'Choose every field left empty.'
            : undefined
  const ready = missing === undefined

  function start(event: React.FormEvent): void {
    event.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    window.api
      .startSession({
        project,
        goal: shared,
        ...(files.length > 0 ? { files } : {}),
        agents: agents.map(({ brand, name, choice, context, files }) => ({
          brand,
          name,
          ...choice,
          // What only this agent is told and given, when there is something.
          ...(context.trim() === '' ? {} : { context }),
          ...(files.length === 0 ? {} : { files })
        }))
      })
      .then((result) =>
        'problems' in result
          ? fail('The session could not start', result.problems)
          : onStart(
              result.session,
              Object.fromEntries(agents.map((agent) => [agent.brand, agent.catalog]))
            )
      )
      // Whatever goes wrong comes back in the same dialog.
      .catch((error: unknown) => fail('The session could not start', [errorText(error)]))
      .finally(() => setBusy(false))
  }

  function openForm(): void {
    // The cards look for the CLIs again, and the user adds the agents anew.
    setAgents([])
    setSetting(true)
  }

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
        {/* On the right of the title: what is still missing, and the start. */}
        {setting && (
          <div className="ml-auto flex shrink-0 items-center gap-3">
            {missing !== undefined && <p className="text-sm text-muted-foreground">{missing}</p>}
            <Button type="submit" form={`${id}-form`} disabled={!ready || busy}>
              <Play data-icon="inline-start" />
              Start session
            </Button>
          </div>
        )}
      </div>

      {/* On the screen of the project: its files on the left, its sessions and the start of a new one on the right. */}
      {!setting && (
        <div className="flex flex-col gap-6 lg:grid lg:min-h-[28rem] lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
          <ProjectFiles key={project.path} dir={project.path} onError={closingFailed} />
          {/* Beside the files, this column is as tall as they are: the start of a new session stays in view at
              its foot, and the sessions scroll above it. */}
          <div className="min-w-0 lg:relative">
            <div className="flex flex-col gap-6 lg:absolute lg:inset-0">
              <div className="flex flex-col gap-6 lg:min-h-0 lg:overflow-y-auto lg:*:shrink-0">
                <SessionList
                  sessions={sessions ?? []}
                  busy={busy}
                  deleting={deleting}
                  onOpen={open}
                  onRename={rename}
                  onDelete={remove}
                />
              </div>
              <div className="shrink-0">
                <NewSession onChoose={openForm} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* The form stays while the user chooses again, so that nothing typed is lost. */}
      <form id={`${id}-form`} className="flex flex-col gap-6" hidden={!setting} onSubmit={start}>
        <Card>
          <CardHeader>
            <CardTitle>Idea</CardTitle>
            <CardDescription>
              Every agent sees this text and the files with it. Give as much or as little as you
              know: the agents ask what only you can say, and the session ends with a plan of the
              project.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-shared`}>What you want</Label>
              <FileDrop who="every agent" files={files} onChange={setFiles}>
                <Textarea
                  id={`${id}-shared`}
                  className="max-h-80"
                  required
                  value={shared}
                  onChange={(event) => setShared(event.target.value)}
                  placeholder="Describe what you want. Name a technology or a rule only if you want to fix it."
                />
              </FileDrop>
            </div>
          </CardContent>
        </Card>

        {/* Mounted each time the form opens: the agents are looked for anew. */}
        {setting && <AgentCards agents={agents} setAgents={setAgents} />}
      </form>

      <StartProblems problems={problems} title={failed} onClose={() => setProblems(null)} />
    </main>
  )
}
