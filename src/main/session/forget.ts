import { deleteSession } from '@anthropic-ai/claude-agent-sdk'
import { locateAgents, type Located } from '../agents/agents'
import { JsonLines, type Rpc } from '../agents/json-lines'
import { runCli } from '../agents/run'

// Deletes a conversation from the history an agent's CLI keeps, by the id
// the CLI gave it. Each CLI has its own way; this cannot be undone.

/**
 * An id goes to a CLI as an argument: one that could be read as a flag, or
 * as something else than one conversation, is never passed on. `agy
 * conversations clean` without an id would delete every conversation.
 */
export function isConversationId(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{5,127}$/.test(id)
}

/** A conversation that is already gone is what was asked for. */
const GONE = /not found|no rollout found|no such|does not exist/i

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Deletes a conversation of Claude Code, with the function of its SDK. */
export async function forgetClaude(
  id: string,
  dir: string,
  remove: (id: string, options: { dir: string }) => Promise<void> = deleteSession
): Promise<void> {
  try {
    await remove(id, { dir })
  } catch (error) {
    if (!GONE.test(errorMessage(error))) throw error
  }
}

/** Deletes a conversation of Antigravity, with `agy conversations clean --yes <id>`. */
export async function forgetAgy(
  located: Located,
  id: string,
  runCommand: (located: Located, args: string[]) => Promise<string> = runCli
): Promise<void> {
  let output: string
  try {
    output = await runCommand(located, ['conversations', 'clean', '--yes', id])
  } catch (error) {
    if (GONE.test(errorMessage(error))) return
    throw error
  }
  if (GONE.test(output)) return
  if (!/Deleted 1 conversation/i.test(output)) {
    throw new Error(output.trim().split('\n').at(-1) || 'agy deleted nothing.')
  }
}

/** Deletes a session of Grok, with `grok sessions delete <id>`. */
export async function forgetGrok(
  located: Located,
  id: string,
  runCommand: (located: Located, args: string[]) => Promise<string> = runCli
): Promise<void> {
  let output: string
  try {
    output = await runCommand(located, ['sessions', 'delete', id])
  } catch (error) {
    if (GONE.test(errorMessage(error))) return
    throw error
  }
  if (GONE.test(output)) return
  if (!/Deleted session/i.test(output)) {
    throw new Error(output.trim().split('\n').at(-1) || 'grok deleted nothing.')
  }
}

/** Deletes a thread of Codex, with `thread/delete` of its app server. */
export async function forgetCodex(
  located: Located,
  id: string,
  connect: (where: Located) => Rpc = (where) => JsonLines.start(where, ['app-server'], false)
): Promise<void> {
  const server = connect(located)
  try {
    await server.sendRequest('initialize', { clientInfo: { name: 'aivengers', version: '1' } })
    server.sendNotification('initialized')
    await server.sendRequest('thread/delete', { threadId: id })
  } catch (error) {
    if (!GONE.test(errorMessage(error))) throw error
  } finally {
    server.closeConnection()
  }
}

/**
 * Deletes the conversation of one agent in its CLI. The project folder is
 * where Claude Code keeps it.
 */
export async function forgetConversation(
  brand: string,
  id: string,
  project: string,
  locate: () => Promise<Map<string, Located | undefined>> = () => locateAgents()
): Promise<void> {
  if (!isConversationId(id)) throw new Error(`“${id}” is not the id of a conversation.`)
  if (brand === 'claude') return forgetClaude(id, project)
  const located = (await locate()).get(brand)
  if (located === undefined) throw new Error(`the “${brand}” command is not installed.`)
  if (brand === 'agy') return forgetAgy(located, id)
  if (brand === 'codex') return forgetCodex(located, id)
  if (brand === 'grok') return forgetGrok(located, id)
  throw new Error(`the app cannot delete conversations of “${brand}”.`)
}
