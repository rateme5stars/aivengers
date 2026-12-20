import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import type { AgentCatalog, AgentRef } from '@shared/api'
import { AgentFields } from '@/components/agent-fields'
import { AgentLogo } from '@/components/agent-logo'
import { PlanLimits } from '@/components/plan-limits'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { firstChoice, type AgentChoice } from '@/lib/agent-choice'
import { agentColor } from '@/lib/agents'
import { cn } from '@/lib/utils'

/** A catalog that could not be read at all, with the reason. */
interface Failed {
  failed: string
}

/**
 * The agents the app knows, each on a card: in its colour when its CLI is
 * installed, grey when it is not. Each installed one shows what its CLI
 * offers, read from the CLI: its models, efforts and modes, and what is left
 * of the plan. All of it is looked for each time the cards show.
 */
export function AgentCards(): React.JSX.Element {
  const [agents, setAgents] = useState<AgentRef[]>()
  const [failed, setFailed] = useState(false)
  const [catalogs, setCatalogs] = useState<Record<string, AgentCatalog | Failed>>({})
  const [choices, setChoices] = useState<Record<string, AgentChoice>>({})

  useEffect(() => {
    let live = true
    window.api
      .agents()
      .then((list) => {
        if (!live) return
        setAgents(list)
        for (const agent of list.filter((one) => one.available)) {
          window.api
            .catalog(agent.name)
            .then((catalog) => {
              if (!live) return
              setCatalogs((all) => ({ ...all, [agent.name]: catalog }))
              setChoices((all) => ({ ...all, [agent.name]: firstChoice(catalog) }))
            })
            .catch((error: unknown) => {
              if (!live) return
              const reason = error instanceof Error ? error.message : String(error)
              setCatalogs((all) => ({ ...all, [agent.name]: { failed: reason } }))
            })
        }
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])

  if (failed) {
    return (
      <p role="alert" className="text-sm text-destructive">
        The app could not look for the agents.
      </p>
    )
  }

  const usable = (agents ?? []).filter((agent) => agent.available)
  const read = usable.filter((agent) => catalogs[agent.name] !== undefined).length
  const reading = agents === undefined || read < usable.length

  return (
    <>
      {reading && (
        <div className="flex flex-col gap-2" role="status">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {agents === undefined
              ? 'Looking for the agents…'
              : `Reading the options of the agents: ${read} of ${usable.length}`}
          </p>
          {agents !== undefined && <Progress value={(read / usable.length) * 100} />}
        </div>
      )}

      {agents !== undefined && (
        <div className="grid gap-6 md:grid-cols-2">
          {agents.map((agent) => {
            const entry = catalogs[agent.name]
            const catalog = entry !== undefined && !('failed' in entry) ? entry : undefined
            const choice = choices[agent.name]
            // What the CLI could not say about its options; its usage has a place of its own.
            const problems = [catalog?.problems.models, catalog?.problems.modes].filter(Boolean)
            return (
              <Card
                key={agent.name}
                data-agent={agent.name}
                // An agent that cannot run is grey.
                className={cn(
                  'relative border border-transparent',
                  !agent.available && 'opacity-60 grayscale'
                )}
                style={{ '--who': agentColor(agent.name) } as React.CSSProperties}
              >
                <CardHeader>
                  <CardTitle
                    className={cn('flex items-center gap-2', agent.available && 'text-(--who)')}
                  >
                    <AgentLogo agent={agent.name} className="size-5" />
                    {agent.title}
                  </CardTitle>
                  <CardDescription className="flex items-center gap-2">
                    {!agent.available ? (
                      <>Not available: the “{agent.binary}” command is not installed.</>
                    ) : entry === undefined ? (
                      <>
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                        Reading its models…
                      </>
                    ) : 'failed' in entry ? (
                      <>Its options could not be read.</>
                    ) : (
                      <>Runs as “{agent.name}” in the discussion.</>
                    )}
                  </CardDescription>
                </CardHeader>
                {entry !== undefined && 'failed' in entry && (
                  <CardContent>
                    <Alert variant="destructive">
                      <AlertTitle>The options could not be read from {agent.title}</AlertTitle>
                      <AlertDescription>{entry.failed}</AlertDescription>
                    </Alert>
                  </CardContent>
                )}
                {catalog !== undefined && choice !== undefined && (
                  <CardContent className="flex flex-col gap-4">
                    {problems.length > 0 && (
                      <Alert variant="destructive">
                        <AlertTitle>The options could not be read from {agent.title}</AlertTitle>
                        <AlertDescription>{problems.join(' ')}</AlertDescription>
                      </Alert>
                    )}
                    <PlanLimits
                      usage={catalog.usage}
                      problem={catalog.problems.usage}
                      title={agent.title}
                    />
                    <AgentFields
                      catalog={catalog}
                      value={choice}
                      onChange={(next) => setChoices((all) => ({ ...all, [agent.name]: next }))}
                    />
                  </CardContent>
                )}
              </Card>
            )
          })}
        </div>
      )}
    </>
  )
}
