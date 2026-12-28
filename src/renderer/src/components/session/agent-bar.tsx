import type { AgentCatalog, AgentChange } from '@shared/api'
import { AgentFields } from '@/components/agent-fields'
import { CopyButton } from '@/components/copy-button'

/** The command that goes on with a conversation in a terminal, for each CLI. */
const RESUME: Record<string, (id: string) => string> = {
  claude: (id) => `claude --resume ${id}`,
  codex: (id) => `codex resume ${id}`,
  agy: (id) => `agy --resume ${id}`,
  grok: (id) => `grok --resume ${id}`
}

/**
 * The id the CLI gives the conversation, with a button that copies the
 * command of that CLI that goes on with it: the user pastes it in a
 * terminal, in the project folder.
 */
function SessionId({ brand, id }: { brand: string; id: string }): React.JSX.Element {
  const resume = RESUME[brand]?.(id)

  return (
    <div className="ml-auto flex shrink-0 items-center gap-2">
      <span className="text-xs text-muted-foreground">Session</span>
      <code className="font-mono text-xs">{id}</code>
      <CopyButton
        text={resume ?? id}
        label={resume === undefined ? 'Copy the session id' : 'Copy the command to resume'}
        hint={
          resume === undefined
            ? 'Copy the session id'
            : `Copy “${resume}”, to run in the project folder`
        }
      />
    </div>
  )
}

/**
 * The bar above an agent's chat: its model, effort and mode, which the user
 * can change between two turns, and the id of its conversation. While the
 * agent is in a turn its model and effort cannot be changed: a turn runs with
 * those it started with. Its mode can, for a turn may be long.
 */
/** The fields a turn keeps as it started with them. */
const IN_A_TURN = ['model', 'effort']

export function AgentBar({
  brand,
  catalog,
  setting,
  sessionId,
  working = false,
  onChange
}: {
  brand: string
  catalog: AgentCatalog
  setting: AgentChange
  /** Undefined until the CLI tells it. */
  sessionId?: string
  /** Whether the agent is in a turn. */
  working?: boolean
  onChange: (change: AgentChange) => void
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-3 border-b bg-muted/60 px-4 py-2">
      <AgentFields
        inline
        locked={working ? IN_A_TURN : []}
        catalog={catalog}
        value={setting}
        onChange={onChange}
      />
      {sessionId !== undefined && <SessionId brand={brand} id={sessionId} />}
    </div>
  )
}
