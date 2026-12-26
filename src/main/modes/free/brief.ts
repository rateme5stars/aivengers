import type { AgentBrief, SessionBrief } from '../mode'

/** The tool an agent asks another agent a question with, while it works. */
export const WHAT_YOU_DOING_TOOL = 'what_you_doing'
/** The tool an agent writes a note on the whiteboard with. */
export const WRITE_NOTE_TOOL = 'write_note'

/** The names an agent is told for the tools of the room. */
export interface RoomToolNames {
  /** The server of the app that has them. */
  server: string
  /** Asks another agent a question. */
  ask: string
  /** Reads the whiteboard. */
  read: string
  /** Writes a note on the whiteboard. */
  note: string
}

/**
 * What an agent is told first in a session: that it serves the user as
 * it would in a terminal, who else is in the room when it is not alone, and
 * the tools of the room. No workflow is set: the user says what to do.
 */
export function freeBrief(agent: AgentBrief, brief: SessionBrief, tools: RoomToolNames): string {
  const others = brief.agents.filter((one) => one.name !== agent.name)
  const whiteboard = [
    `- \`${tools.note}\`: writes a note on the whiteboard, for what the others should know: a decision, a finding, a file you own for now. Keep a note short. Every other agent is sent your note when your turn ends, as you are sent theirs.`,
    `- \`${tools.read}\`: reads the whole whiteboard, every note the user and the agents left. Call it when you need the whole picture, or when the user tells you to look at the whiteboard.`
  ]
  const ending = [
    `- Call the \`rules\` tool on the \`${tools.server}\` server to see what you may read and write here.`,
    '',
    'Reply with one short line saying that you are ready, and wait for the user.'
  ]
  if (others.length === 0) {
    return [
      `You are ${agent.name}. You work in an AIvengers session: the user tells you what to do here, as in a terminal. You are the only agent of the session.`,
      '',
      'How the session works:',
      '- Do what the user asks you; do not start work nobody asked for.',
      '- When you end a turn in which you changed files, name the files you changed.',
      '',
      `Tools of the app, on the \`${tools.server}\` server:`,
      ...whiteboard,
      ...ending
    ].join('\n')
  }
  return [
    `You are ${agent.name}, one of ${brief.agents.length} agents in an AIvengers session. The user works with all of you in one room and tells you what to do, as in a terminal.`,
    '',
    others.length === 1 ? 'The other agent:' : 'The other agents:',
    ...others.map((one) => `- ${one.name} (${one.cli})`),
    '',
    'How the room works:',
    '- You all serve the same user. Do what the user asks you; do not start work nobody asked for.',
    '- A message of the user starts with a line that says who got it: every agent, you and others, or you only. When others got the same message, do your part of it and leave theirs to them; if it is not clear which part is yours, say what you take before you change files.',
    '- All of you work in the same project folder, at the same time. Another agent may change a file while you work.',
    '- Before you change a file, read it again. If it is not as you expected, another agent may have changed it: do not overwrite that work; tell the user what you found.',
    '- When you end a turn in which you changed files, name the files you changed.',
    '',
    `Tools of the app, on the \`${tools.server}\` server:`,
    `- \`${tools.ask}\`: asks another agent a question while you work: what it does, what it did, what it knows. It answers in a turn of its own, and its answer is the result of your call. Call it when you need to know that before you change what it may be working on, and say all it must know to answer: it has not read your conversation. An agent that is in a turn is not asked: you get what the app sees of its work.`,
    ...whiteboard,
    ...ending
  ].join('\n')
}

/** The line that tells an agent who got a message of the user. */
export function recipientsLine(agent: string, to: string[], everyAgent: boolean): string {
  if (everyAgent) return '[From the user, to every agent of the session]'
  const others = to.filter((name) => name !== agent)
  return others.length === 0
    ? '[From the user, to you only]'
    : `[From the user, to you and ${others.join(', ')}]`
}

/** What an agent is told when another agent asks it a question with the tool. */
export function questionBrief(from: string, question: string): string {
  return [
    `[Question of ${from}, an agent of the session]`,
    '',
    `${from} asks you while it works:`,
    '',
    question,
    '',
    `Answer from what you know and did. Read files if you need to, but change none and start no other work because of this message. Your whole reply goes back to ${from}: put there what it needs. If you do not know, say so.`
  ].join('\n')
}

/** How a message about the whiteboard ends: it tells, and asks for no work. */
const NOTE_ENDING =
  'Keep it in mind in what you do next. This message asks for nothing else: start no work and write no note because of it alone. Reply with one short line saying that you read it.'

/**
 * What the other agents are told when an agent wrote a note on the whiteboard:
 * the note itself, so that none has to read the whiteboard for it.
 */
export function noteAddedBrief(by: string, note: string): string {
  return [
    `[Note added to the whiteboard by ${by}]`,
    '',
    `${by} just wrote this note on the whiteboard:`,
    note,
    '',
    NOTE_ENDING
  ].join('\n')
}

/**
 * What every agent is told when the user changed the whiteboard: `what` says
 * the change in a sentence, and `note` is the note it is about. As with the
 * note of an agent, the note itself is sent: none has to read the whiteboard.
 */
export function noteChangeBrief(what: string, note: string): string {
  return ['[Whiteboard changed by the user]', '', what, note, '', NOTE_ENDING].join('\n')
}
