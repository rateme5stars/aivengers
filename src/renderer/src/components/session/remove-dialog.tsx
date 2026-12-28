import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'

/** No agent goes on with the work: no name of an agent starts with a space. */
const NOBODY = ' nobody'

/**
 * Asks the user before an agent is taken out of the session for good, and
 * which agent goes on with its work, when one does.
 */
export function RemoveDialog({
  agent,
  others,
  canWrite,
  onRemove,
  onClose
}: {
  /** The agent that leaves. */
  agent: string
  /** The agents that can go on with its work: those that are there. */
  others: string[]
  /** Its CLI can write the handover: it is there, and not away or on a break. */
  canWrite: boolean
  onRemove: (handOverTo?: string) => void
  onClose: () => void
}): React.JSX.Element {
  const id = useId()
  const [to, setTo] = useState(NOBODY)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Remove {agent}</DialogTitle>
          <DialogDescription>
            {agent} leaves the session for good: its conversation in its CLI is deleted, and its
            name is not used again here. What it wrote stays in the room.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-to`}>Hand its work over to</Label>
          <Select value={to} onValueChange={setTo}>
            <SelectTrigger id={`${id}-to`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NOBODY}>Nobody</SelectItem>
              {others.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {to !== NOBODY && (
            <p className="text-sm text-muted-foreground">
              {canWrite
                ? `${agent} writes the handover for ${to} in a last turn, then leaves.`
                : `${agent} cannot write now: ${to} gets what the app kept of its work.`}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              onRemove(to === NOBODY ? undefined : to)
              onClose()
            }}
          >
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
