import {
  query,
  type ModelInfo,
  type Query,
  type SDKUserMessage
} from '@anthropic-ai/claude-agent-sdk'
import { tmpdir } from 'os'
import type { ModelOption, Usage, UsageWindow } from '../../../shared/api'
import type { Located } from '../agents'
import { flagValues } from '../help-values'
import { readHelp } from '../run'
import {
  collectCatalogParts,
  isoTime,
  asList,
  modesFromFlag,
  asNumber,
  asObject,
  clampPercent,
  asText,
  type Catalog
} from './collect'

// Claude Code answers through its Agent SDK, in a session that is never sent
// a message: nothing of the plan is used, and no conversation is kept. The
// SDK runs the user's own claude, so what it lists is what that one offers.

/**
 * The models Claude Code lists. It lists its default model twice: as
 * "default", and by its name. The one with the name stays, as the default.
 */
export function claudeModels(models: ModelInfo[]): ModelOption[] {
  const alias = models.find((model) => model.value === 'default')
  const named =
    alias?.resolvedModel === undefined
      ? undefined
      : models.find((model) => model !== alias && model.resolvedModel === alias.resolvedModel)
  return models
    .filter((model) => named === undefined || model !== alias)
    .map((model) => ({
      id: model.value,
      label: model.displayName,
      ...(asText(model.description) ? { description: model.description } : {}),
      efforts: [...(model.supportedEffortLevels ?? [])],
      ...(model === (named ?? alias) ? { isDefault: true } : {})
    }))
}

/** Reads the usage Claude Code reports: each limit of the plan, by how much is used. */
export function claudeUsage(answer: unknown): Usage {
  const usage = asObject(answer)
  if (usage.rate_limits_available === false) {
    throw new Error('Claude Code reports no plan limits for this account.')
  }
  const windows: UsageWindow[] = []
  for (const item of asList(asObject(usage.rate_limits).limits)) {
    const limit = asObject(item)
    const used = asNumber(limit.percent_precise) ?? asNumber(limit.percent)
    const group = asText(limit.group) ?? asText(limit.kind)
    if (used === undefined || group === undefined) continue
    const model = asText(asObject(asObject(limit.scope).model).display_name)
    const resetsAt = isoTime(limit.resets_at)
    windows.push({
      label: model ? `${group} · ${model}` : group,
      usedPercent: clampPercent(used),
      ...(resetsAt ? { resetsAt } : {})
    })
  }
  const plan = asText(usage.subscription_type)
  return { ...(plan ? { plan } : {}), windows }
}

/** A session of Claude Code that is never sent a message, closed once `read` is done. */
async function withClaude<T>(located: Located, read: (session: Query) => Promise<T>): Promise<T> {
  let end = (): void => {}
  const ended = new Promise<IteratorResult<SDKUserMessage>>(
    (resolve) => (end = () => resolve({ done: true, value: undefined }))
  )
  // The messages to send: none, until the end.
  const silence: AsyncIterable<SDKUserMessage> = {
    [Symbol.asyncIterator]: () => ({ next: () => ended })
  }
  const session = query({
    prompt: silence,
    options: { cwd: tmpdir(), env: located.env, pathToClaudeCodeExecutable: located.file }
  })
  try {
    return await read(session)
  } finally {
    end()
    session.close()
  }
}

export async function readClaude(located: Located): Promise<Catalog> {
  return withClaude(located, async (session) => {
    const init = session.initializationResult()
    return collectCatalogParts({
      models: init.then((answer) => claudeModels(answer.models)),
      modes: readHelp(located).then((help) =>
        modesFromFlag(flagValues(help, '--permission-mode'), '--permission-mode')
      ),
      usage: (async () => {
        const usage = session.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET
        if (typeof usage !== 'function') throw new Error('This Claude Code does not report usage.')
        return claudeUsage(await usage.call(session, { skipBehaviors: true }))
      })()
    })
  })
}
