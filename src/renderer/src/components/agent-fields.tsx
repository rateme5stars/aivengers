import { useId } from 'react'
import type { AgentCatalog } from '@shared/api'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { effortForModel, type AgentChoice } from '@/lib/agent-choice'
import { cn } from '@/lib/utils'

interface Choice {
  value: string
  label: string
}

/**
 * The model, effort and permission mode of one agent, each as its CLI lists
 * them. A field not chosen yet shows "Choose…".
 */
export function AgentFields({
  catalog,
  value,
  onChange,
  inline = false,
  disabled = false,
  locked = [],
  className
}: {
  catalog: AgentCatalog
  value: AgentChoice
  onChange: (choice: AgentChoice) => void
  /** In one row of small fields, as in the bar above an agent's chat. */
  inline?: boolean
  /** No field can be changed, such as while the agent is in a turn. */
  disabled?: boolean
  /** The fields that cannot be changed now, by their key: "model", "effort", "mode". */
  locked?: string[]
  className?: string
}): React.JSX.Element {
  const id = useId()
  const model = catalog.models.find((one) => one.id === value.model)
  const efforts = model?.efforts ?? []

  const fields: {
    key: string
    label: string
    value: string
    choices: Choice[]
    /** Why it cannot be chosen yet: it shows, locked, with these words. */
    waiting?: string
    pick: (next: string) => AgentChoice
  }[] = [
    {
      key: 'model',
      label: 'Model',
      value: value.model,
      choices: catalog.models.map((one) => ({ value: one.id, label: one.label })),
      pick: (next) => ({
        ...value,
        model: next,
        effort: effortForModel(
          catalog.models.find((one) => one.id === next),
          value.effort
        )
      })
    },
    {
      key: 'effort',
      label: 'Effort',
      value: value.effort,
      choices: efforts.map((effort) => ({ value: effort, label: effort })),
      // The efforts are those of the model: until one is chosen, there is no list yet.
      ...(model === undefined && catalog.models.some((one) => one.efforts.length > 0)
        ? { waiting: 'Choose a model first' }
        : {}),
      pick: (next) => ({ ...value, effort: next })
    },
    {
      key: 'mode',
      label: inline ? 'Mode' : 'Permission mode',
      value: value.mode,
      choices: catalog.modes.map((mode) => ({ value: mode.id, label: mode.label })),
      pick: (next) => ({ ...value, mode: next })
    }
  ]

  return (
    <div
      className={cn(
        'flex',
        inline ? 'items-center gap-3 overflow-x-auto' : 'flex-wrap gap-4',
        className
      )}
    >
      {fields
        .filter((field) => field.choices.length > 0 || field.waiting !== undefined)
        .map((field) => (
          <div
            key={field.key}
            className={cn(
              'flex gap-2',
              // In a form each field takes an even share of the line.
              inline ? 'shrink-0 items-center' : 'min-w-44 flex-1 flex-col'
            )}
          >
            <Label
              htmlFor={`${id}-${field.key}`}
              className={cn(inline && 'text-xs text-muted-foreground')}
            >
              {field.label}
            </Label>
            <Select
              value={field.value}
              disabled={disabled || locked.includes(field.key) || field.waiting !== undefined}
              onValueChange={(next) => next !== field.value && onChange(field.pick(next))}
            >
              <SelectTrigger
                id={`${id}-${field.key}`}
                size={inline ? 'sm' : 'default'}
                className={cn(!inline && 'w-full')}
              >
                <SelectValue placeholder={field.waiting ?? 'Choose…'} />
              </SelectTrigger>
              <SelectContent>
                {field.choices.map((choice) => (
                  <SelectItem key={choice.value} value={choice.value}>
                    {choice.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ))}
    </div>
  )
}
