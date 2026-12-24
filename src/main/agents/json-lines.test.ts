import { chmod, mkdtemp, realpath, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { JsonLines } from './json-lines'
import { readHelp, runCli } from './run'
import type { Located } from './agents'

let folder: string

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'aivengers-cli-')))
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

/** A CLI made of a Node.js script, run by the Node.js that runs the tests. */
async function cli(script: string): Promise<{ located: Located; file: string }> {
  const file = join(folder, 'cli.js')
  await writeFile(file, script)
  return { located: { file: process.execPath, env: process.env }, file }
}

// A server that answers "echo" with its params and "fail" with an error, and says other things too.
const SERVER = `
const readline = require('readline')
const send = (message) => process.stdout.write(JSON.stringify(message) + '\\n')
console.log('starting up')
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (message.method === 'ask') send({ id: 'q1', method: 'session/request_permission', params: { what: 'rm' } })
  if (message.id === 'q1') send({ method: 'answered', params: message })
  if (message.method === 'echo') {
    send({ method: 'progress', params: {} })
    send({ id: 99, method: 'fs/read', params: {} })
    send({ id: message.id, result: { got: message.params, versioned: message.jsonrpc === '2.0' } })
  }
  if (message.method === 'fail') send({ id: message.id, error: { code: 1, message: 'Not signed in' } })
  if (message.method === 'pay') send({ id: message.id, error: { code: -32603, message: 'Internal error', data: { message: 'API error (status 402 Payment Required)', http_status: 402 } } })
  if (message.method === 'mode') send({ id: message.id, error: { code: -32602, message: 'Invalid params', data: 'unknown mode id: x' } })
  if (message.method === 'stop') { process.stderr.write('Error: it broke\\n'); process.exit(1) }
  if (message.error) send({ id: 0, result: { refused: message.error.message } })
})
`

describe('JsonLines', () => {
  it('gives the answer to a request, past what else the CLI prints', async () => {
    const { located, file } = await cli(SERVER)
    const server = JsonLines.start({ ...located }, [file], false)

    expect(await server.sendRequest('echo', { a: 1 })).toEqual({ got: { a: 1 }, versioned: false })
    server.closeConnection()
  })

  it('says "jsonrpc": "2.0" when the protocol wants it', async () => {
    const { located, file } = await cli(SERVER)
    const agent = JsonLines.start(located, [file], true)

    expect(await agent.sendRequest('echo', {})).toMatchObject({ versioned: true })
    agent.closeConnection()
  })

  it("rejects with the CLI's own message when it answers with an error", async () => {
    const { located, file } = await cli(SERVER)
    const server = JsonLines.start(located, [file], false)

    await expect(server.sendRequest('fail', {})).rejects.toThrow('Not signed in')
    server.closeConnection()
  })

  it('rejects with the reason the CLI gives under a general error', async () => {
    const { located, file } = await cli(SERVER)
    const agent = JsonLines.start(located, [file], true)

    await expect(agent.sendRequest('pay', {})).rejects.toThrow(
      /^Internal error: API error \(status 402 Payment Required\)$/
    )
    await expect(agent.sendRequest('mode', {})).rejects.toThrow(
      /^Invalid params: unknown mode id: x$/
    )
    agent.closeConnection()
  })

  it('rejects with what the CLI wrote when it stops before answering, and tells who listens', async () => {
    const { located, file } = await cli(SERVER)
    const server = JsonLines.start(located, [file], false)
    const ended = new Promise<Error>((done) => server.onConnectionEnd(done))

    await expect(server.sendRequest('stop', {})).rejects.toThrow('Error: it broke')
    expect((await ended).message).toBe('Error: it broke')
  })

  it('hears what the CLI tells unasked, and answers what it asks', async () => {
    const { located, file } = await cli(SERVER)
    const agent = JsonLines.start(located, [file], true)
    const heard: [string, unknown][] = []
    const answered = new Promise((done) =>
      agent.onNotification((method, params) => {
        heard.push([method, params])
        if (method === 'answered') done(params)
      })
    )
    agent.onRequest((method, params) => ({ method, params, allow: false }))

    agent.sendNotification('ask')

    expect(await answered).toEqual({
      jsonrpc: '2.0',
      id: 'q1',
      result: { method: 'session/request_permission', params: { what: 'rm' }, allow: false }
    })
    agent.closeConnection()
  })

  it('starts the CLI in the folder it is given', async () => {
    const { located, file } = await cli(`
      process.stdout.write(JSON.stringify({ id: 1, result: process.cwd() }) + '\\n')
      setInterval(() => {}, 1000)
    `)
    const server = JsonLines.start(located, [file], false, folder)

    expect(await server.sendRequest('where', {})).toBe(folder)
    server.closeConnection()
  })
})

describe('run and readHelp', () => {
  /** A CLI made of a shell script. */
  async function shellCli(body: string): Promise<Located> {
    const file = join(folder, 'tool')
    await writeFile(file, `#!/bin/sh\n${body}\n`)
    await chmod(file, 0o755)
    return { file, env: process.env }
  }

  it("rejects with the CLI's words of the error when it fails", async () => {
    const located = await shellCli(
      'echo >&2; echo "Error: not signed in" >&2; echo "Run tool --help" >&2; exit 2'
    )

    await expect(runCli(located, ['usage'])).rejects.toThrow(/^Error: not signed in$/)
  })

  it('gives the error, not what the CLI said it was doing first', async () => {
    const said = await shellCli(
      'echo "Fetching available models..." >&2; echo "connection reset" >&2; exit 1'
    )
    await expect(runCli(said, ['models'])).rejects.toThrow(/^connection reset$/)
  })

  it('says the CLI took too long when its time is up', async () => {
    const slow = await shellCli('echo "Fetching available models..." >&2; sleep 5')

    await expect(runCli(slow, ['models'], 300)).rejects.toThrow(
      /^“tool models” did not finish within 0.3 s\.$/
    )
  })

  it('gives what the CLI printed when it succeeds', async () => {
    const located = await shellCli('echo "$1 $2"')

    expect(await runCli(located, ['usage', '--json'])).toBe('usage --json\n')
  })

  it('reads a help printed on standard error, as Go CLIs print it', async () => {
    const located = await shellCli('echo "Usage of agy:" >&2; echo "  --mode   Mode (a, b)" >&2')

    expect(await readHelp(located)).toContain('--mode   Mode (a, b)')
  })

  it('reads a help that ends with an error code', async () => {
    const located = await shellCli('echo "  --mode   Mode (a, b)"; exit 2')

    expect(await readHelp(located)).toContain('--mode')
  })
})
