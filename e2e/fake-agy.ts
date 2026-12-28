import { randomUUID } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

// A stand-in for Antigravity's CLI, `agy`, in the tests of the whole app. It
// answers what the app asks of agy, from a script, and calls no model. The
// tests copy it beside a launcher named agy, where agy is installed; node
// runs it as it is, and it takes nothing but what node has built in.
//
// Its script, in a conversation (`agy acp`):
// - the first message gets "Hello, I read your brief."; it reads each file the
//   message lists as given to it alone, and the file of the session two
//   folders above them, and notes which it could read;
// - a line "read <path>" reads that file, and notes whether it could;
// - the first after the conversation is resumed gets "I go on with our conversation.";
// - one that says "permission" asks permission to run `touch a.txt`, and runs it if allowed;
// - one that says "slow" gets no answer until the turn is stopped;
// - a line "look at the whiteboard" reads the whiteboard with the app's tool, and notes how many
//   notes it holds;
// - "what do the others do" asks Antigravity 1 with the app's tool, and one that starts
//   "[Question of" gets "Only a.txt."; "leave a note" writes a note; each notes what the
//   tool answered;
// - "crash now" gets no answer: the CLI is gone in the middle of the turn, as when it is
//   killed; "crash while you ask" asks permission and is gone before the answer;
// - "use up the plan" is answered with an error, "The plan is used up.": the CLI stays;
// - "make a file" writes made.txt in the project, and says whether it could;
// - any other gets "I read your message.".

/**
 * What the app asked, one line each, for the tests to read. It goes where agy
 * keeps its own files, `~/.gemini`: inside the app's fence, agy writes there.
 */
function note(line: string): void {
  appendFileSync(join(homedir(), '.gemini', 'fake-agy.log'), `${line}\n`)
}

/** Reads a file, and notes whether it could. */
function tryRead(path: string): void {
  let read = true
  try {
    readFileSync(path)
  } catch {
    read = false
  }
  note(`read ${basename(path)} ${read ? 'yes' : 'no'}`)
}

/** Reads the files a message lists as given, and the session's own file beside them. */
function readGiven(message: string): void {
  const listed = (heading: string): string[] =>
    (message.split(heading)[1]?.split('\n\n')[0]?.split('\n') ?? []).flatMap(
      (line) => /^- (\/.+)$/.exec(line)?.[1] ?? []
    )
  for (const path of listed('Files the user gave every agent.')) tryRead(path)
  const paths = listed('Files only you were given:')
  if (paths.length === 0) return
  for (const path of paths) tryRead(path)
  tryRead(join(dirname(dirname(dirname(paths[0]))), 'session.json'))
}

/** Calls a tool of the app, over HTTP, as a CLI would; gives what the tool answered. */
async function callAppTool(
  url: string,
  name: string,
  input: Record<string, unknown>
): Promise<{ text: string; failed: boolean }> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: input }
    })
  })
  const body = (await response.json()) as {
    result?: { content?: { text?: string }[]; isError?: boolean }
  }
  return {
    text: body.result?.content?.[0]?.text ?? JSON.stringify(body),
    failed: body.result?.isError === true
  }
}

/** One JSON-RPC message, in either way. */
interface Message {
  id?: number | string
  method?: string
  params?: Record<string, unknown>
  result?: unknown
}

const HELP = [
  'Usage of agy:',
  '  --mode                          Set the agent execution mode for this session (accept-edits, auto, plan)',
  '  --model                         Model for the current CLI session',
  '  --effort                        Reasoning effort (low|high)',
  '  --settings                      Settings for this run, as JSON',
  ''
].join('\n')

const MODELS = [
  { modelId: 'fake-model-low', name: 'Fake Model (Low)' },
  { modelId: 'fake-model-high', name: 'Fake Model (High)' }
]

const MODES = ['accept-edits', 'auto', 'plan']

const args = process.argv.slice(2)

if (args[0] === '--help') {
  process.stdout.write(HELP)
} else if (args[0] === 'models') {
  const lines = MODELS.map((model) => `${model.modelId}\t${model.name}`)
  process.stdout.write(['Fetching available models...', ...lines, ''].join('\n'))
} else if (args[0] === 'usage') {
  const bucket = { window: 'weekly', remaining_fraction: 0.75, reset_time: '' }
  const groups = [{ name: 'Fake Models', buckets: [bucket] }]
  process.stdout.write(JSON.stringify({ command: { data: { groups } } }))
} else if (args[0] === 'conversations' && args[1] === 'clean') {
  note(`forget ${args.at(-1)}`)
  process.stdout.write('Deleted 1 conversation\n')
} else if (args.at(-1) === 'acp') {
  note(`acp ${args.slice(0, -1).join(' ')}`.trim())
  acp()
} else {
  process.stderr.write(`error: the fake agy does not know “${args.join(' ')}”\n`)
  process.exitCode = 1
}

/** The Agent Client Protocol: one JSON-RPC message a line, on the standard input and output. */
function acp(): void {
  let id = ''
  /** Where the app's tools are, when the app gave them. */
  let appTools: string | undefined
  let resumed = false
  let turns = 0
  /** What ends the turn the agent is in. */
  let turn: ((stopReason: string) => void) | undefined
  let asked = 0
  /** The CLI is gone, as when it is killed: nothing more comes from it. */
  const crash = (): void => {
    note('crash')
    process.stdout.write('', () => process.exit(1))
  }
  /** What the agent asked the app, by the id of its request. */
  const waiting = new Map<number | string, (result: unknown) => void>()

  const send = (message: Message): void => {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  }
  const update = (change: Record<string, unknown>): void => {
    send({ method: 'session/update', params: { sessionId: id, update: change } })
  }
  const say = (...pieces: string[]): void => {
    for (const text of pieces) {
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
    }
  }
  const ask = (method: string, params: Record<string, unknown>): Promise<unknown> => {
    asked += 1
    const question = `fake-${asked}`
    send({ id: question, method, params })
    return new Promise((resolve) => waiting.set(question, resolve))
  }
  const opened = (): Record<string, unknown> => ({
    models: { availableModels: MODELS, currentModelId: MODELS[0].modelId },
    modes: {
      availableModes: MODES.map((mode) => ({ id: mode, name: mode })),
      currentModeId: MODES[0]
    }
  })

  /** Notes the tool servers the app gave with a conversation, new or resumed, and keeps where the app's are. */
  function noteAppTools(servers: unknown): void {
    for (const server of (servers ?? []) as { name?: string; type?: string; url?: string }[]) {
      note(`mcp ${server.name} ${server.type}`)
      if (server.name === 'aivengers') appTools = server.url
    }
  }

  async function prompt(message: string, end: (stopReason: string) => void): Promise<void> {
    turns += 1
    const whole = message
    // What it is handed over or told of the session holds the words of others: it only reads them.
    if (/^\[Work handed over from /.test(whole)) {
      say('I take ', 'the work over.')
      return end('end_turn')
    }
    if (/^\[You leave the session\]/.test(whole)) {
      say('My handover: ', 'the tea list is half done.')
      return end('end_turn')
    }
    if (/^\[News of the session\]/.test(whole)) {
      say('I read ', 'the news.')
      return end('end_turn')
    }
    // What the app tells an agent that comes back stands before the words of the user: it does those.
    const from = whole.lastIndexOf('[From the user')
    if (/^\[You are back /.test(whole)) note(`back ${whole.split('\n')[0]}`)
    message = from > 0 ? whole.slice(from) : whole
    // The turn ends only when the app stops it: `session/cancel` ends it.
    if (/slow/i.test(message)) return
    if (/crash now/i.test(message)) return crash()
    if (/crash while you ask/i.test(message)) {
      void ask('session/request_permission', {
        sessionId: id,
        toolCall: {
          toolCallId: 'call-2',
          title: 'touch b.txt',
          kind: 'execute',
          rawInput: { command: 'touch b.txt' }
        },
        options: [
          { optionId: 'allow-once', name: 'Allow', kind: 'allow_once' },
          { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' }
        ]
      })
      setTimeout(crash, 1500)
      return
    }
    if (/permission/i.test(message)) {
      const call = {
        toolCallId: 'call-1',
        title: 'touch a.txt',
        kind: 'execute',
        rawInput: { command: 'touch a.txt' }
      }
      const answer = (await ask('session/request_permission', {
        sessionId: id,
        toolCall: call,
        options: [
          { optionId: 'allow-once', name: 'Allow', kind: 'allow_once' },
          { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' }
        ]
      })) as { outcome?: { outcome?: string; optionId?: string } } | undefined
      const outcome = answer?.outcome ?? {}
      note(`answered ${outcome.optionId ?? outcome.outcome}`)
      // Stopped while it waited: the turn is over, and nothing more is said in it.
      if (outcome.outcome === 'cancelled') return
      if (outcome.optionId === 'allow-once') {
        update({ sessionUpdate: 'tool_call', ...call, status: 'in_progress' })
        let made = true
        try {
          writeFileSync(join(process.cwd(), 'a.txt'), '')
        } catch {
          made = false
        }
        update({
          sessionUpdate: 'tool_call_update',
          toolCallId: call.toolCallId,
          status: made ? 'completed' : 'failed'
        })
        say('Allowed: ', made ? 'I made a.txt.' : 'I could not make a.txt.')
      } else {
        say('Refused: ', 'I made nothing.')
      }
    } else if (/^\[Question of /.test(whole)) {
      // Another agent asks while it works: the whole reply goes back to it.
      say('Only ', 'a.txt.')
    } else if (/^look at the whiteboard$/im.test(message)) {
      if (appTools === undefined) {
        note('board no tools')
      } else {
        const board = await callAppTool(appTools, 'read_whiteboard', {})
        note(`board ${board.text.split('\n').filter((line) => /^N\d+\. /.test(line)).length} notes`)
      }
      say('I read ', 'the whiteboard.')
    } else if (/what do the others do/i.test(message)) {
      if (appTools === undefined) {
        note('asked no tools')
      } else {
        const answer = await callAppTool(appTools, 'what_you_doing', {
          agent: 'Antigravity 1',
          question: 'Which file do you change?'
        })
        note(`asked ${answer.text.split('\n').join(' | ')}`)
      }
      say('I asked.')
    } else if (/leave a note/i.test(message)) {
      if (appTools === undefined) {
        note('note no tools')
      } else {
        const answer = await callAppTool(appTools, 'write_note', { text: 'I own a.txt' })
        note(`note ${answer.failed ? 'refused' : 'taken'}`)
      }
      say('Noted.')
    } else if (/make a file/i.test(message)) {
      let made = true
      try {
        writeFileSync(join(process.cwd(), 'made.txt'), 'by the agent')
      } catch {
        made = false
      }
      say(made ? 'I made made.txt.' : 'The fence kept me from making made.txt.')
    } else if (/^read \//m.test(message)) {
      tryRead(/^read (\/.+)$/m.exec(message)![1].trim())
      say('I tried ', 'to read it.')
    } else if (resumed && turns === 1) {
      say('I go on with ', 'our conversation.')
    } else if (turns === 1) {
      readGiven(whole)
      say('Hello, ', 'I read your brief.')
    } else {
      say('I read ', 'your message.')
    }
    end('end_turn')
  }

  function handle(message: Message): void {
    const params = message.params ?? {}
    // An answer to what the agent asked.
    if (message.method === undefined) {
      if (message.id === undefined) return
      waiting.get(message.id)?.(message.result)
      waiting.delete(message.id)
      return
    }
    const reply = (result: unknown): void => send({ id: message.id, result })
    switch (message.method) {
      case 'initialize':
        return reply({ protocolVersion: 1, agentCapabilities: {}, authMethods: [] })
      case 'session/new':
        // Not by the id of the process alone: inside a fence that gives each its own, two have the same.
        id = `fake-${process.pid}-${randomUUID().slice(0, 8)}`
        note(`new ${id}`)
        noteAppTools(params.mcpServers)
        return reply({ sessionId: id, ...opened() })
      case 'session/resume':
        id = String(params.sessionId)
        resumed = true
        note(`resume ${id}`)
        noteAppTools(params.mcpServers)
        return reply(opened())
      case 'session/set_model':
        note(`model ${params.modelId}`)
        return reply({})
      case 'session/set_mode':
        note(`mode ${params.modeId}`)
        return reply({})
      case 'session/prompt': {
        const parts = (params.prompt ?? []) as { text?: string }[]
        const text = parts.map((part) => part.text ?? '').join('')
        note(`prompt ${text}`)
        if (/use up the plan/i.test(text)) {
          const error = { code: -32000, message: 'The plan is used up.' }
          process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, error })}\n`)
          return
        }
        let open = true
        const end = (stopReason: string): void => {
          if (!open) return
          open = false
          if (turn === end) turn = undefined
          // The tokens of the turn, as Antigravity counts them.
          reply({
            stopReason,
            usage: {
              inputTokens: 100,
              outputTokens: 20,
              cachedReadTokens: 3000,
              cachedWriteTokens: 0
            }
          })
        }
        turn = end
        void prompt(text, end)
        return
      }
      case 'session/cancel':
        note('cancel')
        // What the agent still waits for is not asked any more.
        for (const resolve of waiting.values()) resolve({ outcome: { outcome: 'cancelled' } })
        waiting.clear()
        turn?.('cancelled')
        return
      default:
        if (message.id !== undefined) {
          const error = { code: -32601, message: `Method not found: ${message.method}` }
          process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, error })}\n`)
        }
    }
  }

  let rest = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk: string) => {
    rest += chunk
    const lines = rest.split('\n')
    rest = lines.pop() ?? ''
    for (const line of lines) if (line.trim() !== '') handle(JSON.parse(line) as Message)
  })
}
