import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'

/** Why a session could not start, each reason in the words of the app or of the CLI. */
export function StartProblems({
  problems,
  title = 'The session could not start',
  onClose
}: {
  /** Null when the dialog is closed. */
  problems: string[] | null
  /** What failed: a start, or something else done with a session. */
  title?: string
  onClose: () => void
}): React.JSX.Element {
  return (
    <AlertDialog open={problems !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            {problems !== null && problems.length > 1 ? (
              <ul className="list-disc pl-5 text-left">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            ) : (
              <p>{problems?.[0]}</p>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction>OK</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
