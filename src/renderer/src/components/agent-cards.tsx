import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from 'react'
import { Loader2, Plus, X } from 'lucide-react'
import type { AgentCatalog, AgentRef } from '@shared/api'
import { AgentFields } from '@/components/agent-fields'
import { AgentLogo } from '@/components/agent-logo'
import { FileDrop } from '@/components/file-drop'
import { PlanLimits } from '@/components/plan-limits'
import { ScrollHint } from '@/components/scroll-hint'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  ADDS_AGENTS_BY_ITSELF,
  filledChoice,
  firstChoice,
  nameProblem,
  nextName,
  type FormAgent,
  type FormSecretary
} from '@/lib/agent-choice'
import { agentColor } from '@/lib/agents'
import { errorText } from '@/lib/errors'
import { cn } from '@/lib/utils'

/** A catalog that could not be read at all, with the reason. */
interface Failed {
  failed: string
}

/**
 * The CLIs the app knows, each on a card: in its colour when it is installed,
 * grey when it is not. The card of an installed CLI shows what is left of
 * its plan, read from the CLI, and adds agents that run on it, as many as
 * the user wants. The agents follow the cards, in one list, where the user
 * names and sets up each one: the cards keep their size. The CLIs are looked
 * for each time the cards show; the form keeps the agents.
 */
/** The choice of the secretary's CLI that means none: a list takes no empty value. */
const NO_SECRETARY = 'none'

export function AgentCards({
  agents,
  setAgents,
  secretary = null,
  setSecretary,
  addsAgentsByItself = ADDS_AGENTS_BY_ITSELF
}: {
  agents: FormAgent[]
  setAgents: Dispatch<SetStateAction<FormAgent[]>>
  /** The secretary the user chose; null when none. Without the two, the form offers no secretary. */
  secretary?: FormSecretary | null
  setSecretary?: Dispatch<SetStateAction<FormSecretary | null>>
  /**
   * Adds one agent for each CLI as soon as its options are read, every field
   * chosen, and takes the first of them as the secretary too.
   */
  addsAgentsByItself?: boolean
}): React.JSX.Element {
  const id = useId()
  const [clis, setClis] = useState<AgentRef[]>()
  const [failed, setFailed] = useState(false)
  const [catalogs, setCatalogs] = useState<Record<string, AgentCatalog | Failed>>({})
  /** The agent just added, while the user may not see it yet: on a short screen it is below. */
  const [added, setAdded] = useState<string>()
  /** Its row, once it is on the page. */
  const [addedRow, setAddedRow] = useState<HTMLLIElement | null>(null)
  const seen = useCallback(() => setAdded(undefined), [])

  useEffect(() => {
    let live = true
    window.api
      .listAgents()
      .then((list) => {
        if (!live) return
        setClis(list)
        for (const cli of list.filter((one) => one.available)) {
          window.api
            .readCatalog(cli.name)
            .then((catalog) => live && setCatalogs((all) => ({ ...all, [cli.name]: catalog })))
            .catch((error: unknown) => {
              if (live) setCatalogs((all) => ({ ...all, [cli.name]: { failed: errorText(error) } }))
            })
        }
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])

  // The CLIs that got their agent already: one the user removes does not come back.
  const addedByItself = useRef(new Set<string>())
  useEffect(() => {
    if (!addsAgentsByItself) return
    for (const cli of clis ?? []) {
      const catalog = catalogs[cli.name]
      if (catalog === undefined || 'failed' in catalog) continue
      if (addedByItself.current.has(cli.name)) continue
      // The first CLI whose options are read is the secretary too.
      if (addedByItself.current.size === 0) {
        setSecretary?.((now) => now ?? { brand: cli.name, catalog, choice: filledChoice(catalog) })
      }
      addedByItself.current.add(cli.name)
      setAgents((all) =>
        all.some((agent) => agent.brand === cli.name)
          ? all
          : [
              ...all,
              {
                id: crypto.randomUUID(),
                brand: cli.name,
                name: nextName(all, cli.title),
                catalog,
                choice: filledChoice(catalog),
                context: '',
                files: []
              }
            ]
      )
    }
  }, [addsAgentsByItself, clis, catalogs, setAgents, setSecretary])

  /** Changes one agent of the form. */
  const change = (agentId: string, next: Partial<FormAgent>): void =>
    setAgents((all) => all.map((agent) => (agent.id === agentId ? { ...agent, ...next } : agent)))

  if (failed) {
    return (
      <p role="alert" className="text-sm text-destructive">
        The app could not look for the agents.
      </p>
    )
  }

  /** The options of each CLI that could be read, by CLI. */
  const readCatalogs: Record<string, AgentCatalog> = {}
  for (const [name, entry] of Object.entries(catalogs)) {
    if (!('failed' in entry)) readCatalogs[name] = entry
  }

  const usable = (clis ?? []).filter((cli) => cli.available)
  const read = usable.filter((cli) => catalogs[cli.name] !== undefined).length
  const reading = clis === undefined || read < usable.length

  return (
    <>
      {reading && (
        <div className="flex flex-col gap-2" role="status">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {clis === undefined
              ? 'Looking for the agents…'
              : `Reading the options of the agents: ${read} of ${usable.length}`}
          </p>
          {clis !== undefined && <Progress value={(read / usable.length) * 100} />}
        </div>
      )}

      {clis !== undefined && (
        // The cards of a row are as tall as each other.
        <div className="grid gap-6 md:grid-cols-2">
          {clis.map((cli) => {
            const entry = catalogs[cli.name]
            const catalog = entry !== undefined && !('failed' in entry) ? entry : undefined
            const mine = agents.filter((agent) => agent.brand === cli.name)
            // What the CLI could not say about its options; its usage has a place of its own.
            const problems = [catalog?.problems.models, catalog?.problems.modes].filter(Boolean)
            return (
              <Card
                key={cli.name}
                data-agent={cli.name}
                // A CLI with agents in the form shows its colour; one that is not installed is grey.
                className={cn(
                  'border border-transparent',
                  mine.length > 0 && 'border-(--who)/50',
                  !cli.available && 'opacity-60 grayscale'
                )}
                style={{ '--who': agentColor(cli.name) } as React.CSSProperties}
              >
                <CardHeader>
                  <CardTitle
                    className={cn('flex items-center gap-2', cli.available && 'text-(--who)')}
                  >
                    <AgentLogo agent={cli.name} className="size-5" />
                    {cli.title}
                  </CardTitle>
                  {/* A word under the name only when the CLI cannot be used yet, or at all. */}
                  {catalog === undefined && (
                    <CardDescription className="flex items-center gap-2">
                      {!cli.available ? (
                        <>Not available: the “{cli.binary}” command is not installed.</>
                      ) : entry === undefined ? (
                        <>
                          <Loader2 className="size-4 animate-spin" aria-hidden />
                          Reading its models…
                        </>
                      ) : (
                        <>Its options could not be read.</>
                      )}
                    </CardDescription>
                  )}
                  {catalog !== undefined && (
                    // How many agents run on it, beside the button that adds one more.
                    <CardAction className="flex items-center gap-3">
                      {mine.length > 0 && (
                        <span className="text-sm font-medium text-(--who)">
                          {mine.length} {mine.length === 1 ? 'agent' : 'agents'}
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        // Every card has one: the name of the CLI tells them apart to a screen reader.
                        aria-label={`Add Agent for ${cli.title}`}
                        onClick={() => {
                          const agentId = crypto.randomUUID()
                          setAgents((all) => [
                            ...all,
                            {
                              id: agentId,
                              brand: cli.name,
                              name: nextName(all, cli.title),
                              catalog,
                              choice: firstChoice(catalog),
                              context: '',
                              files: []
                            }
                          ])
                          setAdded(agentId)
                        }}
                      >
                        <Plus data-icon="inline-start" />
                        Add Agent
                      </Button>
                    </CardAction>
                  )}
                </CardHeader>
                {entry !== undefined && 'failed' in entry && (
                  <CardContent>
                    <Alert variant="destructive">
                      <AlertTitle>The options could not be read from {cli.title}</AlertTitle>
                      <AlertDescription>{entry.failed}</AlertDescription>
                    </Alert>
                  </CardContent>
                )}
                {catalog !== undefined && (
                  <CardContent className="flex flex-col gap-4">
                    {problems.length > 0 && (
                      <Alert variant="destructive">
                        <AlertTitle>The options could not be read from {cli.title}</AlertTitle>
                        <AlertDescription>{problems.join(' ')}</AlertDescription>
                      </Alert>
                    )}
                    <PlanLimits
                      usage={catalog.usage}
                      problem={catalog.problems.usage}
                      title={cli.title}
                    />
                  </CardContent>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {agents.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby={`${id}-agents`}>
          <h3 id={`${id}-agents`} className="text-sm font-medium">
            Agents of the session
          </h3>
          <ul className="flex flex-col gap-4" aria-labelledby={`${id}-agents`}>
            {agents.map((agent) => {
              const field = `${id}-${agent.id}`
              const problem = nameProblem(agents, agent)
              const title = clis?.find((cli) => cli.name === agent.brand)?.title ?? agent.brand
              const who = agent.name.trim() || 'this agent'
              return (
                <li
                  key={agent.id}
                  ref={agent.id === added ? setAddedRow : undefined}
                  data-agent={agent.brand}
                  className="relative flex flex-col gap-3 rounded-lg border border-(--who)/30 p-3"
                  style={{ '--who': agentColor(agent.brand) } as React.CSSProperties}
                >
                  {/* A red cross in a circle, on the top right corner of the box: it takes the agent away. */}
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-xs"
                    className="absolute -top-2.5 -right-2.5 size-5 rounded-full border-destructive/50 bg-card text-destructive hover:bg-destructive hover:text-white dark:border-destructive/50 dark:bg-card dark:hover:bg-destructive dark:hover:text-card"
                    aria-label={`Remove ${agent.name.trim() || 'this agent'}`}
                    onClick={() => setAgents((all) => all.filter((one) => one.id !== agent.id))}
                  >
                    <X />
                  </Button>
                  {/* The whole box of an agent takes a drop of files for it. */}
                  <FileDrop
                    who={who}
                    files={agent.files}
                    onChange={(files) => change(agent.id, { files })}
                  >
                    <div className="flex flex-col gap-3">
                      <p className="flex items-center gap-2 text-sm font-medium text-(--who)">
                        <AgentLogo agent={agent.brand} className="size-4" />
                        {title}
                      </p>
                      {/* The name and the fields on one line, sharing it evenly, as long as there is room. */}
                      <div className="flex flex-wrap items-start gap-4">
                        <div className="flex min-w-44 flex-1 flex-col gap-2">
                          <Label htmlFor={`${field}-name`}>Name</Label>
                          <Input
                            id={`${field}-name`}
                            value={agent.name}
                            aria-invalid={problem !== undefined}
                            aria-describedby={problem && `${field}-problem`}
                            onChange={(event) => change(agent.id, { name: event.target.value })}
                          />
                          {problem !== undefined && (
                            <p id={`${field}-problem`} className="text-sm text-destructive">
                              {problem}
                            </p>
                          )}
                        </div>
                        <AgentFields
                          className="contents"
                          catalog={agent.catalog}
                          value={agent.choice}
                          onChange={(choice) => change(agent.id, { choice })}
                        />
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor={`${field}-context`}>Private context</Label>
                        <Textarea
                          id={`${field}-context`}
                          className="max-h-60"
                          value={agent.context}
                          onChange={(event) => change(agent.id, { context: event.target.value })}
                          placeholder={`Only ${who} sees this.`}
                        />
                      </div>
                    </div>
                  </FileDrop>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {setSecretary !== undefined && clis !== undefined && (
        <section
          className="flex flex-col gap-3"
          aria-labelledby={`${id}-secretary`}
          data-agent={secretary?.brand}
        >
          <div className="flex flex-col gap-1">
            <h3 id={`${id}-secretary`} className="text-sm font-medium">
              Secretary
            </h3>
            <p className="text-sm text-muted-foreground">
              Gathers what the agents ask you, and merges the questions that ask the same, so that
              you answer each once. It takes no part in the discussion. Without one, you get every
              question as it was asked.
            </p>
          </div>
          <div
            className={cn(
              'flex flex-wrap items-start gap-4 rounded-lg border p-3',
              secretary !== null && 'border-(--who)/30'
            )}
            style={
              secretary === null
                ? undefined
                : ({ '--who': agentColor(secretary.brand) } as React.CSSProperties)
            }
          >
            <div className="flex min-w-44 flex-1 flex-col gap-2">
              <Label htmlFor={`${id}-secretary-cli`}>CLI of the secretary</Label>
              <Select
                value={secretary?.brand ?? NO_SECRETARY}
                onValueChange={(brand) => {
                  const catalog = readCatalogs[brand]
                  setSecretary(
                    catalog === undefined ? null : { brand, catalog, choice: firstChoice(catalog) }
                  )
                }}
              >
                <SelectTrigger id={`${id}-secretary-cli`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_SECRETARY}>No secretary</SelectItem>
                  {clis
                    .filter((cli) => readCatalogs[cli.name] !== undefined)
                    .map((cli) => (
                      <SelectItem key={cli.name} value={cli.name}>
                        {cli.title}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            {secretary !== null && (
              <AgentFields
                className="contents"
                catalog={secretary.catalog}
                value={secretary.choice}
                onChange={(choice) => setSecretary({ ...secretary, choice })}
              />
            )}
          </div>
        </section>
      )}

      <ScrollHint
        key={added}
        target={added === undefined ? null : addedRow}
        label={`Set up ${agents.find((agent) => agent.id === added)?.name.trim() || 'the new agent'} below`}
        onDone={seen}
      />
    </>
  )
}
