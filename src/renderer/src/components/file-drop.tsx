import { useState } from 'react'
import { FileText, Image as ImageIcon, Paperclip, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { errorText } from '@/lib/errors'
import { cn } from '@/lib/utils'

const PICTURE = /\.(png|jpe?g|gif|webp|svg|bmp|heic|avif|tiff?)$/i

/** The name of a file, without its folders. */
function fileName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
}

/** One file, by its name: a picture or a document, and the whole path when pointed at. */
export function FileChip({
  file,
  onRemove
}: {
  file: string
  /** Takes it off the list; without it, the file only shows. */
  onRemove?: () => void
}): React.JSX.Element {
  const name = fileName(file)
  const Icon = PICTURE.test(name) ? ImageIcon : FileText
  return (
    <li
      className={cn(
        'flex max-w-full items-center gap-1.5 rounded-md border bg-muted/50 py-0.5 pl-2 text-xs',
        onRemove === undefined ? 'pr-2' : 'pr-0.5'
      )}
      title={file}
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="truncate">{name}</span>
      {onRemove !== undefined && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Remove ${name}`}
          onClick={onRemove}
        >
          <X />
        </Button>
      )}
    </li>
  )
}

/** True when what is dragged over the page is files, and not text or a link. */
function isDraggingFiles(event: React.DragEvent): boolean {
  return [...event.dataTransfer.types].includes('Files')
}

/**
 * A field that takes files: dropped on it, or chosen with the button. It
 * keeps where each file is on this computer; the app copies them when the
 * session starts.
 */
export function FileDrop({
  who,
  files,
  onChange,
  beside,
  children
}: {
  /** Who gets the files, as the user reads it: "every agent". */
  who: string
  /** Where each file is, in the order given. */
  files: string[]
  onChange: (files: string[]) => void
  /** What stands at the right of the line of the button, when there is something. */
  beside?: React.ReactNode
  /** The text field the files go with. */
  children: React.ReactNode
}): React.JSX.Element {
  const [over, setOver] = useState(false)
  const [note, setNote] = useState<string>()

  /** Adds the files not on the list yet. */
  function addFiles(paths: string[]): void {
    const fresh = [...new Set(paths)].filter((path) => path !== '' && !files.includes(path))
    if (fresh.length > 0) onChange([...files, ...fresh])
  }

  function pickFiles(): void {
    window.api
      .pickFiles()
      .then((paths) => {
        setNote(undefined)
        addFiles(paths)
      })
      .catch((error: unknown) => setNote(errorText(error)))
  }

  function dropFiles(event: React.DragEvent): void {
    const paths: string[] = []
    let folders = 0
    for (const item of [...event.dataTransfer.items]) {
      if (item.kind !== 'file') continue
      // A folder comes as a file too: only its entry tells.
      if (item.webkitGetAsEntry?.()?.isDirectory) {
        folders += 1
        continue
      }
      const file = item.getAsFile()
      if (file !== null) paths.push(window.api.filePathOf(file))
    }
    setNote(folders > 0 ? 'Folders are not taken: drop the files in them.' : undefined)
    addFiles(paths)
  }

  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-lg',
        over && 'outline-2 outline-offset-4 outline-ring outline-dashed'
      )}
      onDragOver={(event) => {
        if (!isDraggingFiles(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={(event) => {
        // Moving over a child is not leaving.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(event) => {
        if (!isDraggingFiles(event)) return
        event.preventDefault()
        setOver(false)
        dropFiles(event)
      }}
    >
      {children}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={pickFiles}>
          <Paperclip data-icon="inline-start" />
          Attach files for {who}…
        </Button>
        <span className="text-xs text-muted-foreground">
          {over ? `Drop to attach for ${who}.` : 'Or drop files, pictures and documents here.'}
        </span>
        {beside !== undefined && <div className="ml-auto">{beside}</div>}
      </div>
      {note !== undefined && (
        <p role="status" className="text-xs text-muted-foreground">
          {note}
        </p>
      )}
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={`Files attached for ${who}`}>
          {files.map((file) => (
            <FileChip
              key={file}
              file={file}
              onRemove={() => onChange(files.filter((other) => other !== file))}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
