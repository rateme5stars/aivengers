import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

// A stand-in for Antigravity's CLI, `agy`, in the tests of the whole app. It
// answers what the app asks of agy, from a script, and calls no model. The
// tests copy it beside a launcher named agy, where agy is installed; node
// runs it as it is, and it takes nothing but what node has built in.
//
// Its script, in a conversation (`agy acp`):
// - the first message gets "Hello, I read your goal."; it reads each file the
//   message lists as given to every agent or to it alone, and the file of the
//   session two folders above them, and notes which it could read;
// - "read <path>" reads that file, and notes whether it could;
// - the first message, when the goal says "with questions", hands two questions for the user
//   in with the app's tool, and notes what the tool answered;
// - one that starts "You are the secretary" merges the questions it lists that have the same
//   words, suggests "Yes." and "No." for one that starts with "Is", and hands them in with the app's tool: first without the last one, which the app
//   refuses, then all of them; it notes what the tool answered each time;
// - one that says the user "asked you to decide" decides each question it lists with
//   "Decided <number>." and the reason "It is simple.", and hands the decisions in with the app's tool;
// - one that starts "The user has answered" says with the app's tool that it has no question
//   left: first before it read the whiteboard, which the app refuses, then after; it notes
//   what the tool answered each time, and each line of the whiteboard that is an answer;
// - one that says "The user wants to change" checks the changes it lists: an answer changed to
//   "Nobody." is a conflict, raised with the app's tool with "Shops and cafés." proposed; any
//   other gets the tool that says nothing conflicts;
// - one that starts "The user changed an answer" reads the whiteboard again with the app's
//   tool, and notes the changed answer and what it was before;
// - the first after the conversation is resumed gets "I go on with our conversation.";
// - one that says "permission" asks permission to run `touch a.txt`, and runs it if allowed:
//   inside the app's fence the project is read-only, and it says the file was not made;
// - one that says "slow" gets no answer until the turn is stopped;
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
  const paths = [
    ...listed('Files the user gave every agent.'),
    ...listed('Files only you were given:')
  ]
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

/** The questions a message of the app lists for the secretary, merged where the words are the same. */
function mergeListed(
  message: string
): { text: string; sources: string[]; suggested_answers?: string[] }[] {
  const block = message.split('<questions>\n')[1]?.split('\n</questions>')[0] ?? ''
  const merged = new Map<string, string[]>()
  for (const line of block.split('\n')) {
    const [, id, text] = /^(.+?#\d+): (.*)$/.exec(line) ?? []
    if (id === undefined) continue
    merged.set(text, [...(merged.get(text) ?? []), id])
  }
  // A question answered by yes or no gets the two as answers to pick from.
  return [...merged].map(([text, sources]) => ({
    text,
    sources,
    ...(/^Is /.test(text) ? { suggested_answers: ['Yes.', 'No.'] } : {})
  }))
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
    // The turn ends only when the app stops it: `session/cancel` ends it.
    if (/slow/i.test(message)) return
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
        say('Allowed: ', made ? 'I made a.txt.' : 'the fence kept me from making a.txt.')
      } else {
        say('Refused: ', 'I made nothing.')
      }
    } else if (/^\[Help request of /.test(message)) {
      // A free session: another agent asked for help, and the user passed it on.
      say('It is ', 'fine.')
    } else if (/^\[(Answer|No answer) to your help request/.test(message)) {
      say(/^\[Answer/.test(message) ? 'Thanks.' : 'I go on alone.')
    } else if (/^\[Whiteboard changed by the user\]/.test(message)) {
      if (appTools === undefined) {
        note('board no tools')
      } else {
        const board = await callAppTool(appTools, 'read_whiteboard', {})
        note(`board ${board.text.split('\n').filter((line) => /^N\d+\. /.test(line)).length} notes`)
      }
      say('I read ', 'the whiteboard.')
    } else if (/ask for help/i.test(message)) {
      if (appTools === undefined) {
        note('help no tools')
      } else {
        const answer = await callAppTool(appTools, 'ask_for_help', {
          agent: 'Antigravity 2',
          request: 'Review a.txt'
        })
        note(`help ${answer.failed ? 'refused' : 'taken'}`)
      }
      say('I asked ', 'for help.')
    } else if (/what do the others do/i.test(message)) {
      if (appTools === undefined) {
        note('look no tools')
      } else {
        const answer = await callAppTool(appTools, 'what_you_doing', {})
        for (const line of answer.text.split('\n')) {
          if (/ is in (a|no) turn now/.test(line)) note(`look ${line}`)
        }
      }
      say('I looked.')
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
    } else if (/The user wants to change/.test(message)) {
      const changes = message.split('<changes>\n')[1]?.split('\n</changes>')[0] ?? ''
      if (appTools === undefined) {
        note('review no tools')
      } else if (/Now: Nobody\./.test(changes)) {
        const answer = await callAppTool(appTools, 'raise_conflicts', {
          conflicts: [
            {
              round: 1,
              question: 1,
              conflicts_with: 'the goal: a shop that sells tea',
              reason: 'A shop needs someone who buys.',
              proposed_answer: 'Shops and cafés.'
            }
          ]
        })
        note(`review ${answer.failed ? 'refused' : 'conflict'}`)
      } else {
        const answer = await callAppTool(appTools, 'no_conflicts', {})
        note(`review ${answer.failed ? 'refused' : 'clear'}`)
      }
      say('Done.')
    } else if (/asked you to decide/.test(message)) {
      const block = message.split('<questions>\n')[1]?.split('\n</questions>')[0] ?? ''
      const decisions = block.split('\n').map((line) => {
        const question = Number(line.split(':')[0])
        return { question, decision: `Decided ${question}.`, reason: 'It is simple.' }
      })
      if (appTools === undefined) {
        note('decide no tools')
      } else {
        const answer = await callAppTool(appTools, 'submit_decisions', { decisions })
        note(`decide ${answer.failed ? 'refused' : 'taken'} ${answer.text.split('\n')[0]}`)
      }
      say('Done.')
    } else if (/You are the secretary/.test(message)) {
      const merged = mergeListed(message)
      if (appTools === undefined) {
        note('submit no tools')
      } else {
        for (const questions of [merged.slice(0, -1), merged]) {
          const answer = await callAppTool(appTools, 'submit_questions', { questions })
          note(`submit ${answer.failed ? 'refused' : 'taken'} ${answer.text.split('\n')[0]}`)
        }
      }
      say('Done.')
    } else if (/^The user changed an answer/.test(message)) {
      if (appTools === undefined) {
        note('reread no tools')
      } else {
        const board = await callAppTool(appTools, 'read_whiteboard', {})
        for (const line of board.text.split('\n')) {
          if (line.startsWith('Answer (changed') || line.startsWith('Before: ')) {
            note(`reread ${line}`)
          }
        }
      }
      say('I read ', 'the change.')
    } else if (/^The user has answered/.test(message)) {
      if (appTools === undefined) {
        note('whiteboard no tools')
      } else {
        const early = await callAppTool(appTools, 'no_questions', {})
        note(`none ${early.failed ? 'refused' : 'taken'}`)
        const board = await callAppTool(appTools, 'read_whiteboard', {})
        for (const line of board.text.split('\n')) {
          if (line.startsWith('Answer')) note(`whiteboard ${line}`)
        }
        const late = await callAppTool(appTools, 'no_questions', {})
        note(`none ${late.failed ? 'refused' : 'taken'}`)
      }
      say('Nothing ', 'left to ask.')
    } else if (turns === 1 && !resumed && /with questions/.test(message)) {
      if (appTools === undefined) {
        note('ask no tools')
      } else {
        const answer = await callAppTool(appTools, 'ask_questions', {
          questions: ['Who buys the tea?', 'Is it sold abroad?']
        })
        note(`ask ${answer.failed ? 'refused' : 'taken'}`)
      }
      say('I handed in ', '2 questions.')
    } else if (/^read \//.test(message)) {
      tryRead(message.slice('read '.length).trim())
      say('I tried ', 'to read it.')
    } else if (resumed && turns === 1) {
      say('I go on with ', 'our conversation.')
    } else if (turns === 1) {
      readGiven(message)
      say('Hello, ', 'I read your goal.')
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
        id = `fake-${process.pid}`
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
        let open = true
        const end = (stopReason: string): void => {
          if (!open) return
          open = false
          if (turn === end) turn = undefined
          reply({ stopReason })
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
