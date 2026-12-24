import { useId, useState } from 'react'
import { SendHorizontal, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

/** The message field of a chat. Enter sends, Shift+Enter starts a new line. */
export function Composer({
  label,
  placeholder,
  onSend,
  onStop
}: {
  /** Names the field for screen readers, e.g. "Private message to Planner". */
  label: string
  placeholder: string
  /** Sends the message; not given while it cannot go, e.g. while the agent works. */
  onSend?: (text: string) => void
  /** Stops the turn of the agent this chat is with; given only while it is in one. */
  onStop?: () => void
}): React.JSX.Element {
  const [text, setText] = useState('')
  const id = useId()
  const empty = text.trim() === ''

  function submitMessage(event: React.FormEvent): void {
    event.preventDefault()
    if (empty || onSend === undefined) return
    onSend(text.trim())
    setText('')
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>): void {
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
      <Textarea
        id={id}
        className="max-h-48 min-h-10 flex-1"
        rows={1}
        value={text}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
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
