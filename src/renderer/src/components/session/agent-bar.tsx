import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { AgentCatalog, AgentChange } from '@shared/api'
import { AgentFields } from '@/components/agent-fields'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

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
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  const resume = RESUME[brand]?.(id)
  const copy = resume ?? id

  return (
    <div className="ml-auto flex shrink-0 items-center gap-2">
      <span className="text-xs text-muted-foreground">Session</span>
      <code className="font-mono text-xs">{id}</code>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={resume === undefined ? 'Copy the session id' : 'Copy the command to resume'}
            onClick={() => void navigator.clipboard.writeText(copy).then(() => setCopied(true))}
          >
            {copied ? <Check /> : <Copy />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {copied
            ? 'Copied'
            : resume === undefined
              ? 'Copy the session id'
              : `Copy “${resume}”, to run in the project folder`}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

/**
 * The bar above an agent's chat: its model, effort and mode, which the user
 * can change while it runs, and the id of its conversation.
 */
export function AgentBar({
  brand,
  catalog,
  setting,
  sessionId,
  onChange
}: {
  brand: string
  catalog: AgentCatalog
  setting: AgentChange
  /** Undefined until the CLI tells it. */
  sessionId?: string
  onChange: (change: AgentChange) => void
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-3 border-b bg-muted/60 px-4 py-2">
      <AgentFields inline catalog={catalog} value={setting} onChange={onChange} />
      {sessionId !== undefined && <SessionId brand={brand} id={sessionId} />}
    </div>
  )
}
