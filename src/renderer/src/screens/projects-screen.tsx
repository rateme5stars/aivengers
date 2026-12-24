import { useEffect, useId, useState } from 'react'
import { FolderOpen, Pencil, Trash2 } from 'lucide-react'
import type { Project } from '@shared/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { StartProblems } from '@/components/start-problems'
import { errorText } from '@/lib/errors'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'

/** The first screen: open a folder as a project, or one of the recent projects. */
export function ProjectsScreen({
  onOpen,
  onRemoved
}: {
  onOpen: (project: Project) => void
  /** A project left the list, by its path: it is open nowhere any more. */
  onRemoved?: (path: string) => void
}): React.JSX.Element {
  const [recent, setRecent] = useState<Project[]>([])
  /** The project being renamed, and the name as typed. */
  const [renaming, setRenaming] = useState<Project | null>(null)
  const [draft, setDraft] = useState('')
  const renameId = useId()
  /** The path of the project being removed: its sessions go first, which takes a while. */
  const [removing, setRemoving] = useState<string | null>(null)
  const [problems, setProblems] = useState<string[] | null>(null)

  useEffect(() => {
    window.api.recentProjects().then(setRecent)
  }, [])

  async function chooseProjectFolder(): Promise<void> {
    const project = await window.api.openProject()
    if (project) onOpen(project)
  }

  async function reopenProject(path: string): Promise<void> {
    const project = await window.api.reopenProject(path)
    if (project) onOpen(project)
    // The folder is gone: show the list as it is now.
    else setRecent(await window.api.recentProjects())
  }

  async function submitRename(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    if (renaming === null) return
    await window.api.renameProject(renaming.path, draft)
    setRecent(await window.api.recentProjects())
    setRenaming(null)
  }

  async function removeProject(path: string): Promise<void> {
    setRemoving(path)
    try {
      setRecent(await window.api.removeProject(path))
      onRemoved?.(path)
    } catch (error) {
      setProblems([errorText(error)])
      // Some of its sessions may be gone all the same.
      setRecent(await window.api.recentProjects())
    } finally {
      setRemoving(null)
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-6">
      <Card>
        <CardHeader>
          <CardTitle>Open a project</CardTitle>
          <CardDescription>
            Choose the folder the agents will work in. They discuss first and change no file until
            you approve their plan.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={chooseProjectFolder}>
            <FolderOpen data-icon="inline-start" />
            Choose folder…
          </Button>
        </CardContent>
      </Card>

      {recent.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Recent projects</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableBody>
                {recent.map((project) => (
                  <TableRow
                    key={project.path}
                    // The hover colour is on the cells: a table row cannot have round corners.
                    // A click anywhere on the row opens the project.
                    onClick={() => reopenProject(project.path)}
                    className="cursor-pointer border-0 hover:bg-transparent has-aria-expanded:bg-transparent [&:hover>td]:bg-muted/50 [&>td:first-child]:rounded-l-lg [&>td:last-child]:rounded-r-lg"
                  >
                    <TableCell className="font-medium">
                      {/* The name is a button, so the keyboard can open the project too. */}
                      <button
                        type="button"
                        className="cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={`Open ${project.name}`}
                      >
                        {project.name}
                      </button>
                    </TableCell>
                    <TableCell
                      className="max-w-64 truncate text-muted-foreground"
                      title={project.path}
                    >
                      {removing === project.path ? (
                        <span role="status">Deleting its sessions…</span>
                      ) : (
                        project.path
                      )}
                    </TableCell>
                    {/* Clicks on the buttons and in their dialogs do not open the project. */}
                    <TableCell onClick={(event) => event.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Rename ${project.name}`}
                          disabled={removing !== null}
                          onClick={() => {
                            setDraft(project.name)
                            setRenaming(project)
                          }}
                        >
                          <Pencil />
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              className="border border-transparent text-destructive hover:border-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/15"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Remove ${project.name}`}
                              disabled={removing !== null}
                            >
                              <Trash2 />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Remove {project.name}?</AlertDialogTitle>
                              <AlertDialogDescription>
                                The project leaves this list. Its sessions are deleted, and so is
                                the conversation each agent has in its own CLI: it can no longer be
                                resumed in a terminal. This cannot be undone. The folder{' '}
                                <span className="wrap-anywhere">{project.path}</span> and every file
                                in it stay.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Keep it</AlertDialogCancel>
                              <AlertDialogAction
                                variant="destructive"
                                onClick={() => removeProject(project.path)}
                              >
                                Remove project
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      <Dialog open={renaming !== null} onOpenChange={(next) => !next && setRenaming(null)}>
        <DialogContent>
          <form className="flex flex-col gap-4" onSubmit={submitRename}>
            <DialogHeader>
              <DialogTitle>Rename the project</DialogTitle>
              <DialogDescription>
                The name shows in the app instead of the folder’s. The folder{' '}
                <span className="font-mono wrap-anywhere">{renaming?.path}</span> keeps its name.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor={renameId}>Name</Label>
              <Input
                id={renameId}
                autoFocus
                maxLength={60}
                value={draft}
                placeholder={renaming === null ? '' : folderName(renaming.path)}
                onChange={(event) => setDraft(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                A project starts with the name of its folder. Leave it empty to go back to that.
              </p>
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <StartProblems
        problems={problems}
        title="The project could not be removed"
        onClose={() => setProblems(null)}
      />
    </main>
  )
}

/** The last part of a path: the name of the folder. */
function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}
