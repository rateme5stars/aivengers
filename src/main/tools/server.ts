import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool
} from '@modelcontextprotocol/sdk/types.js'
import { randomBytes } from 'crypto'
import { createServer, type IncomingMessage, type Server as Http, type ServerResponse } from 'http'
import type { AddressInfo } from 'net'
import { RULES_TOOL } from '../fence/explain'

/** What a tool answers the agent that called it. */
export interface ToolAnswer {
  text: string
  /** The call was refused: the text says why. */
  failed?: boolean
}

/** A tool the app gives one agent, beside the rules: what it is, and what a call of it does. */
export interface AgentTool {
  name: string
  title: string
  /** What the agent reads to know when and how to call it. */
  description: string
  /** What a call takes, as a JSON Schema of an object. */
  inputSchema: { type: 'object'; properties?: Record<string, unknown>; required?: string[] }
  /** A call may take time, such as one that waits for another agent: the agent waits for its answer. */
  call: (input: Record<string, unknown>) => ToolAnswer | Promise<ToolAnswer>
}

/** What the app's tools tell one agent. */
export interface AgentTools {
  /** The rules of its fence; for one path, what it can do with that path. */
  rules: (path?: string) => string
  /** The tools only this agent has, beside the rules. */
  more?: AgentTool[]
}

/** Where an agent reaches the app's tools, by the name of the server; `close` takes them back. */
export interface ToolsEndpoint {
  name: string
  url: string
  /** The names of the tools it has there. */
  tools: string[]
  closeEndpoint: () => void
}

const RULES: Tool = {
  name: RULES_TOOL.name,
  title: 'The rules of AIvengers',
  description:
    'The rules of AIvengers, the app you work in: what you can read and write, and why a read, a write or a command is refused ("Operation not permitted", "Permission denied", "Read-only file system"). Call it when something is refused. Give a path to learn what you can do with it.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'A file or a folder: absolute, or from the project.' }
    }
  },
  annotations: { readOnlyHint: true, openWorldHint: false }
}

/**
 * The tools of the app, for the agents: one server on this machine only, over
 * HTTP, as every CLI can reach. Each agent has an address of its own, with a
 * secret in it: another program cannot guess it.
 */
export class AppTools {
  private readonly agents = new Map<string, AgentTools>()
  private http?: Http
  private listening?: Promise<number>

  /** The address of the tools for one agent, while it lasts. */
  async openEndpoint(tools: AgentTools): Promise<ToolsEndpoint> {
    const port = await this.startServer()
    const secret = randomBytes(24).toString('hex')
    this.agents.set(secret, tools)
    return {
      name: RULES_TOOL.server,
      url: `http://127.0.0.1:${port}/mcp/${secret}`,
      tools: [RULES.name, ...(tools.more ?? []).map((tool) => tool.name)],
      closeEndpoint: () => this.agents.delete(secret)
    }
  }

  /** Stops the server: no address answers any more. */
  closeServer(): void {
    this.http?.close()
    this.http = undefined
    this.listening = undefined
    this.agents.clear()
  }

  private startServer(): Promise<number> {
    this.listening ??= new Promise((done, fail) => {
      const http = createServer((request, response) => void this.answerRequest(request, response))
      http.once('error', fail)
      http.listen(0, '127.0.0.1', () => done((http.address() as AddressInfo).port))
      // The app does not stay open for it.
      http.unref()
      this.http = http
    })
    return this.listening
  }

  /** One request: a server of its own answers it, and nothing is kept between requests. */
  private async answerRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const secret = /^\/mcp\/([0-9a-f]+)$/.exec(request.url ?? '')?.[1]
    const tools = secret === undefined ? undefined : this.agents.get(secret)
    if (tools === undefined) {
      response.writeHead(404).end()
      return
    }
    const server = new Server(
      { name: RULES_TOOL.server, version: '1' },
      { capabilities: { tools: {} } }
    )
    const more = tools.more ?? []
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        RULES,
        ...more.map(({ name, title, description, inputSchema }) => ({
          name,
          title,
          description,
          inputSchema
        }))
      ]
    }))
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      const own = more.find((tool) => tool.name === params.name)
      if (own !== undefined) {
        const answer = await own.call(params.arguments ?? {})
        return {
          content: [{ type: 'text', text: answer.text }],
          ...(answer.failed ? { isError: true } : {})
        }
      }
      if (params.name !== RULES.name) {
        return {
          content: [{ type: 'text', text: `No tool is called ${params.name}.` }],
          isError: true
        }
      }
      const path = params.arguments?.path
      const text = tools.rules(typeof path === 'string' && path.trim() !== '' ? path : undefined)
      return { content: [{ type: 'text', text }] }
    })
    const port = (this.http?.address() as AddressInfo | null)?.port
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      // A web page cannot reach it through a name of its own.
      enableDnsRebindingProtection: true,
      allowedHosts: [`127.0.0.1:${port}`, `localhost:${port}`]
    })
    response.on('close', () => {
      void transport.close()
      void server.close()
    })
    try {
      await server.connect(transport)
      await transport.handleRequest(request, response)
    } catch {
      if (!response.headersSent) response.writeHead(500).end()
    }
  }
}

/** The tools of the app, while it runs. */
export const appTools = new AppTools()
