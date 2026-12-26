import type { AgentBrief, SessionBrief } from '../mode'

/** The tool an agent looks at what another agent is at with. */
export const WHAT_YOU_DOING_TOOL = 'what_you_doing'
/** The tool an agent asks another agent to do something with. */
export const ASK_FOR_HELP_TOOL = 'ask_for_help'
/** The tool an agent writes a note on the whiteboard with. */
export const WRITE_NOTE_TOOL = 'write_note'

/** The names an agent is told for the tools of the room. */
export interface RoomToolNames {
  /** The server of the app that has them. */
  server: string
  /** Looks at what another agent is at. */
  look: string
  /** Asks another agent for help. */
  help: string
  /** Reads the whiteboard. */
  read: string
  /** Writes a note on the whiteboard. */
  note: string
}

/**
 * What an agent is told first in a free session: that it serves the user as
 * it would in a terminal, who else is in the room when it is not alone, and
 * the tools of the room. No workflow is set: the user says what to do.
 */
export function freeBrief(agent: AgentBrief, brief: SessionBrief, tools: RoomToolNames): string {
  const others = brief.agents.filter((one) => one.name !== agent.name)
  const whiteboard = [
    `- \`${tools.read}\`: reads the whiteboard, the notes the user and the agents left for everyone.`,
    `- \`${tools.note}\`: writes a note there, for what the others should know later: a decision, a finding, a file you own for now. Keep a note short.`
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
    `- \`${tools.look}\`: shows what another agent is at: whether it works now, the last message it got, and what it wrote since. Call it when you need to know what another agent does or did, before you change what it may be working on. The other agent is not disturbed.`,
    `- \`${tools.help}\`: asks another agent to do something for you. The user sees the request first and decides whether it is passed on; the answer comes back to you in a later message. Use it when another agent is better placed for a part of the work, and say exactly what you need.`,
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

/** What an agent is told when the user passed a help request on to it. */
export function helpBrief(from: string, request: string): string {
  return [
    `[Help request of ${from}, passed on by the user]`,
    '',
    `${from} asks for your help:`,
    '',
    request,
    '',
    `Do what it asks if you can, within what the user asked of the room. Your whole reply goes back to ${from}: put there what it needs. If you cannot do it, say why.`
  ].join('\n')
}

/** What the agent that asked is told when the other agent ended its turn on the request. */
export function helpAnswer(to: string, request: string, answer: string): string {
  return [
    `[Answer to your help request to ${to}]`,
    '',
    'You asked:',
    request,
    '',
    `${to} answered:`,
    answer.trim() === '' ? '(it wrote nothing)' : answer
  ].join('\n')
}

/** What the agent that asked is told when its request got no answer; `why` ends the sentence. */
export function helpProblem(to: string, request: string, why: string): string {
  return [
    `[No answer to your help request to ${to}]`,
    '',
    'You asked:',
    request,
    '',
    `${why} Go on without it, or tell the user what you need.`
  ].join('\n')
}

/**
 * What every agent is told when the user changed the whiteboard: `what` says
 * the change in a sentence, and `note` is the note it is about.
 */
export function noteChangeBrief(what: string, note: string, tools: RoomToolNames): string {
  return [
    '[Whiteboard changed by the user]',
    '',
    what,
    note,
    '',
    `Call \`${tools.read}\` on the \`${tools.server}\` server and read the whole whiteboard, then reply with one short line saying that you read it. This message asks for nothing else: start no work because of it alone.`
  ].join('\n')
}

/** For an agent that ended its turn without reading the whiteboard the user changed. */
export function noteChangeReminder(tools: RoomToolNames): string {
  return `You ended your turn without reading the whiteboard again. The user changed what is on it. Call \`${tools.read}\` on the \`${tools.server}\` server now, then reply with one short line.`
}
