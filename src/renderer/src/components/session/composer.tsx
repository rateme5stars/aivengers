import { useId, useLayoutEffect, useRef, useState } from 'react'
import { SendHorizontal, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { AgentLogo } from '@/components/agent-logo'
import { agentColor } from '@/lib/agents'
import { findMentionBefore, findMentions, findOpenMention } from '@/lib/mentions'
import { cn } from '@/lib/utils'

/** The message field of a chat. Enter sends, Shift+Enter starts a new line. */
export function Composer({
  label,
  placeholder,
  onSend,
  onStop,
  mentions = []
}: {
  /** Names the field for screen readers, e.g. "Private message to Planner". */
  label: string
  placeholder: string
  /**
   * Sends the message; not given while it cannot go, e.g. while the agent
   * works. A message that is not taken answers false: it stays in the field.
   */
  onSend?: (text: string) => void | boolean
  /** Stops the turn of the agent this chat is with; given only while it is in one. */
  onStop?: () => void
  /**
   * The agents a message can name with "@": while the user writes a name,
   * those that fit are offered, to be chosen with a key or a click, and
   * Backspace after a name removes it whole. One without a brand is no
   * agent, such as the name for every agent.
   */
  mentions?: { name: string; brand?: string }[]
}): React.JSX.Element {
  const [text, setText] = useState('')
  const id = useId()
  const empty = text.trim() === ''
  const field = useRef<HTMLTextAreaElement>(null)
  /** Where the caret goes once a name the user chose is in the field. */
  const caretAfterName = useRef<number>(undefined)
  /** Where the caret is in the field: a name is offered for the "@" before it. */
  const [caret, setCaret] = useState(0)
  /** The place of the name the keys are on, among those offered. */
  const [marked, setMarked] = useState(0)
  /** The "@" whose names the user closed with Escape: they stay closed for it. */
  const [closedAt, setClosedAt] = useState<number>()
  const names = mentions.map((one) => one.name)
  const found = names.length === 0 ? undefined : findOpenMention(text, caret, names)
  const open = found !== undefined && found.at !== closedAt ? found : undefined
  const markedName = open?.names[Math.min(marked, open.names.length - 1)]
  /** The message as the field shows it: each name in the colour of its CLI. */
  const coloured = useRef<HTMLDivElement>(null)
  const pieces: React.ReactNode[] = []
  if (names.length > 0) {
    let from = 0
    for (const mention of findMentions(text, names)) {
      const brand = mentions.find((one) => one.name === mention.name)?.brand
      pieces.push(
        text.slice(from, mention.at),
        <span
          key={mention.at}
          data-mention={mention.name}
          style={{ color: brand === undefined ? 'var(--primary)' : agentColor(brand) }}
        >
          {text.slice(mention.at, mention.end)}
        </span>
      )
      from = mention.end
    }
    pieces.push(text.slice(from))
  }

  /** Writes the name in place of what was written of it, and goes on after it. */
  function takeName(name: string): void {
    if (open === undefined) return
    const next = `${text.slice(0, open.at)}@${name} ${text.slice(caret).trimStart()}`
    const end = open.at + name.length + 2
    setText(next)
    setCaret(end)
    setMarked(0)
    caretAfterName.current = end
  }

  // The caret goes after the name as soon as the field holds the new text,
  // before the next key: what the user types then follows the name.
  useLayoutEffect(() => {
    const end = caretAfterName.current
    if (end === undefined) return
    caretAfterName.current = undefined
    field.current?.focus()
    field.current?.setSelectionRange(end, end)
  }, [text])

  function submitMessage(event: React.FormEvent): void {
    event.preventDefault()
    if (empty || onSend === undefined) return
    if (onSend(text.trim()) !== false) setText('')
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>): void {
    // While names are offered, the keys choose among them.
    if (open !== undefined && !event.nativeEvent.isComposing) {
      const last = open.names.length - 1
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const now = Math.min(marked, last)
        setMarked(
          event.key === 'ArrowDown' ? (now === last ? 0 : now + 1) : now === 0 ? last : now - 1
        )
        return
      }
      if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
        event.preventDefault()
        if (markedName !== undefined) takeName(markedName)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setClosedAt(open.at)
        return
      }
    }
    // Backspace right after a name removes the whole name, not its last letter.
    if (event.key === 'Backspace' && names.length > 0 && !event.nativeEvent.isComposing) {
      const { selectionStart, selectionEnd } = event.currentTarget
      const at =
        selectionStart === selectionEnd ? findMentionBefore(text, selectionStart, names) : undefined
      if (at !== undefined) {
        event.preventDefault()
        setText(text.slice(0, at) + text.slice(selectionStart))
        setCaret(at)
        setClosedAt(undefined)
        caretAfterName.current = at
        return
      }
    }
    if (event.key !== 'Enter' || event.shiftKey) return
    event.preventDefault()
    // Enter also confirms a word in an input method (Vietnamese, Japanese…):
    // that keystroke must not send the message.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    event.currentTarget.form?.requestSubmit()
  }

  return (
    <form className="flex items-end gap-2 border-t p-3" onSubmit={submitMessage}>
      <Label htmlFor={id} className="sr-only">
        {label}
      </Label>
      <div className="relative flex min-w-0 flex-1">
        {open !== undefined && (
          <ul
            id={`${id}-names`}
            role="listbox"
            aria-label="Agents to name"
            className="absolute bottom-full left-0 z-10 mb-2 flex max-h-56 min-w-56 flex-col overflow-y-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md"
          >
            {open.names.map((name) => {
              const brand = mentions.find((one) => one.name === name)?.brand
              const on = name === markedName
              return (
                <li
                  key={name}
                  id={`${id}-name-${names.indexOf(name)}`}
                  role="option"
                  aria-selected={on}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5',
                    on && 'bg-accent text-accent-foreground'
                  )}
                  // The field keeps the focus: the click does not take it.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setMarked(open.names.indexOf(name))}
                  onClick={() => takeName(name)}
                >
                  {brand !== undefined && (
                    <AgentLogo agent={brand} style={{ color: agentColor(brand) }} />
                  )}
                  {name}
                </li>
              )
            })}
          </ul>
        )}
        <Textarea
          ref={field}
          id={id}
          // A field cannot colour a part of its text: with names to colour, its own text
          // is not drawn, and the same text shows over it, the names in colour.
          className={cn(
            'max-h-48 min-h-10 flex-1',
            names.length > 0 && 'text-transparent caret-foreground'
          )}
          onScroll={(event) => {
            if (coloured.current) coloured.current.scrollTop = event.currentTarget.scrollTop
          }}
          rows={1}
          value={text}
          placeholder={placeholder}
          aria-autocomplete={names.length > 0 ? 'list' : undefined}
          aria-controls={open !== undefined ? `${id}-names` : undefined}
          aria-activedescendant={
            open !== undefined && markedName !== undefined
              ? `${id}-name-${names.indexOf(markedName)}`
              : undefined
          }
          onChange={(event) => {
            setText(event.target.value)
            setCaret(event.target.selectionStart)
            setMarked(0)
            // Another "@" is another choice: what was closed was closed for the one before.
            if (closedAt !== undefined && event.target.value[closedAt] !== '@') {
              setClosedAt(undefined)
            }
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
        />
        {names.length > 0 && (
          <div
            ref={coloured}
            aria-hidden
            // The same box as the field, so that each letter stands on its own.
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg border border-transparent px-2.5 py-2 text-base wrap-break-word whitespace-pre-wrap md:text-sm"
          >
            {pieces}
          </div>
        )}
      </div>
      <Button
        type="submit"
        size="icon"
        className="size-10"
        aria-label="Send"
        disabled={empty || onSend === undefined}
      >
        <SendHorizontal />
      </Button>
      {onStop !== undefined && (
        <Button
          type="button"
          variant="destructive"
          size="icon"
          className="size-10"
          aria-label="Stop this turn"
          title="Stop this turn"
          onClick={onStop}
        >
          <Square />
        </Button>
      )}
    </form>
  )
}
