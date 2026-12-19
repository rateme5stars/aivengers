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
  FolderOpen,
  type LucideIcon
} from 'lucide-react'
import type { FolderEntry } from '@shared/api'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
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

function Row({
  entry,
  depth,
  open,
  folders,
  onToggle
}: {
  entry: FolderEntry
  depth: number
  open: Set<string>
  folders: Record<string, FolderEntry[] | undefined>
  onToggle: (path: string) => void
}): React.JSX.Element {
  const expanded = open.has(entry.path)
  const icon = createElement(entry.dir ? (expanded ? FolderOpen : Folder) : fileIcon(entry.name), {
    'aria-hidden': true,
    className: cn('size-4 shrink-0', entry.dir ? 'text-primary' : 'text-muted-foreground')
  })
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
        {icon}
        <span className="min-w-0 shrink-[2] truncate text-sm" title={entry.path}>
          {entry.name}
        </span>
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
                <Row
                  key={child.path}
                  entry={child}
                  depth={depth + 1}
                  open={open}
                  folders={folders}
                  onToggle={onToggle}
                />
              ))}
              {inside.length > MAX_ENTRIES && (
                <Note depth={depth + 1}>{inside.length - MAX_ENTRIES} more are not shown.</Note>
              )}
            </>
          )}
        </ul>
      )}
    </li>
  )
}

/**
 * The files of the project as a tree. A folder is read when it is opened.
 * Give it the project folder as its key: another project is another tree.
 */
export function ProjectFiles({ dir }: { dir: string }): React.JSX.Element {
  const [children, setChildren] = useState<Record<string, FolderEntry[] | undefined>>({})
  const [open, setOpen] = useState<Set<string>>(new Set())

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
  }, [read])

  const root = children['']
  return (
    <Card>
      <CardHeader>
        <CardTitle>The files of the project</CardTitle>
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
                <Row
                  key={entry.path}
                  entry={entry}
                  depth={0}
                  open={open}
                  folders={children}
                  onToggle={(path) => {
                    const next = new Set(open)
                    if (next.has(path)) next.delete(path)
                    else {
                      next.add(path)
                      if (children[path] === undefined) read(path)
                    }
                    setOpen(next)
                  }}
                />
              ))}
            </ul>
          )}
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
