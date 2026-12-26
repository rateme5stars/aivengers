import { useCallback, useEffect, useId, useState } from 'react'
import { ArrowLeft, MessagesSquare, Play, Sprout, Wrench } from 'lucide-react'
import {
  MIN_AGENTS,
  MIN_AGENTS_FREE,
  SECRETARY_NAME,
  type AgentCatalog,
  type Project,
  type Session,
  type SessionInfo,
  type SessionMode,
  type StartRequest
} from '@shared/api'
import { AgentCards } from '@/components/agent-cards'
import { FileDrop } from '@/components/file-drop'
import { ProjectFiles } from '@/components/project-files'
import { SessionList } from '@/components/session-list'
import { StartProblems } from '@/components/start-problems'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { emptyFields, nameProblem, type FormAgent, type FormSecretary } from '@/lib/agent-choice'
import { errorText } from '@/lib/errors'
import { cn } from '@/lib/utils'

/** How many names of what a folder holds the question shows before it counts the rest. */
const NAMED = 5

/** The limits a new session starts with: questions of an agent in a round, and rounds. */
const DEFAULT_MAX_QUESTIONS = '5'
const DEFAULT_MAX_ROUNDS = '3'

/** The first step of a setup: how the new session works, one card for each way. */
function ModeChoice({
  busy,
  onGreenfield,
  onFree
}: {
  busy: boolean
  onGreenfield: () => void
  onFree: () => void
}): React.JSX.Element {
  return (
    <section aria-labelledby="new-session" className="flex flex-col gap-3">
      <h3 id="new-session" className="text-base font-semibold">
        New session
      </h3>
      <div className="grid gap-4 md:grid-cols-3">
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
        {/* The whole card is the button's target: the button stretches over it. */}
        <Card className="relative border transition-colors hover:border-primary/60 has-[:focus-visible]:border-ring has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sprout className="size-5 text-muted-foreground" aria-hidden />
              <button
                type="button"
                className="outline-none after:absolute after:inset-0 after:rounded-[inherit]"
                aria-describedby="mode-greenfield"
                disabled={busy}
                onClick={onGreenfield}
              >
                Greenfield
              </button>
            </CardTitle>
            <CardDescription id="mode-greenfield">
              A new project, from an empty folder. You give an idea. The agents ask what only you
              can say, discuss it, and write the plan of the project.
            </CardDescription>
          </CardHeader>
        </Card>
        <Card className="border opacity-60">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Wrench className="size-5 text-muted-foreground" aria-hidden />
              Brownfield
              <Badge variant="secondary">Coming soon</Badge>
            </CardTitle>
            <CardDescription>
              A project that has code already: the agents evolve it, refactor it or migrate it.
            </CardDescription>
          </CardHeader>
        </Card>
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
  /** How the session of the form works: the card the user chose. */
  const [mode, setMode] = useState<SessionMode>('greenfield')
  const free = mode === 'free'
  const [shared, setShared] = useState('')
  /** The files every agent gets with the goal, where they are on this computer. */
  const [files, setFiles] = useState<string[]>([])
  /** The agents of the session to start: as many as the user adds, on any CLI. */
  const [agents, setAgents] = useState<FormAgent[]>([])
  /** The secretary of the session to start; null when the user chose none. */
  const [secretary, setSecretary] = useState<FormSecretary | null>(null)
  /** The limits on the questions, as typed: empty is no limit. */
  const [maxQuestions, setMaxQuestions] = useState(DEFAULT_MAX_QUESTIONS)
  const [maxRounds, setMaxRounds] = useState(DEFAULT_MAX_ROUNDS)
  /** Whether the agents ask without any limit: the two fields then count for nothing. */
  const [askFreely, setAskFreely] = useState(false)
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
  /** What the folder holds, while the user is asked whether it can be emptied for a greenfield session. */
  const [found, setFound] = useState<string[] | null>(null)
  /** How many times the folder was emptied: its files are read again each time. */
  const [emptied, setEmptied] = useState(0)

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
  const agentsMissing = agents.some((agent) => nameProblem(agents, agent) !== undefined)
    ? 'Give each agent a name of its own.'
    : agents.some((agent) => emptyFields(agent.catalog, agent.choice).length > 0)
      ? 'Choose every field left empty.'
      : undefined
  // A free session needs its agents only: no idea to start from, no secretary.
  const missing = free
    ? agents.length < MIN_AGENTS_FREE
      ? 'Add an agent or more.'
      : agentsMissing
    : shared.trim() === ''
      ? 'Write what you want.'
      : agents.length < MIN_AGENTS
        ? `Add ${MIN_AGENTS} agents or more.`
        : agents.some((agent) => nameProblem(agents, agent) !== undefined)
          ? 'Give each agent a name of its own.'
          : agents.some((agent) => agent.name.trim().toLowerCase() === SECRETARY_NAME.toLowerCase())
            ? `No agent can be called ${SECRETARY_NAME}: it is the name of the secretary.`
            : secretary === null
              ? 'Choose the CLI of the secretary.'
              : (agentsMissing ??
                (emptyFields(secretary.catalog, secretary.choice).length > 0
                  ? 'Choose every field left empty.'
                  : undefined))
  const ready = missing === undefined

  /** What the form asks the main process to start, in the mode of the card the user chose. */
  function startRequest(): StartRequest {
    const chosen = agents.map(({ brand, name, choice, context, files }) => ({
      brand,
      name,
      ...choice,
      // What only this agent is told and given, when there is something.
      ...(context.trim() === '' ? {} : { context }),
      ...(files.length === 0 ? {} : { files })
    }))
    if (free) return { project, mode: 'free', goal: '', agents: chosen }
    return {
      project,
      mode: 'greenfield',
      goal: shared,
      ...(files.length > 0 ? { files } : {}),
      agents: chosen,
      secretary: { brand: secretary!.brand, ...secretary!.choice },
      ...(askFreely || (maxQuestions === '' && maxRounds === '')
        ? {}
        : {
            limits: {
              ...(maxQuestions === '' ? {} : { maxQuestions: Number(maxQuestions) }),
              ...(maxRounds === '' ? {} : { maxRounds: Number(maxRounds) })
            }
          })
    }
  }

  function startSession(event: React.FormEvent): void {
    event.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    window.api
      .startSession(startRequest())
      .then((result) =>
        'problems' in result
          ? showFailure('The session could not start', result.problems)
          : onStart(
              result.session,
              Object.fromEntries([
                ...agents.map((agent) => [agent.brand, agent.catalog]),
                ...(free || secretary === null ? [] : [[secretary.brand, secretary.catalog]])
              ])
            )
      )
      // Whatever goes wrong comes back in the same dialog.
      .catch((error: unknown) => showFailure('The session could not start', [errorText(error)]))
      .finally(() => setBusy(false))
  }

  /** Greenfield starts from an empty folder: one that holds something is emptied first, if the user agrees. */
  function chooseGreenfield(): void {
    setBusy(true)
    window.api
      .projectContents(project.path)
      .then((names) => (names.length === 0 ? openSessionForm('greenfield') : setFound(names)))
      .catch((error: unknown) => showFailure('The folder could not be read', [errorText(error)]))
      .finally(() => setBusy(false))
  }

  function emptyProjectFolder(): void {
    setFound(null)
    setBusy(true)
    window.api
      .emptyProject(project.path)
      .then(() => openSessionForm('greenfield'))
      .catch((error: unknown) => showFailure('The folder could not be emptied', [errorText(error)]))
      .finally(() => {
        // The files on the left are read again: some may be gone all the same.
        setEmptied((times) => times + 1)
        setBusy(false)
      })
  }

  function openSessionForm(chosen: SessionMode): void {
    // The cards look for the CLIs again, and the user adds the agents anew.
    setMode(chosen)
    setAgents([])
    setSecretary(null)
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
          <ProjectFiles
            key={`${project.path}:${emptied}`}
            dir={project.path}
            onError={closingFailed}
          />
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
                <ModeChoice
                  busy={busy}
                  onGreenfield={chooseGreenfield}
                  // A free session works in the folder as it is: nothing is asked of it.
                  onFree={() => openSessionForm('free')}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* The form stays while the user chooses again, so that nothing typed is lost. */}
      <form
        id={`${id}-form`}
        className="flex flex-col gap-6"
        hidden={!setting}
        onSubmit={startSession}
      >
        {/* A free session starts from no idea and has no rounds of questions. */}
        {!free && (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Idea</CardTitle>
                <CardDescription>
                  Every agent sees this text and the files with it. Give as much or as little as you
                  know: the agents ask what only you can say, and the session ends with a plan of
                  the project.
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

            <Card>
              <CardHeader>
                <CardTitle>Questions</CardTitle>
                <CardDescription>
                  The agents ask you what only you can say, round after round.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <div className="flex items-center gap-2 sm:col-span-2">
                  <Checkbox
                    id={`${id}-ask-freely`}
                    checked={askFreely}
                    onCheckedChange={(checked) => setAskFreely(checked === true)}
                  />
                  <Label htmlFor={`${id}-ask-freely`}>Feel free to ask</Label>
                  <span className="text-sm text-muted-foreground">
                    No limit on the questions or on the rounds.
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`${id}-max-questions`}>
                    Questions per agent in a round, at most
                  </Label>
                  <Input
                    id={`${id}-max-questions`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    placeholder="No limit"
                    disabled={askFreely}
                    value={askFreely ? '' : maxQuestions}
                    onChange={(event) => setMaxQuestions(event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`${id}-max-rounds`}>Rounds of questions</Label>
                  <Input
                    id={`${id}-max-rounds`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    placeholder="No limit"
                    disabled={askFreely}
                    value={askFreely ? '' : maxRounds}
                    onChange={(event) => setMaxRounds(event.target.value)}
                  />
                </div>
              </CardContent>
            </Card>
          </>
        )}

        {/* Mounted each time the form opens: the agents are looked for anew. */}
        {setting && (
          <AgentCards
            // The cards of another mode are other cards: a free session has no secretary.
            key={mode}
            agents={agents}
            setAgents={setAgents}
            {...(free ? {} : { secretary, setSecretary })}
          />
        )}
      </form>

      <AlertDialog open={found !== null} onOpenChange={(next) => !next && setFound(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Empty {project.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              A greenfield session starts from an empty folder.{' '}
              <span className="wrap-anywhere">{project.path}</span> holds{' '}
              {found?.length === 1 ? '1 item' : `${found?.length} items`}:{' '}
              <span className="wrap-anywhere">{found?.slice(0, NAMED).join(', ')}</span>
              {found !== null && found.length > NAMED && ` and ${found.length - NAMED} more`}. All
              of it goes to the Trash, hidden files too: you can take it back from there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={emptyProjectFolder}>
              Move all to Trash
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <StartProblems problems={problems} title={failed} onClose={() => setProblems(null)} />
    </main>
  )
}
