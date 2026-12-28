import { useCallback, useEffect, useId, useState } from 'react'
import { ArrowLeft, MessagesSquare, Play, Sprout, Wrench } from 'lucide-react'
import {
  MIN_AGENTS,
  type AgentCatalog,
  type Project,
  type Session,
  type SessionInfo
} from '@shared/api'
import { AgentCards } from '@/components/agent-cards'
import { FenceChoice } from '@/components/fence-choice'
import { FileDrop } from '@/components/file-drop'
import { ProjectFiles } from '@/components/project-files'
import { SessionList } from '@/components/session-list'
import { StartProblems } from '@/components/start-problems'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { emptyFields, nameProblem, type FormAgent } from '@/lib/agent-choice'
import { errorText } from '@/lib/errors'
import { cn } from '@/lib/utils'

/** A way to work that the app does not have yet: its card is there, and cannot be chosen. */
function ComingSoon({
  icon: Icon,
  title,
  children
}: {
  icon: typeof Sprout
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Card className="border opacity-60">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <Icon className="size-5 text-muted-foreground" aria-hidden />
          {title}
          <Badge variant="secondary">Coming soon</Badge>
        </CardTitle>
        <CardDescription>{children}</CardDescription>
      </CardHeader>
    </Card>
  )
}

/** The first step of a setup: how the new session works, one card for each way. */
function ModeChoice({ busy, onFree }: { busy: boolean; onFree: () => void }): React.JSX.Element {
  return (
    <section aria-labelledby="new-session" className="flex flex-col gap-3">
      <h3 id="new-session" className="text-base font-semibold">
        New session
      </h3>
      <div className="grid gap-4 md:grid-cols-3">
        {/* The whole card is the button's target: the button stretches over it. */}
        <Card className="relative border transition-colors hover:border-primary/60 has-[:focus-visible]:border-ring has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessagesSquare className="size-5 text-muted-foreground" aria-hidden />
              <button
                type="button"
                className="outline-none after:absolute after:inset-0 after:rounded-[inherit]"
                aria-describedby="mode-free"
                disabled={busy}
                onClick={onFree}
              >
                Free
              </button>
            </CardTitle>
            <CardDescription id="mode-free">
              No workflow, in the folder as it is. The agents know of each other and do what you
              tell them, as each would in a terminal.
            </CardDescription>
          </CardHeader>
        </Card>
        <ComingSoon icon={Sprout} title="Greenfield">
          A new project, from an empty folder: the agents ask what only you can say, discuss it, and
          write the plan of the project.
        </ComingSoon>
        <ComingSoon icon={Wrench} title="Brownfield">
          A project that has code already: the agents evolve it, refactor it or migrate it.
        </ComingSoon>
      </div>
    </section>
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
  /** The agents of the session to start: as many as the user adds, on any CLI. */
  const [agents, setAgents] = useState<FormAgent[]>([])
  /** What every agent is told when the session starts, and the files every agent gets. */
  const [shared, setShared] = useState('')
  const [files, setFiles] = useState<string[]>([])
  /** Whether the user chose to start the session without a fence. */
  const [unfenced, setUnfenced] = useState(false)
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
  function showFailure(what: string, reasons: string[]): void {
    setFailed(what)
    setProblems(reasons)
  }

  function openSession(session: string): void {
    setBusy(true)
    window.api
      .openSession(session)
      .then((opened) => onStart(opened, {}))
      .catch((error: unknown) => showFailure('The session could not open', [errorText(error)]))
      .finally(() => setBusy(false))
  }

  function renameSession(session: string, title: string): void {
    window.api
      .renameSession(session, title)
      .then((info) => setSessions((list) => list?.map((one) => (one.id === info.id ? info : one))))
      .catch((error: unknown) =>
        showFailure('The session could not be renamed', [errorText(error)])
      )
  }

  function deleteSession(session: string): void {
    setBusy(true)
    setDeleting(session)
    window.api
      .deleteSession(session)
      .then(() => setSessions((list) => list?.filter((one) => one.id !== session)))
      .catch((error: unknown) =>
        showFailure('The session could not be deleted', [errorText(error)])
      )
      .finally(() => {
        setBusy(false)
        setDeleting(undefined)
      })
  }

  /** The first thing the start waits for, in the order of the page; none when it is ready. */
  const missing =
    agents.length < MIN_AGENTS
      ? 'Add an agent or more.'
      : agents.some((agent) => nameProblem(agents, agent) !== undefined)
        ? 'Give each agent a name of its own.'
        : agents.some((agent) => emptyFields(agent.catalog, agent.choice).length > 0)
          ? 'Choose every field left empty.'
          : undefined
  const ready = missing === undefined

  function startSession(event: React.FormEvent): void {
    event.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    window.api
      .startSession({
        project,
        // What every agent is told and given, when there is something.
        ...(shared.trim() === '' ? {} : { context: shared }),
        ...(files.length === 0 ? {} : { files }),
        ...(unfenced ? { unfenced: true } : {}),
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
          ? showFailure('The session could not start', result.problems)
          : onStart(
              result.session,
              Object.fromEntries(agents.map((agent) => [agent.brand, agent.catalog]))
            )
      )
      // Whatever goes wrong comes back in the same dialog.
      .catch((error: unknown) => showFailure('The session could not start', [errorText(error)]))
      .finally(() => setBusy(false))
  }

  function openSessionForm(): void {
    // The cards look for the CLIs again, and the user adds the agents anew.
    setAgents([])
    setShared('')
    setFiles([])
    setUnfenced(false)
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
                  onOpen={openSession}
                  onRename={renameSession}
                  onDelete={deleteSession}
                />
              </div>
              <div className="shrink-0">
                <ModeChoice busy={busy} onFree={openSessionForm} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mounted each time the form opens: the agents are looked for anew. */}
      {setting && (
        <form id={`${id}-form`} className="flex flex-col gap-6" onSubmit={startSession}>
          <Card>
            <CardHeader>
              <CardTitle>Shared context</CardTitle>
              <CardDescription>
                Every agent is told this, and given these files, when the session starts. What only
                one agent should know goes in its own box below. Both can stay empty.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Label htmlFor={`${id}-shared`}>For every agent</Label>
              <FileDrop
                who="every agent"
                files={files}
                onChange={setFiles}
                beside={<FenceChoice unfenced={unfenced} onChange={setUnfenced} />}
              >
                <Textarea
                  id={`${id}-shared`}
                  className="max-h-80"
                  value={shared}
                  onChange={(event) => setShared(event.target.value)}
                  placeholder="Every agent sees this."
                />
              </FileDrop>
            </CardContent>
          </Card>
          <AgentCards agents={agents} setAgents={setAgents} />
        </form>
      )}

      <StartProblems problems={problems} title={failed} onClose={() => setProblems(null)} />
    </main>
  )
}
