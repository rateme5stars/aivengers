import { chmod, mkdtemp, realpath, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { JsonLines } from './json-lines'
import { readHelp, run } from './run'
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
  if (message.method === 'echo') {
    send({ method: 'progress', params: {} })
    send({ id: 99, method: 'fs/read', params: {} })
    send({ id: message.id, result: { got: message.params, versioned: message.jsonrpc === '2.0' } })
  }
  if (message.method === 'fail') send({ id: message.id, error: { code: 1, message: 'Not signed in' } })
  if (message.method === 'stop') { process.stderr.write('Error: it broke\\n'); process.exit(1) }
  if (message.error) send({ id: 0, result: { refused: message.error.message } })
})
`

describe('JsonLines', () => {
  it('gives the answer to a request, past what else the CLI prints', async () => {
    const { located, file } = await cli(SERVER)
    const server = JsonLines.start({ ...located }, [file], false)

    expect(await server.request('echo', { a: 1 })).toEqual({ got: { a: 1 }, versioned: false })
    server.close()
  })

  it('says "jsonrpc": "2.0" when the protocol wants it', async () => {
    const { located, file } = await cli(SERVER)
    const agent = JsonLines.start(located, [file], true)

    expect(await agent.request('echo', {})).toMatchObject({ versioned: true })
    agent.close()
  })

  it("rejects with the CLI's own message when it answers with an error", async () => {
    const { located, file } = await cli(SERVER)
    const server = JsonLines.start(located, [file], false)

    await expect(server.request('fail', {})).rejects.toThrow('Not signed in')
    server.close()
  })

  it('rejects with what the CLI wrote when it stops before answering', async () => {
    const { located, file } = await cli(SERVER)
    const server = JsonLines.start(located, [file], false)

    await expect(server.request('stop', {})).rejects.toThrow('Error: it broke')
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

  it("rejects with the CLI's first words when it fails", async () => {
    const located = await shellCli(
      'echo >&2; echo "Error: not signed in" >&2; echo more >&2; exit 2'
    )

    await expect(run(located, ['usage'])).rejects.toThrow('Error: not signed in')
  })

  it('gives what the CLI printed when it succeeds', async () => {
    const located = await shellCli('echo "$1 $2"')

    expect(await run(located, ['usage', '--json'])).toBe('usage --json\n')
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
