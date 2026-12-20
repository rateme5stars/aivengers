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
import { effortWith, type AgentChoice } from '@/lib/agent-choice'

/** A Select cannot hold an empty value: this one stands for "the CLI decides". */
const DEFAULT = '__default__'

interface Choice {
  value: string
  label: string
}

/** The model, effort and permission mode of one agent, each as its CLI lists them. */
export function AgentFields({
  catalog,
  value,
  onChange
}: {
  catalog: AgentCatalog
  value: AgentChoice
  onChange: (choice: AgentChoice) => void
}): React.JSX.Element {
  const id = useId()
  const model = catalog.models.find((one) => one.id === value.model)
  const efforts = model?.efforts ?? []

  const fields: {
    key: string
    label: string
    value: string
    choices: Choice[]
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
        effort: effortWith(
          catalog.models.find((one) => one.id === next),
          value.effort
        )
      })
    },
    {
      key: 'effort',
      label: 'Effort',
      value: value.effort || DEFAULT,
      // A model with a default effort of its own has no "Default": that one is chosen.
      choices:
        efforts.length === 0
          ? []
          : [
              ...(model?.defaultEffort === undefined ? [{ value: DEFAULT, label: 'Default' }] : []),
              ...efforts.map((effort) => ({ value: effort, label: effort }))
            ],
      pick: (next) => ({ ...value, effort: next === DEFAULT ? '' : next })
    },
    {
      key: 'mode',
      label: 'Permission mode',
      value: value.mode || DEFAULT,
      choices:
        catalog.modes.length === 0
          ? []
          : [
              { value: DEFAULT, label: 'Default' },
              ...catalog.modes.map((mode) => ({ value: mode.id, label: mode.label }))
            ],
      pick: (next) => ({ ...value, mode: next === DEFAULT ? '' : next })
    }
  ]

  return (
    <div className="flex flex-wrap gap-4">
      {fields
        .filter((field) => field.choices.length > 0)
        .map((field) => (
          <div key={field.key} className="flex flex-col gap-2">
            <Label htmlFor={`${id}-${field.key}`}>{field.label}</Label>
            <Select
              value={field.value}
              onValueChange={(next) => next !== field.value && onChange(field.pick(next))}
            >
              <SelectTrigger id={`${id}-${field.key}`} className="min-w-44">
                <SelectValue />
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
