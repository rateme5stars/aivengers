import type { Rpc } from '../../agents/json-lines'

/**
 * A CLI the tests play: each request gets what `answer` gives, and the test
 * tells or asks what the CLI would.
 */
export function fakeRpc(answer: (method: string, params: unknown) => unknown): Rpc & {
  calls: [string, unknown][]
  notes: [string, unknown?][]
  /** Tells the app what the CLI would tell unasked. */
  tell: (method: string, params?: unknown) => void
  /** Asks the app what the CLI would ask, and gives its answer. */
  ask: (method: string, params: unknown) => Promise<unknown>
  end: (error: Error) => void
  closed: () => boolean
} {
  const calls: [string, unknown][] = []
  const notes: [string, unknown?][] = []
  let notified: (method: string, params: unknown) => void = () => {}
  let answering: (method: string, params: unknown) => unknown = () => undefined
  const endings: ((error: Error) => void)[] = []
  let closed = false
  return {
    calls,
    notes,
    async sendRequest(method, params) {
      calls.push([method, params])
      return answer(method, params)
    },
    sendNotification: (method, params) =>
      notes.push(params === undefined ? [method] : [method, params]),
    onNotification: (listener) => (notified = listener),
    onRequest: (answer) => (answering = answer),
    onConnectionEnd: (listener) => endings.push(listener),
    closeConnection: () => (closed = true),
    tell: (method, params = {}) => notified(method, params),
    ask: async (method, params) => answering(method, params),
    end: (error) => endings.forEach((listener) => listener(error)),
    closed: () => closed
  }
}
