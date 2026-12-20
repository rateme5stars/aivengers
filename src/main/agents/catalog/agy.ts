import type { ModelOption, ModeOption, Usage, UsageWindow } from '../../../shared/api'
import { sandboxTool } from '../../fence/machine'
import type { Located } from '../agents'
import { flagValues } from '../help-values'
import { readHelp, run } from '../run'
import {
  collect,
  isoTime,
  list,
  modesOf,
  number,
  object,
  percent,
  text,
  type Catalog
} from './collect'

// Antigravity answers with commands of its own: `agy models`, `agy usage
// --json` and its help. None of them opens a conversation.

/**
 * Reads `agy models`: one `id<TAB>name` a line; its other lines say what it
 * does. Antigravity lists a model once per effort, "Gemini Neon (High)": the
 * names of the efforts it takes, from its help, join those into one model.
 */
export function agyModels(output: string, efforts: string[] = []): ModelOption[] {
  const listed = output
    .split('\n')
    .map((line) => line.split('\t'))
    .filter((parts) => parts.length >= 2 && parts[0].trim() !== '')
    .map(([id, label]) => ({ id: id.trim(), label: label.trim() }))
  if (listed.length === 0) throw new Error('`agy models` listed no models.')
  const known = new Set(efforts.map((effort) => effort.toLowerCase()))
  const models = new Map<string, ModelOption>()
  for (const { id, label } of listed) {
    const split = /^(.+?)\s*\(([^()]+)\)$/.exec(label)
    const effort = split?.[2].toLowerCase()
    if (split === null || effort === undefined || !known.has(effort)) {
      models.set(label, { id, label, efforts: [] })
      continue
    }
    const name = split[1]
    // The first of a model in the list is the effort Antigravity puts first: its default.
    const model = models.get(name) ?? {
      id,
      label: name,
      efforts: [],
      defaultEffort: effort,
      effortIds: {}
    }
    model.efforts.push(effort)
    model.effortIds![effort] = id
    models.set(name, model)
  }
  // The efforts of a model in the order of the help, which goes from the least to the most.
  const order = efforts.map((effort) => effort.toLowerCase())
  for (const model of models.values()) {
    model.efforts.sort((a, b) => order.indexOf(a) - order.indexOf(b))
  }
  return [...models.values()]
}

/** Reads `agy usage --json`: each group of models has its limits, by how much is left. */
export function agyUsage(output: string): Usage {
  const data = object(object(object(JSON.parse(output)).command).data)
  const windows: UsageWindow[] = []
  for (const item of list(data.groups)) {
    const group = object(item)
    for (const one of list(group.buckets)) {
      const bucket = object(one)
      const left = number(bucket.remaining_fraction)
      if (left === undefined) continue
      const name = [text(group.name), text(bucket.window) ?? text(bucket.name)].filter(Boolean)
      const resetsAt = isoTime(bucket.reset_time)
      windows.push({
        label: name.join(' · '),
        usedPercent: percent((1 - left) * 100),
        ...(resetsAt ? { resetsAt } : {})
      })
    }
  }
  if (windows.length === 0) throw new Error('`agy usage` gave no limits the app can read.')
  return { windows }
}

/**
 * The modes of Antigravity that an agent can run in. Its Auto mode runs each
 * command in a sandbox of its own, which cannot start inside the fence of the
 * app on macOS: there it is not offered.
 */
export function agyModes(
  values: string[],
  fenced = process.platform === 'darwin' && sandboxTool() !== undefined
): ModeOption[] {
  const modes = modesOf(values, '--mode')
  return fenced ? modes.filter((mode) => mode.id !== 'auto') : modes
}

export function readAgy(located: Located): Promise<Catalog> {
  const help = readHelp(located)
  // Without its help, the models still come, each effort as a model of its own.
  const efforts = help.then((text) => flagValues(text, '--effort')).catch(() => [])
  return collect({
    models: Promise.all([run(located, ['models']), efforts]).then(([output, names]) =>
      agyModels(output, names)
    ),
    modes: help.then((text) => agyModes(flagValues(text, '--mode'))),
    usage: run(located, ['usage', '--json']).then(agyUsage)
  })
}
