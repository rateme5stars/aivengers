import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { tmpdir } from 'os'
import { insideFence } from '../fence/machine'
import type { Fence } from '../fence/rules'
import type { Located } from './agents'
import { commandOf, failureLine } from './run'

interface Waiting {
  resolve: (result: unknown) => void
  reject: (error: Error) => void
}

/** JSON-RPC with a CLI, as an agent's road uses it; the tests give their own. */
export interface Rpc {
  /** Asks the CLI and waits for its answer; a timeout of 0 waits as long as it takes. */
  sendRequest(method: string, params: unknown, timeout?: number): Promise<unknown>
  /** Tells the CLI something that needs no answer. */
  sendNotification(method: string, params?: unknown): void
  /** Hears what the CLI tells unasked. */
  onNotification(listener: (method: string, params: unknown) => void): void
  /** Answers what the CLI asks; what `answer` throws goes back as an error. */
  onRequest(answer: (method: string, params: unknown) => unknown): void
  /** Hears the end of the CLI, with why it ended. */
  onConnectionEnd(listener: (error: Error) => void): void
  closeConnection(): void
}

/**
 * The words of an error the CLI answers. A general one, "Internal error",
 * may carry the reason in its data, as Grok does when the plan is used up.
 */
function errorText(error: { message?: unknown; data?: unknown }): string {
  const message = typeof error.message === 'string' ? error.message : undefined
  const data = error.data
  const reason =
    typeof data === 'string'
      ? data
      : typeof data === 'object' && data !== null && 'message' in data
        ? typeof data.message === 'string'
          ? data.message
          : undefined
        : undefined
  if (reason === undefined || reason === message)
    return message ?? 'The CLI answered with an error.'
  return message === undefined ? reason : `${message}: ${reason}`
}

/** What the CLI asks when nobody answers it: the app says no. */
const unsupported = (): never => {
  throw new Error('Not supported')
}

/**
 * Talks JSON-RPC with a CLI over its standard input and output, one message
 * a line: Codex's app server and the Agent Client Protocol both work so.
 */
export class JsonLines implements Rpc {
  private buffer = ''
  private errors = ''
  private next = 0
  private ended: Error | undefined
  private readonly waiting = new Map<number, Waiting>()
  private notified: (method: string, params: unknown) => void = () => {}
  private answer: (method: string, params: unknown) => unknown = unsupported
  private readonly endings: ((error: Error) => void)[] = []

  private constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    /** Whether each message says `"jsonrpc": "2.0"`: the Agent Client Protocol wants it, Codex does not. */
    private readonly versioned: boolean
  ) {
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => this.readOutput(chunk))
    // A CLI that stops while the app writes to it ends as any stop does, below.
    child.stdin.on('error', () => {})
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => (this.errors = (this.errors + chunk).slice(-4_000)))
    child.on('error', (error) => this.endConnection(error))
    child.on('close', () =>
      this.endConnection(
        new Error(failureLine(this.errors) ?? 'The CLI stopped before it answered.')
      )
    )
  }

  /**
   * Starts the CLI in `cwd`: an agent works in the folder of its project. Only
   * reading what a CLI offers needs no folder, and runs in the temporary one.
   * An agent's CLI starts inside its fence.
   */
  static start(
    located: Located,
    args: string[],
    versioned: boolean,
    cwd: string = tmpdir(),
    fence?: Fence
  ): JsonLines {
    const program = insideFence(fence, located.file, args)
    const { file, shell } = commandOf(program.file)
    const child = spawn(file, program.args, { env: located.env, cwd, shell })
    return new JsonLines(child, versioned)
  }

  /** Asks the CLI and waits for its answer. An answer with an error rejects with the CLI's message. */
  sendRequest(method: string, params: unknown, timeout = 30_000): Promise<unknown> {
    if (this.ended) return Promise.reject(this.ended)
    const id = ++this.next
    return new Promise((resolve, reject) => {
      const timer =
        timeout === 0
          ? undefined
          : setTimeout(() => {
              this.waiting.delete(id)
              reject(new Error(`The CLI did not answer “${method}” within ${timeout / 1000} s.`))
            }, timeout)
      this.waiting.set(id, {
        resolve: (result) => {
          clearTimeout(timer)
          resolve(result)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        }
      })
      this.writeMessage({ id, method, params })
    })
  }

  /** Tells the CLI something that needs no answer. */
  sendNotification(method: string, params?: unknown): void {
    this.writeMessage(params === undefined ? { method } : { method, params })
  }

  onNotification(listener: (method: string, params: unknown) => void): void {
    this.notified = listener
  }

  onRequest(answer: (method: string, params: unknown) => unknown): void {
    this.answer = answer
  }

  onConnectionEnd(listener: (error: Error) => void): void {
    if (this.ended) listener(this.ended)
    else this.endings.push(listener)
  }

  closeConnection(): void {
    this.child.stdin.end()
    this.child.kill()
  }

  private writeMessage(message: Record<string, unknown>): void {
    // A CLI that has stopped reads nothing more.
    if (!this.child.stdin.writable) return
    const full = this.versioned ? { jsonrpc: '2.0', ...message } : message
    this.child.stdin.write(JSON.stringify(full) + '\n')
  }

  private readOutput(chunk: string): void {
    this.buffer += chunk
    let end: number
    while ((end = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, end).trim()
      this.buffer = this.buffer.slice(end + 1)
      if (line !== '') this.receiveLine(line)
    }
  }

  private receiveLine(line: string): void {
    let message: {
      id?: unknown
      method?: unknown
      params?: unknown
      result?: unknown
      error?: { message?: unknown; data?: unknown }
    }
    try {
      message = JSON.parse(line)
    } catch {
      return // not a message: something the CLI printed
    }
    const { id, method } = message
    if (typeof id !== 'number' && typeof id !== 'string') {
      if (typeof method === 'string') this.notified(method, message.params)
      return
    }
    if (typeof method === 'string') {
      // The CLI asks the app something.
      Promise.resolve()
        .then(() => this.answer(method, message.params))
        .then(
          (result) => this.writeMessage({ id, result: result ?? null }),
          (error: unknown) =>
            this.writeMessage({
              id,
              error: {
                code: -32601,
                message: error instanceof Error ? error.message : String(error)
              }
            })
        )
      return
    }
    const waiting = this.waiting.get(Number(message.id))
    if (waiting === undefined) return
    this.waiting.delete(Number(message.id))
    if (message.error !== undefined) {
      waiting.reject(new Error(errorText(message.error)))
    } else waiting.resolve(message.result)
  }

  private endConnection(error: Error): void {
    if (this.ended !== undefined) return
    this.ended = error
    for (const waiting of this.waiting.values()) waiting.reject(error)
    this.waiting.clear()
    for (const listener of this.endings.splice(0)) listener(error)
  }
}
