import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { request } from 'http'
import { afterAll, describe, expect, it } from 'vitest'
import { AppTools } from './server'

describe("the app's tools", () => {
  const tools = new AppTools()
  afterAll(() => tools.closeServer())

  /** A client of the protocol, as each CLI is one, at an address. */
  async function client(url: string): Promise<Client> {
    const one = new Client({ name: 'a-cli', version: '1' })
    await one.connect(new StreamableHTTPClientTransport(new URL(url)))
    return one
  }

  it('gives each agent the rules of its own fence, for a path too', async () => {
    const ann = await tools.openEndpoint({
      rules: (path) => `rules of Ann${path ? ` for ${path}` : ''}`
    })
    const bob = await tools.openEndpoint({ rules: () => 'rules of Bob' })
    expect(ann.name).toBe('aivengers')
    expect(ann.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f]{48}$/)
    expect(bob.url).not.toBe(ann.url)

    const cli = await client(ann.url)
    const listed = await cli.listTools()
    expect(listed.tools.map((tool) => tool.name)).toEqual(['rules'])
    expect(listed.tools[0].description).toContain('Call it when something is refused')
    expect(listed.tools[0].annotations?.readOnlyHint).toBe(true)
    expect(await cli.callTool({ name: 'rules', arguments: {} })).toMatchObject({
      content: [{ type: 'text', text: 'rules of Ann' }]
    })
    expect(await cli.callTool({ name: 'rules', arguments: { path: '.env' } })).toMatchObject({
      content: [{ type: 'text', text: 'rules of Ann for .env' }]
    })
    await cli.close()

    const other = await client(bob.url)
    expect(await other.callTool({ name: 'rules', arguments: {} })).toMatchObject({
      content: [{ type: 'text', text: 'rules of Bob' }]
    })
    await other.close()
  })

  it('gives one agent the tools only it has, and the others none of them', async () => {
    const seen: Record<string, unknown>[] = []
    const secretary = await tools.openEndpoint({
      rules: () => 'rules',
      more: [
        {
          name: 'hand_in',
          title: 'Hand in',
          description: 'Hands the list in.',
          inputSchema: { type: 'object', properties: { list: { type: 'array' } } },
          call: (input) => {
            seen.push(input)
            return Array.isArray(input.list)
              ? { text: 'Taken.' }
              : { text: 'No list.', failed: true }
          }
        }
      ]
    })
    const agent = await tools.openEndpoint({ rules: () => 'rules' })
    expect(secretary.tools).toEqual(['rules', 'hand_in'])
    expect(agent.tools).toEqual(['rules'])

    const cli = await client(secretary.url)
    expect((await cli.listTools()).tools.map((tool) => tool.name)).toEqual(['rules', 'hand_in'])
    expect(await cli.callTool({ name: 'hand_in', arguments: { list: ['a'] } })).toMatchObject({
      content: [{ type: 'text', text: 'Taken.' }]
    })
    expect(await cli.callTool({ name: 'hand_in', arguments: {} })).toMatchObject({
      content: [{ type: 'text', text: 'No list.' }],
      isError: true
    })
    expect(seen).toEqual([{ list: ['a'] }, {}])
    await cli.close()

    const other = await client(agent.url)
    expect((await other.listTools()).tools.map((tool) => tool.name)).toEqual(['rules'])
    expect(await other.callTool({ name: 'hand_in', arguments: { list: [] } })).toMatchObject({
      isError: true
    })
    await other.close()
  })

  it('answers no address it did not give, nor one taken back', async () => {
    const one = await tools.openEndpoint({ rules: () => 'rules' })
    one.closeEndpoint()
    await expect(client(one.url)).rejects.toThrow()
    await expect(client(one.url.replace(/[0-9a-f]{48}$/, '0'.repeat(48)))).rejects.toThrow()
  })

  it('refuses a request sent through another name of the machine', async () => {
    const one = await tools.openEndpoint({ rules: () => 'rules' })
    // A web page that renames its own site to this machine sends its own name.
    const status = await new Promise<number | undefined>((done, fail) => {
      const sent = request(
        one.url,
        {
          method: 'POST',
          headers: {
            host: 'evil.example',
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream'
          }
        },
        (answer) => {
          answer.resume()
          done(answer.statusCode)
        }
      )
      sent.on('error', fail)
      sent.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))
    })
    expect(status).toBe(403)
  })
})
