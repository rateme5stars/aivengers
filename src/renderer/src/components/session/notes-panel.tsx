import { useId, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { USER_NAME, type Note, type Session } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { agentColor } from '@/lib/agents'

/**
 * The whiteboard of a free session: the notes the user and the agents left
 * for everyone. The user writes a note and removes any; an agent writes with
 * a tool, and reads them all with another.
 */
export function NotesPanel({
  notes,
  agents,
  onWrite,
  onRemove
}: {
  notes: Note[]
  /** The agents of the session: a name tells its CLI, for the colour and the logo. */
  agents: Session['agents']
  /** Writes a note of the user; it rejects when the note could not be written. */
  onWrite: (text: string) => Promise<void>
  onRemove: (note: number) => void
}): React.JSX.Element {
  const id = useId()
  const [text, setText] = useState('')
  const [writing, setWriting] = useState(false)

  function writeNote(event: React.FormEvent): void {
    event.preventDefault()
    if (text.trim() === '' || writing) return
    setWriting(true)
    onWrite(text.trim())
      .then(
        () => setText(''),
        // What went wrong is told by the one that wrote; the note stays in the field.
        () => undefined
      )
      .finally(() => setWriting(false))
  }

  return (
    <section className="min-h-0 flex-1 overflow-y-auto p-4" aria-labelledby={`${id}-title`}>
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h2 id={`${id}-title`} className="text-base font-semibold">
            Whiteboard
          </h2>
          <p className="text-sm text-muted-foreground">
            Notes for everyone: you and every agent read them. When you write or remove a note,
            every agent is told to read the whiteboard again; a note of an agent is read by the
            others when they need to.
          </p>
        </div>

        {notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody has written a note yet.</p>
        ) : (
          <ol className="flex flex-col gap-3" aria-label="Notes">
            {notes.map((note) => {
              const brand = agents.find((agent) => agent.name === note.by)?.brand
              return (
                <li
                  key={note.number}
                  style={
                    {
                      '--who':
                        note.by === USER_NAME
                          ? 'var(--tone-you)'
                          : brand === undefined
                            ? 'currentColor'
                            : agentColor(brand)
                    } as React.CSSProperties
                  }
                  className="flex items-start gap-3 rounded-lg border border-(--who)/45 bg-(--who)/5 p-3 text-sm"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>N{note.number}</span>
                      <span className="flex items-center gap-1.5 font-semibold text-(--who)">
                        {brand !== undefined && <AgentLogo agent={brand} className="size-3.5" />}
                        {note.by}
                      </span>
                    </div>
                    <p className="break-words whitespace-pre-wrap">{note.text}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove note ${note.number}`}
                    title="Remove this note"
                    onClick={() => onRemove(note.number)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              )
            })}
          </ol>
        )}

        <form className="flex flex-col gap-2" onSubmit={writeNote}>
          <Label htmlFor={`${id}-note`}>New note</Label>
          <Textarea
            id={`${id}-note`}
            className="max-h-48"
            value={text}
            placeholder="A decision, a rule, something every agent should know…"
            onChange={(event) => setText(event.target.value)}
          />
          <div className="flex justify-end">
            <Button type="submit" disabled={text.trim() === '' || writing}>
              Write note
            </Button>
          </div>
        </form>
      </div>
    </section>
  )
}
