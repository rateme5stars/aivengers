import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { tmpdir } from 'os'
import type { Located } from './agents'
import { commandOf, firstLine } from './run'

interface Waiting {
  resolve: (result: unknown) => void
  reject: (error: Error) => void
}

/**
 * Talks JSON-RPC with a CLI over its standard input and output, one message
 * a line: Codex's app server and the Agent Client Protocol both work so.
 */
export class JsonLines {
  private buffer = ''
  private errors = ''
  private next = 0
  private ended: Error | undefined
  private readonly waiting = new Map<number, Waiting>()

  private constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    /** Whether each message says `"jsonrpc": "2.0"`: the Agent Client Protocol wants it, Codex does not. */
    private readonly versioned: boolean
  ) {
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => this.read(chunk))
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => (this.errors = (this.errors + chunk).slice(-4_000)))
    child.on('error', (error) => this.end(error))
    child.on('close', () =>
      this.end(new Error(firstLine(this.errors) ?? 'The CLI stopped before it answered.'))
    )
  }

  static start(located: Located, args: string[], versioned: boolean): JsonLines {
    const { file, shell } = commandOf(located.file)
    const child = spawn(file, args, { env: located.env, cwd: tmpdir(), shell })
    return new JsonLines(child, versioned)
  }

  /** Asks the CLI and waits for its answer. An answer with an error rejects with the CLI's message. */
  request(method: string, params: unknown, timeout = 30_000): Promise<unknown> {
    if (this.ended) return Promise.reject(this.ended)
    const id = ++this.next
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new Error(`The CLI did not answer ${method} in time.`))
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
      this.write({ id, method, params })
    })
  }

  /** Tells the CLI something that needs no answer. */
  notify(method: string, params?: unknown): void {
    this.write(params === undefined ? { method } : { method, params })
  }

  close(): void {
    this.child.stdin.end()
    this.child.kill()
  }

  private write(message: Record<string, unknown>): void {
    const full = this.versioned ? { jsonrpc: '2.0', ...message } : message
    this.child.stdin.write(JSON.stringify(full) + '\n')
  }

  private read(chunk: string): void {
    this.buffer += chunk
    let end: number
    while ((end = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, end).trim()
      this.buffer = this.buffer.slice(end + 1)
      if (line !== '') this.receive(line)
    }
  }

  private receive(line: string): void {
    let message: { id?: unknown; method?: unknown; result?: unknown; error?: { message?: unknown } }
    try {
      message = JSON.parse(line)
    } catch {
      return // not a message: something the CLI printed
    }
    if (typeof message.id !== 'number' && typeof message.id !== 'string') return // a notification
    if (typeof message.method === 'string') {
      // The CLI asks the app something: the app only reads, so it says no.
      this.write({ id: message.id, error: { code: -32601, message: 'Not supported' } })
      return
    }
    const waiting = this.waiting.get(Number(message.id))
    if (waiting === undefined) return
    this.waiting.delete(Number(message.id))
    if (message.error !== undefined) {
      const text = typeof message.error.message === 'string' ? message.error.message : undefined
      waiting.reject(new Error(text ?? 'The CLI answered with an error.'))
    } else waiting.resolve(message.result)
  }

  private end(error: Error): void {
    this.ended ??= error
    for (const waiting of this.waiting.values()) waiting.reject(this.ended)
    this.waiting.clear()
  }
}
