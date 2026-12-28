import { useEffect, useId, useState } from 'react'
import { ShieldOff } from 'lucide-react'
import type { FenceState } from '@shared/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'

/**
 * Whether the session to start has a fence. It has one unless the user says
 * no, and says it twice: the box, then the dialog that tells what goes with
 * the fence. On a system with no sandbox there is nothing to choose, and it
 * says so. It is a line of the card it stands in.
 */
export function FenceChoice({
  unfenced,
  onChange
}: {
  /** Whether the user chose to start without a fence. */
  unfenced: boolean
  onChange: (unfenced: boolean) => void
}): React.JSX.Element {
  const id = useId()
  const [fence, setFence] = useState<FenceState>()
  /** While the dialog asks whether the user means it. */
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    window.api
      .fenceState()
      .then(setFence)
      .catch(() => undefined)
  }, [])
  const none = fence?.enforced === false

  return (
    <div className="flex flex-wrap items-center gap-2">
      {none ? (
        <p className="text-sm text-muted-foreground">
          This system has no sandbox that the app can use: the agents of this session run as they do
          in a terminal, and nothing holds them to the paths you closed.
        </p>
      ) : (
        <>
          <Checkbox
            id={`${id}-unfenced`}
            checked={unfenced}
            onCheckedChange={(checked) => (checked === true ? setAsking(true) : onChange(false))}
          />
          <Label htmlFor={`${id}-unfenced`}>Start without the fence</Label>
        </>
      )}
      {(unfenced || none) && (
        <Badge variant="outline" className="tone tone-warn">
          <ShieldOff data-icon="inline-start" aria-hidden />
          No fence
        </Badge>
      )}

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start without the fence?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="flex flex-col gap-2 text-left">
                <p>The agents of this session will run as they do in a terminal:</p>
                <ul className="list-disc pl-5">
                  <li>
                    They can read and write whatever your account can, in the project and outside
                    it.
                  </li>
                  <li>
                    Nothing holds them to the paths you closed, nor to files that hold secrets. They
                    are told of the list and asked to leave it alone.
                  </li>
                  <li>What each CLI asks you before it acts stays as its permission mode says.</li>
                </ul>
                <p>This cannot be changed once the session has started.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep the fence</AlertDialogCancel>
            <AlertDialogAction onClick={() => onChange(true)}>Start without it</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
