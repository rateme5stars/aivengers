/** Each agent keeps one colour wherever it shows. */
const AGENT_HUE: Record<string, number> = { claude: 1, agy: 2, codex: 3, grok: 4 }

/** The colour of an agent, as a CSS value. */
export function agentColor(name: string): string {
  return `var(--agent-${AGENT_HUE[name] ?? 1})`
}
