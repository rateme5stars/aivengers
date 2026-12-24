import { FileChip } from '@/components/file-drop'

/** One message of the discussion. For now only the user speaks: the agents come later. */
export interface Message {
  /** Its number in the session, from 1. */
  seq: number
  body: string
  /** The files that came with it, by name. */
  files?: string[]
  /** When it was said, as an ISO time. */
  time: string
}

/** The time of a message, in hours and minutes. */
const clockTime = (time: string): string =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** The conversation every participant shares. */
export function Discussion({ messages }: { messages: Message[] }): React.JSX.Element {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4" role="log" aria-label="Discussion">
        <ol className="flex flex-col gap-3">
          {messages.map((message) => (
            <li
              key={message.seq}
              style={{ '--who': 'var(--tone-you)' } as React.CSSProperties}
              className="min-w-0 rounded-lg border border-(--who)/45 bg-(--who)/5 p-3 text-sm"
            >
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-semibold text-(--who)">You</span>
                <span>#{message.seq}</span>
                <time dateTime={message.time}>{clockTime(message.time)}</time>
              </div>
              <p className="break-words whitespace-pre-wrap">{message.body}</p>
              {message.files !== undefined && message.files.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Files with the message">
                  {message.files.map((file) => (
                    <FileChip key={file} file={file} />
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
