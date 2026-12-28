import { useEffect, useId, useState } from 'react'
import { Loader2 } from 'lucide-react'
import type { AgentCatalog, AgentRef, AgentSetting } from '@shared/api'
import { AgentFields } from '@/components/agent-fields'
import { FileDrop } from '@/components/file-drop'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  emptyFields,
  firstChoice,
  newNameProblem,
  nextFreeName,
  type AgentChoice
} from '@/lib/agent-choice'
import { errorText } from '@/lib/errors'

/**
 * Sets up an agent that comes into a session that runs: one the user adds,
 * or one that takes the place of another. The user chooses its CLI, names
 * it, and gives it what it alone gets.
 */
export function AgentDialog({
  title,
  description,
  submit,
  taken,
  handOver,
  onSubmit,
  onClose
}: {
  title: string
  description: string
  /** What the button that sends it says. */
  submit: string
  /** The names of every agent that is or was in the session: the new one has another. */
  taken: string[]
  /** For a swap: the agent that leaves, whose work the new one can be given. */
  handOver?: { from: string; note: string }
  /** Sends it; gives every reason it could not come, none when it did. */
  onSubmit: (agent: AgentSetting, handOver: boolean) => Promise<string[]>
  onClose: () => void
}): React.JSX.Element {
  const id = useId()
  const [clis, setClis] = useState<AgentRef[]>()
  const [brand, setBrand] = useState('')
  const [catalog, setCatalog] = useState<AgentCatalog>()
  const [name, setName] = useState('')
  /** The user wrote the name: it is not replaced when the CLI changes. */
  const [named, setNamed] = useState(false)
  const [choice, setChoice] = useState<AgentChoice>({ model: '', effort: '', mode: '' })
  const [context, setContext] = useState('')
  const [files, setFiles] = useState<string[]>([])
  const [withWork, setWithWork] = useState(true)
  const [problems, setProblems] = useState<string[]>([])
  const [sending, setSending] = useState(false)

  useEffect(() => {
    let live = true
    window.api
      .listAgents()
      .then((list) => live && setClis(list.filter((cli) => cli.available)))
      .catch((error: unknown) => live && setProblems([errorText(error)]))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (brand === '') return
    let live = true
    window.api
      .readCatalog(brand)
      .then((read) => {
        if (!live) return
        setCatalog(read)
        setChoice(firstChoice(read))
      })
      .catch((error: unknown) => live && setProblems([errorText(error)]))
    return () => {
      live = false
    }
  }, [brand])

  /** Chooses the CLI: the name follows it until the user writes one. */
  function chooseCli(next: string): void {
    setBrand(next)
    setCatalog(undefined)
    setProblems([])
    const cli = clis?.find((one) => one.name === next)
    if (!named && cli !== undefined) setName(nextFreeName(taken, cli.title))
  }

  const nameProblem = brand === '' ? undefined : newNameProblem(taken, name)
  const empty = catalog === undefined ? [] : emptyFields(catalog, choice)
  const ready = catalog !== undefined && nameProblem === undefined && empty.length === 0 && !sending
  const who = name.trim() || 'this agent'

  function sendAgent(): void {
    setSending(true)
    setProblems([])
    onSubmit(
      {
        brand,
        name: name.trim(),
        ...choice,
        ...(context.trim() === '' ? {} : { context }),
        ...(files.length === 0 ? {} : { files })
      },
      handOver !== undefined && withWork
    )
      .then((found) => {
        if (found.length === 0) onClose()
        else setProblems(found)
      })
      .catch((error: unknown) => setProblems([errorText(error)]))
      .finally(() => setSending(false))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <FileDrop who={who} files={files} onChange={setFiles}>
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start gap-4">
              <div className="flex min-w-44 flex-1 flex-col gap-2">
                <Label htmlFor={`${id}-cli`}>CLI</Label>
                <Select value={brand} onValueChange={chooseCli} disabled={clis === undefined}>
                  <SelectTrigger id={`${id}-cli`} className="w-full">
                    <SelectValue placeholder={clis === undefined ? 'Looking…' : 'Choose…'} />
                  </SelectTrigger>
                  <SelectContent>
                    {(clis ?? []).map((cli) => (
                      <SelectItem key={cli.name} value={cli.name}>
                        {cli.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex min-w-44 flex-1 flex-col gap-2">
                <Label htmlFor={`${id}-name`}>Name</Label>
                <Input
                  id={`${id}-name`}
                  value={name}
                  disabled={brand === ''}
                  aria-invalid={nameProblem !== undefined}
                  aria-describedby={nameProblem && `${id}-name-problem`}
                  onChange={(event) => {
                    setNamed(true)
                    setName(event.target.value)
                  }}
                />
                {nameProblem !== undefined && (
                  <p id={`${id}-name-problem`} className="text-sm text-destructive">
                    {nameProblem}
                  </p>
                )}
              </div>
            </div>

            {brand !== '' && catalog === undefined && problems.length === 0 && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                Reading its models…
              </p>
            )}
            {catalog !== undefined && (
              <AgentFields
                className="flex flex-wrap items-start gap-4"
                catalog={catalog}
                value={choice}
                onChange={setChoice}
              />
            )}

            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-context`}>Private context</Label>
              <Textarea
                id={`${id}-context`}
                className="max-h-40"
                value={context}
                onChange={(event) => setContext(event.target.value)}
                placeholder={`Only ${who} sees this.`}
              />
            </div>

            {handOver !== undefined && (
              <div className="flex items-start gap-2">
                <Checkbox
                  id={`${id}-work`}
                  checked={withWork}
                  onCheckedChange={(checked) => setWithWork(checked === true)}
                />
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`${id}-work`}>Hand the work of {handOver.from} over to it</Label>
                  <p className="text-sm text-muted-foreground">{handOver.note}</p>
                </div>
              </div>
            )}
          </div>
        </FileDrop>

        {problems.length > 0 && (
          <Alert variant="destructive">
            <AlertTitle>It could not be done</AlertTitle>
            <AlertDescription>
              <ul className="list-inside list-disc">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!ready} onClick={sendAgent}>
            {sending && <Loader2 className="animate-spin" data-icon="inline-start" />}
            {submit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
