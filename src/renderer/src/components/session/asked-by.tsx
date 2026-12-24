import { AgentLogo } from '@/components/agent-logo'
import { Badge } from '@/components/ui/badge'
import { agentColor } from '@/lib/agents'

/** The agents that asked a question, each in the colour of its CLI. */
export function AskedBy({
  names,
  agents
}: {
  names: string[]
  /** The agents of the session: a name tells its CLI, for the colour and the logo. */
  agents: { name: string; brand: string }[]
}): React.JSX.Element {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Asked by">
      {names.map((name) => {
        const brand = agents.find((agent) => agent.name === name)?.brand
        return (
          <li key={name}>
            <Badge
              variant="outline"
              className="border-(--who)/40 text-(--who)"
              style={
                {
                  '--who': brand === undefined ? 'currentColor' : agentColor(brand)
                } as React.CSSProperties
              }
            >
              {brand !== undefined && <AgentLogo agent={brand} />}
              {name}
            </Badge>
          </li>
        )
      })}
    </ul>
  )
}
