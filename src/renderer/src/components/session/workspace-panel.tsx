import { createElement, useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, Folder, FolderOpen, Lock, RefreshCw } from 'lucide-react'
import type { ClosedPath, FolderEntry, Project } from '@shared/api'
import { Button } from '@/components/ui/button'
import { fileIcon } from '@/lib/file-icons'
import { cn } from '@/lib/utils'

/** A folder shows this many entries: a folder of packages can hold tens of thousands. */
const MAX_ENTRIES = 300

/** Why the agents cannot reach an entry; undefined when they can. */
function whyClosed(entry: FolderEntry, closed: ClosedPath[]): string | undefined {
  const by = closed.find((one) => one.path === entry.path || entry.path.startsWith(one.path + '/'))
  if (by !== undefined) {
    const where =
      by.path === entry.path
        ? 'You closed it to the agents'
        : `Inside ${by.path}, which you closed to the agents`
    return by.why === undefined ? `${where}.` : `${where}: ${by.why}`
  }
  return entry.secret ? 'Closed to the agents: its name says it holds a secret.' : undefined
}

/** What a row needs of the tree. */
interface Tree {
  closed: ClosedPath[]
  open: Set<string>
  folders: Record<string, FolderEntry[] | undefined>
  onToggle: (path: string) => void
}

function Row({
  entry,
  depth,
  tree
}: {
  entry: FolderEntry
  depth: number
  tree: Tree
}): React.JSX.Element {
  const why = whyClosed(entry, tree.closed)
  const expanded = tree.open.has(entry.path)
  const inside = tree.folders[entry.path]
  const indent = { paddingLeft: `${depth * 0.75 + 0.5}rem` }
  const label = (
    <>
      {entry.dir ? (
        <ChevronRight
          aria-hidden
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform',
            expanded && 'rotate-90'
          )}
        />
      ) : (
        <span className="size-4 shrink-0" />
      )}
      {createElement(entry.dir ? (expanded ? FolderOpen : Folder) : fileIcon(entry.name), {
        'aria-hidden': true,
        className: cn(
          'size-4 shrink-0',
          entry.dir && why === undefined ? 'text-primary' : 'text-muted-foreground'
        )
      })}
      {/* What the fence keeps from the agents is struck through. */}
      <span
        className={cn(
          'min-w-0 truncate',
          why !== undefined && 'text-muted-foreground line-through'
        )}
      >
        {entry.name}
      </span>
      {why !== undefined && (
        <>
          <Lock aria-hidden className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
          <span className="sr-only">{why}</span>
        </>
      )}
    </>
  )
  const row = 'flex h-7 w-full items-center gap-1.5 rounded-sm pr-2 text-left text-sm'
  return (
    <li role="treeitem" aria-expanded={entry.dir ? expanded : undefined} aria-selected={false}>
      {entry.dir ? (
        <button
          type="button"
          className={cn(
            row,
            'outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50'
          )}
          style={indent}
          title={why ?? entry.path}
          onClick={() => tree.onToggle(entry.path)}
        >
          {label}
        </button>
      ) : (
        <div className={cn(row, 'hover:bg-muted/60')} style={indent} title={why ?? entry.path}>
          {label}
        </div>
      )}
      {entry.dir && expanded && (
        <ul role="group">
          {inside === undefined ? (
            <Note depth={depth + 1}>Reading…</Note>
          ) : inside.length === 0 ? (
            <Note depth={depth + 1}>Empty</Note>
          ) : (
            <>
              {inside.slice(0, MAX_ENTRIES).map((child) => (
                <Row key={child.path} entry={child} depth={depth + 1} tree={tree} />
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
      role="none"
      className="flex h-7 items-center text-sm text-muted-foreground"
      style={{ paddingLeft: `${depth * 0.75 + 2}rem` }}
    >
      {children}
    </li>
  )
}

/**
 * The folder of the project as a tree, as the side bar of an editor shows
 * it: a folder is read when it is opened. What the fence keeps from the
 * agents, the paths the user closed and the files that hold secrets by their
 * name, is struck through. The folders that are open are read again each
 * time `changes` changes: the agents change files while they work.
 */
export function WorkspacePanel({
  project,
  changes
}: {
  project: Project
  /** Any value that changes when the files may have changed, such as the turns that ended. */
  changes: unknown
}): React.JSX.Element {
  const [folders, setFolders] = useState<Record<string, FolderEntry[] | undefined>>({})
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [closed, setClosed] = useState<ClosedPath[]>([])

  const readFolder = useCallback(
    (path: string) => {
      window.api
        .listFolder(project.path, path)
        .then((entries) => setFolders((all) => ({ ...all, [path]: entries })))
        // A folder that cannot be read, or is gone, shows as empty.
        .catch(() => setFolders((all) => ({ ...all, [path]: [] })))
    },
    [project.path]
  )

  /** Reads again the project folder and every folder that is open. */
  const readOpenFolders = useCallback(
    (paths: Iterable<string>) => {
      readFolder('')
      for (const path of paths) readFolder(path)
      window.api
        .closedPaths(project.path)
        .then(setClosed)
        .catch(() => undefined)
    },
    [project.path, readFolder]
  )

  // The folders open at that moment are read again; opening one does not read them all.
  const openNow = useRef(open)
  useEffect(() => {
    openNow.current = open
  }, [open])
  useEffect(() => {
    readOpenFolders(openNow.current)
  }, [changes, readOpenFolders])

  const tree: Tree = {
    closed,
    open,
    folders,
    onToggle: (path) => {
      const next = new Set(open)
      if (next.has(path)) next.delete(path)
      else {
        next.add(path)
        readFolder(path)
      }
      setOpen(next)
    }
  }
  const root = folders['']

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-labelledby="workspace-title">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <h2
          id="workspace-title"
          className="min-w-0 truncate text-xs font-semibold tracking-wide text-muted-foreground uppercase"
          title={project.path}
        >
          {project.name}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto size-7"
          aria-label="Read the files again"
          title="Read the files again"
          onClick={() => readOpenFolders(open)}
        >
          <RefreshCw />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {root === undefined ? (
          <p className="p-2 text-sm text-muted-foreground">Reading…</p>
        ) : root.length === 0 ? (
          <p className="p-2 text-sm text-muted-foreground">The project folder is empty.</p>
        ) : (
          <ul role="tree" aria-label="The files of the project">
            {root.slice(0, MAX_ENTRIES).map((entry) => (
              <Row key={entry.path} entry={entry} depth={0} tree={tree} />
            ))}
          </ul>
        )}
      </div>
      <p className="border-t px-3 py-2 text-xs text-muted-foreground">
        <span className="line-through">Struck through</span>: closed to the agents, by you or
        because its name says it holds a secret.
      </p>
    </section>
  )
}
