import { createElement, useCallback, useEffect, useState } from 'react'
import {
  ChevronRight,
  File,
  FileArchive,
  FileCode,
  FileCog,
  FileImage,
  FileJson,
  FileKey,
  FileSpreadsheet,
  FileTerminal,
  FileText,
  Folder,
  FolderLock,
  FolderOpen,
  ShieldAlert,
  type LucideIcon
} from 'lucide-react'
import type { ClosedPath, FenceState, FolderEntry } from '@shared/api'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { errorText } from '@/lib/errors'
import { cn } from '@/lib/utils'

/** A folder shows this many entries: a folder of packages can hold tens of thousands. */
const MAX_ENTRIES = 300

const BY_EXTENSION: [LucideIcon, string[]][] = [
  [FileKey, ['pem', 'key', 'p12', 'pfx', 'crt', 'cer', 'keystore', 'jks', 'env']],
  [FileJson, ['json', 'jsonc', 'json5']],
  [FileCog, ['yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'lock', 'xml', 'plist']],
  [FileTerminal, ['sh', 'bash', 'zsh', 'fish', 'bat', 'cmd', 'ps1']],
  [FileImage, ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'icns', 'bmp', 'tiff']],
  [FileSpreadsheet, ['csv', 'tsv', 'xls', 'xlsx', 'ods', 'parquet', 'sqlite', 'db']],
  [FileArchive, ['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'dmg', 'jar']],
  [FileText, ['md', 'mdx', 'txt', 'rst', 'pdf', 'doc', 'docx', 'log']],
  [
    FileCode,
    ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c']
  ],
  [FileCode, ['h', 'cpp', 'hpp', 'cs', 'php', 'dart', 'lua', 'sql', 'html', 'css', 'scss', 'vue']]
]

/** The icon of a file, by what its name says it holds. */
function fileIcon(name: string): LucideIcon {
  const lower = name.toLowerCase()
  // A file of settings for one environment, such as ".env" and ".env.local".
  if (lower === '.env' || lower.startsWith('.env.')) return FileKey
  const extension = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : ''
  return BY_EXTENSION.find(([, extensions]) => extensions.includes(extension))?.[0] ?? File
}

/** Errors that nobody shows. */
const IGNORE_ERROR = (): void => {}

/** The closed path that holds `path`: itself, or a folder above it. */
function closedPathHolding(closed: ClosedPath[], path: string): ClosedPath | undefined {
  return closed.find((one) => one.path === path || path.startsWith(one.path + '/'))
}

/** A line under a folder that says what it holds instead of entries. */
function Note({
  depth,
  children
}: {
  depth: number
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <li
      className="py-1 text-sm text-muted-foreground"
      style={{ paddingLeft: `${depth * 1.25 + 2}rem` }}
    >
      {children}
    </li>
  )
}

/** What a row does with the paths: open a folder, close a path to the agents, say why. */
interface RowWays {
  closed: ClosedPath[]
  open: Set<string>
  folders: Record<string, FolderEntry[] | undefined>
  onToggle: (path: string) => void
  onClose: (path: string, close: boolean) => void
  onWhy: (path: string, why: string) => void
}

function Row({
  entry,
  depth,
  ways
}: {
  entry: FolderEntry
  depth: number
  ways: RowWays
}): React.JSX.Element {
  const { closed, open, folders, onToggle, onClose, onWhy } = ways
  const by = closedPathHolding(closed, entry.path)
  const own = by?.path === entry.path
  const expanded = open.has(entry.path)
  const icon = createElement(
    entry.dir
      ? by !== undefined
        ? FolderLock
        : expanded
          ? FolderOpen
          : Folder
      : fileIcon(entry.name),
    {
      'aria-hidden': true,
      className: cn(
        'size-4 shrink-0',
        entry.dir && by === undefined ? 'text-primary' : 'text-muted-foreground'
      )
    }
  )
  const inside = folders[entry.path]
  return (
    <li>
      <div
        className="flex min-h-9 items-center gap-2 rounded-md pr-2 hover:bg-muted/60"
        style={{ paddingLeft: `${depth * 1.25 + 0.25}rem` }}
      >
        {entry.dir ? (
          <button
            type="button"
            aria-label={`${expanded ? 'Close' : 'Open'} the folder ${entry.path}`}
            aria-expanded={expanded}
            className="flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            onClick={() => onToggle(entry.path)}
          >
            <ChevronRight className={cn('size-4 transition-transform', expanded && 'rotate-90')} />
          </button>
        ) : (
          <span className="size-6 shrink-0" />
        )}
        <Checkbox
          aria-label={`Close ${entry.path} to the agents`}
          checked={by !== undefined}
          // A path inside a closed folder is closed with it.
          disabled={by !== undefined && !own}
          onCheckedChange={(checked) => onClose(entry.path, checked === true)}
        />
        {icon}
        <span
          className={cn(
            'min-w-0 shrink-[2] truncate text-sm',
            by !== undefined && 'text-muted-foreground line-through'
          )}
          title={entry.path}
        >
          {entry.name}
        </span>
        {own && (
          <Input
            aria-label={`Why ${entry.path} is closed (optional)`}
            placeholder="Why (optional)"
            defaultValue={by.why ?? ''}
            maxLength={200}
            className="ml-auto h-7 w-0 min-w-32 flex-[1_1_8rem] text-sm"
            onBlur={(event) => {
              if (event.target.value.trim() !== (by.why ?? ''))
                onWhy(entry.path, event.target.value)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
          />
        )}
      </div>
      {entry.dir && expanded && (
        <ul>
          {inside === undefined ? (
            <Note depth={depth + 1}>Reading…</Note>
          ) : inside.length === 0 ? (
            <Note depth={depth + 1}>Empty</Note>
          ) : (
            <>
              {inside.slice(0, MAX_ENTRIES).map((child) => (
                <Row key={child.path} entry={child} depth={depth + 1} ways={ways} />
              ))}
              {inside.length > MAX_ENTRIES && (
                <Note depth={depth + 1}>
                  {inside.length - MAX_ENTRIES} more are not shown. Close the folder to close them
                  all.
                </Note>
              )}
            </>
          )}
        </ul>
      )}
    </li>
  )
}

/**
 * The files of the project as a tree; a folder is read when it is opened.
 * What the user ticks is closed to every agent: the system keeps it from
 * them where it has a sandbox. Give it the project folder as its key:
 * another project is another tree.
 */
export function ProjectFiles({
  dir,
  onError = IGNORE_ERROR
}: {
  dir: string
  onError?: (message: string) => void
}): React.JSX.Element {
  const [children, setChildren] = useState<Record<string, FolderEntry[] | undefined>>({})
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [closed, setClosed] = useState<ClosedPath[]>([])
  const [fence, setFence] = useState<FenceState>()

  const read = useCallback(
    (path: string) => {
      window.api
        .listFolder(dir, path)
        .then((entries) => setChildren((all) => ({ ...all, [path]: entries })))
        // A folder that cannot be read shows as empty.
        .catch(() => setChildren((all) => ({ ...all, [path]: [] })))
    },
    [dir]
  )

  useEffect(() => {
    read('')
    window.api
      .closedPaths(dir)
      .then(setClosed)
      .catch((error: unknown) => onError(errorText(error)))
    window.api
      .fenceState()
      .then(setFence)
      .catch(() => undefined)
  }, [dir, read, onError])

  /** Keeps the paths the user closed; shown at once, and back as they were if they cannot be kept. */
  const save = (next: ClosedPath[]): void => {
    const before = closed
    setClosed(next)
    window.api
      .setClosedPaths(dir, next)
      .then(setClosed)
      .catch((error: unknown) => {
        setClosed(before)
        onError(errorText(error))
      })
  }

  const ways: RowWays = {
    closed,
    open,
    folders: children,
    onToggle: (path) => {
      const next = new Set(open)
      if (next.has(path)) next.delete(path)
      else {
        next.add(path)
        if (children[path] === undefined) read(path)
      }
      setOpen(next)
    },
    onClose: (path, close) =>
      save(
        close
          ? // What lies inside is closed with the folder: its own entries go.
            [...closed.filter((one) => !one.path.startsWith(path + '/')), { path }]
          : closed.filter((one) => one.path !== path)
      ),
    onWhy: (path, why) =>
      save(
        closed.map((one) =>
          one.path !== path ? one : why.trim() === '' ? { path } : { path, why: why.trim() }
        )
      )
  }

  const root = children['']
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          What the agents cannot read
          {closed.length > 0 && <Badge variant="secondary">{closed.length} closed</Badge>}
          {fence?.enforced === false && (
            <Badge variant="outline" className="tone tone-warn">
              <ShieldAlert data-icon="inline-start" />
              Nothing holds the agents to it
            </Badge>
          )}
        </CardTitle>
        {/* Only a system that cannot hold the agents to the list needs words here. */}
        {fence?.enforced === false && (
          <CardDescription>
            {fence.platform === 'linux'
              ? 'This system has no working bubblewrap (the "bwrap" command), so nothing holds the agents to it: install it to make the limit hold.'
              : 'This system has no sandbox that the app can use, so nothing holds the agents to it.'}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {/* The limit is on the part that scrolls: on the frame alone, the list runs out of it. */}
        <ScrollArea className="rounded-md border *:data-[slot=scroll-area-viewport]:max-h-[32rem]">
          {root === undefined ? (
            <p className="p-3 text-sm text-muted-foreground">Reading…</p>
          ) : root.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">The project folder is empty.</p>
          ) : (
            <ul aria-label="The files of the project" className="p-1">
              {root.slice(0, MAX_ENTRIES).map((entry) => (
                <Row key={entry.path} entry={entry} depth={0} ways={ways} />
              ))}
            </ul>
          )}
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
