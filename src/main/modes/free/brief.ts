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
  /** Reads what was said in the room lately. */
  room: string
}

/** The tool an agent reads the room with. */
export const READ_ROOM_TOOL = 'read_room'

/** How the room works for agents that are several, as each is told. */
const ROOM_RULES = [
  '- You all serve the same user. Do what the user asks you; do not start work nobody asked for.',
  '- A message of the user starts with a line that says who got it: every agent, you and others, or you only. When others got the same message, do your part of it and leave theirs to them; if it is not clear which part is yours, say what you take before you change files.',
  '- All of you work in the same project folder, at the same time. Another agent may change a file while you work.',
  '- Before you change a file, read it again. If it is not as you expected, another agent may have changed it: do not overwrite that work; tell the user what you found.',
  '- When you end a turn in which you changed files, name the files you changed.'
]

/** What the brief of the start says, beside the agent and the session. */
export interface BriefOptions {
  /** Ends with the line that asks to say it is ready; an agent that comes later is told what to do in another way. */
  ready?: boolean
  /** What is said after the CLI of another agent, by its name: "on a break". */
  standing?: Record<string, string>
}

/**
 * What an agent is told first in a session: that it serves the user as
 * it would in a terminal, who else is in the room when it is not alone, and
 * the tools of the room. No workflow is set: the user says what to do.
 */
export function freeBrief(
  agent: AgentBrief,
  brief: SessionBrief,
  tools: RoomToolNames,
  { ready = true, standing = {} }: BriefOptions = {}
): string {
  const others = brief.agents.filter((one) => one.name !== agent.name)
  const whiteboard = [
    `- \`${tools.note}\`: writes a note on the whiteboard, for what the others should know: a decision, a finding, a file you own for now. Keep a note short. Every other agent is sent your note when your turn ends, as you are sent theirs.`,
    `- \`${tools.read}\`: reads the whole whiteboard, every note the user and the agents left. Call it when you need the whole picture, or when the user tells you to look at the whiteboard.`
  ]
  const ending = [
    `- \`${tools.room}\`: reads what was said in the room lately: what the user told the agents, what each wrote, who came and who left.`,
    `- Call the \`rules\` tool on the \`${tools.server}\` server to see what you may read and write here.`,
    ...(ready
      ? ['', 'Reply with one short line saying that you are ready, and wait for the user.']
      : [])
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
    ...others.map(
      (one) => `- ${one.name} (${[one.cli, standing[one.name]].filter((part) => part).join(', ')})`
    ),
    '',
    'How the room works:',
    ...ROOM_RULES,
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

/** A time as an agent reads it: "2026-12-28 03:44 UTC". */
export function briefTime(time: string): string {
  const date = new Date(time)
  if (Number.isNaN(date.getTime())) return time
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

const tagged = (tag: string, text: string): string[] => [`<${tag}>`, text, `</${tag}>`]

/** What an agent that comes after the start reads of the session before it does anything. */
const lookAround = (tools: RoomToolNames): string[] => [
  'Before you do anything else:',
  `- Call \`${tools.read}\`: the notes hold what the user and the agents decided and found so far.`,
  `- Call \`${tools.room}\`: it gives what was said in the room lately.`
]

/** How a message that carries news and no work ends. */
const NEWS_ENDING =
  'Keep it in mind in what you do next. This message asks for nothing else: start no work because of it alone. Reply with one short line saying that you read it.'

/** What an agent that comes back reads before the words of the user. */
const USER_FOLLOWS =
  'This part asks for nothing: it only tells you. What the user asks you now follows.'

/**
 * What an agent the user adds to a session that runs is told first, after
 * the brief of the start: that the session runs already, that it has no
 * work yet, and what to read. `first` is false when its first turn failed:
 * it is told again, before the words of the user.
 */
export function joinBrief(
  start: string,
  startedAt: string,
  tools: RoomToolNames,
  first = true
): string {
  return [
    start,
    '',
    '[You join a session that is already running]',
    '',
    `The user added you now. The other agents have worked here since ${briefTime(startedAt)}. Nothing was handed over to you: you start with no work of your own.`,
    '',
    ...lookAround(tools),
    '',
    first
      ? 'Then reply with one short line saying that you are ready, and wait for the user.'
      : 'Then do what the user asks you below.'
  ].join('\n')
}

/**
 * What the agent that takes the place of another is told first, after the
 * brief of the start. `handover` is the work of the old one, as
 * `handoverBlock` gives it; without it the new one starts with no work.
 */
export function replaceBrief(
  start: string,
  old: { name: string; cli: string },
  tools: RoomToolNames,
  handover?: string
): string {
  const lines = [
    start,
    '',
    `[You take the place of ${old.name}]`,
    '',
    `The user takes ${old.name} (${old.cli}) out of the session and puts you in its place. Once you are in, ${old.name} is gone for good: you cannot ask it anything.`,
    ''
  ]
  if (handover === undefined) {
    lines.push(
      'None of its work is handed over to you: you start with no work of your own.',
      '',
      ...lookAround(tools),
      '',
      'Then reply with one short line saying that you are ready, and wait for the user.'
    )
  } else {
    lines.push(
      'Its work is yours now.',
      '',
      handover,
      '',
      ...lookAround(tools),
      `- ${old.name} may have left files half written: read what is in the project before you change anything.`,
      '',
      'Then go on with the work that was handed over. Do not start again what is done. When you end the turn, say what you did and what is left, and name the files you changed.'
    )
  }
  return lines.join('\n')
}

/**
 * What an agent the user takes out is told in its last turn: to write the
 * handover for `target`, the agent that goes on with its work. `swap` when
 * `target` takes its place.
 */
export function leaveBrief(target: string, swap: boolean): string {
  return [
    '[You leave the session]',
    '',
    `The user takes you out of the session now${swap ? `, and ${target} takes your place` : ''}. This is your last turn here. ${target} goes on with your work, and it has not read your conversation.`,
    '',
    `Write the handover for ${target}, as your reply and nothing else:`,
    '- what you were asked to do, in the words of the user where it matters;',
    '- what is done, with the files you changed;',
    '- what is left, in the order you would do it;',
    `- what ${target} must know that is written nowhere else: what was decided and why, what you tried that did not work, what the user told you alone.`,
    '',
    `Change no file and start no work in this turn. Your whole reply is given to ${target}.`
  ].join('\n')
}

/** What an agent that ended its last turn without a word is told, a few times at most. */
export function leaveReminder(target: string): string {
  return `Your reply was empty. Write the handover for ${target} as your reply: what you were asked, what is done, what is left, and what it must know. Change no file.`
}

/** What goes into a handover: the work of an agent, for the one that goes on with it. */
export interface HandoverParts {
  /** The agent whose work it is. */
  old: string
  /** What `old` wrote for whoever goes on, when it did. */
  note?: string
  /** `note` is what it wrote before its turn failed: the handover is not whole. */
  partial?: boolean
  /** What the user told `old`, the oldest first: given when the app puts the handover together. */
  messages?: string[]
  /** The last message `old` got, and what it wrote since, when the app puts the handover together. */
  work?: { lastMessage: string; lastReply: string }
  /** What the user wrote for `old` alone at the start. */
  privateContext?: string
  /** The files `old` alone was given, each by its whole path. */
  privateFiles?: string[]
}

/**
 * The work of an agent as another reads it: what the agent wrote for it
 * before it left, or what the app kept of its work when it could not write,
 * and what the user gave the agent alone.
 */
export function handoverBlock({
  old,
  note,
  partial = false,
  messages,
  work,
  privateContext = '',
  privateFiles = []
}: HandoverParts): string {
  const lines: string[] = []
  if (note !== undefined && !partial) {
    lines.push(`What ${old} wrote for you before it left:`, ...tagged('handover', note))
  }
  if (note !== undefined && partial) {
    lines.push(
      `${old} started to write a handover and failed before it ended. What it wrote:`,
      ...tagged('handover', note)
    )
  }
  if (messages !== undefined || work !== undefined) {
    if (lines.length > 0) lines.push('')
    lines.push(`What the app kept of the work of ${old}.`, '')
    lines.push(
      `What the user told ${old}, the oldest first:`,
      ...tagged(
        'messages',
        (messages ?? []).length === 0 ? '(nothing)' : (messages ?? []).join('\n\n')
      )
    )
    if (work !== undefined && work.lastMessage !== '') {
      lines.push(
        '',
        'The last message it got:',
        ...tagged('message', work.lastMessage),
        'What it wrote in that turn:',
        ...tagged('work', work.lastReply === '' ? '(nothing)' : work.lastReply)
      )
    }
  }
  if (privateContext.trim() !== '') {
    if (lines.length > 0) lines.push('')
    lines.push(
      `What the user wrote for ${old} alone at the start:`,
      ...tagged('private', privateContext.trim())
    )
  }
  if (privateFiles.length > 0) {
    if (lines.length > 0) lines.push('')
    lines.push(`Files ${old} alone was given:`, ...privateFiles.map((file) => `- ${file}`))
  }
  if (lines.length === 0) lines.push(`The app kept nothing of the work of ${old}: it had none yet.`)
  return lines.join('\n')
}

/**
 * What an agent of the session is told when the work of another is handed
 * over to it: of one that left for good, or of one that is away after a
 * turn that failed, with why.
 */
export function handoverBrief(
  old: string,
  reason: 'left' | 'away',
  block: string,
  error?: string
): string {
  return [
    `[Work handed over from ${old}]`,
    '',
    reason === 'left'
      ? `The user took ${old} out of the session: it is gone for good and cannot be asked. The user asks you to go on with its work, beside your own.`
      : `${old} is away: its last turn failed${error ? ` (${error})` : ''}. It may come back later. Until then the user asks you to go on with its work, beside your own.`,
    '',
    block,
    '',
    'How to go on:',
    `- ${old} may have left files half written: read what is in the project before you change anything, and do not start again what is done.`,
    reason === 'left'
      ? '- When you end the turn, say what you did of this work and what is left, and name the files you changed.'
      : `- When you end the turn, say what you did of this work and what is left, and name the files you changed: ${old} is told when it is back.`
  ].join('\n')
}

/** What an agent that comes back is told of the time it was not there. */
export interface ReturnParts {
  /** Why it was not there: the user put it on a break, or its last turn failed. */
  reason: 'break' | 'failed'
  /** Since when, as an ISO time. */
  since?: string
  /** Why its turn failed. */
  error?: string
  /** What it missed, a line for each thing, the oldest first. */
  missed: string[]
  /** Lines were left out: there were too many. */
  cut: boolean
  /** The agent its work was handed over to, when it was. */
  handedTo?: string
  /**
   * Its conversation is new and it remembers nothing: the brief of the start,
   * and what the user told it since, the oldest first.
   */
  again?: { start: string; messages: string[] }
}

/**
 * What an agent reads when it comes back, before the words of the user:
 * why it was not there, what it missed, and what became of its work.
 */
export function returnBrief(
  { reason, since, error, missed, cut, handedTo, again }: ReturnParts,
  tools: RoomToolNames
): string {
  const at = since === undefined ? '' : ` at ${briefTime(since)}`
  const why = error ? ` (${error})` : ''
  const lines: string[] = []
  if (reason === 'break') {
    lines.push(
      '[You are back from a break]',
      '',
      `The user put you on a break${at} and calls you back now. Your conversation is as you left it. The session went on without you. What you missed, the oldest first:`
    )
  } else if (again === undefined) {
    lines.push(
      '[You are back after a failed turn]',
      '',
      `Your last turn failed${at}${why}. The app started your CLI again, in the same conversation. What you wrote in the turn that failed may be lost. The session went on without you. What you missed, the oldest first:`
    )
  } else {
    lines.push(
      '[You start again after a failed turn]',
      '',
      `Your last turn failed${at}${why}, and your conversation could not be opened again. You start a new one: you remember nothing of this session. What you were told at the start:`,
      '',
      again.start,
      '',
      'What the user told you since, the oldest first:',
      ...tagged(
        'messages',
        again.messages.length === 0 ? '(nothing)' : again.messages.join('\n\n')
      ),
      '',
      'The session went on without you. What you missed, the oldest first:'
    )
  }
  lines.push('')
  if (missed.length === 0) lines.push('Nothing happened in the room meanwhile.')
  else lines.push(...missed)
  if (cut) {
    lines.push(
      '',
      `This list was cut: it was too long to send whole. Call \`${tools.read}\` and \`${tools.room}\` for the rest.`
    )
  }
  if (reason === 'failed') {
    lines.push(
      '',
      handedTo === undefined
        ? 'Nobody took over the work of your failed turn. Do not go on with it by yourself: the user says below what to do.'
        : `The work of your failed turn was handed over to ${handedTo}: it is not yours any more, do not do it again. Read a file again before you change it: ${handedTo} may have changed it.`
    )
  }
  lines.push('', USER_FOLLOWS)
  return lines.join('\n')
}

/**
 * What an agent is told when its CLI opened a new conversation in place of
 * the one it had: it remembers nothing, so it is told again what it was told.
 */
export function startAgainBrief(start: string, messages: string[]): string {
  return [
    '[Your conversation started again]',
    '',
    'Your CLI could not open the conversation you had in this session, and started a new one: you remember nothing of what came before. What you were told at the start:',
    '',
    start,
    '',
    'What the user told you since, the oldest first:',
    ...tagged('messages', messages.length === 0 ? '(nothing)' : messages.join('\n\n')),
    '',
    'Keep it in mind in what you do next. This message asks for nothing else: start no work because of it alone. Reply with one short line saying that you read it.'
  ].join('\n')
}

/** What an agent is told of the others of the session: who came, who left, who is not there. */
export function newsBrief(lines: string[]): string {
  return ['[News of the session]', '', ...lines, '', NEWS_ENDING].join('\n')
}

/**
 * What the one agent of a session is told when another joins it: it was told
 * it works alone, so it is told how a room of several works.
 */
export function notAloneBrief(line: string, tools: RoomToolNames): string {
  return [
    '[News of the session]',
    '',
    line,
    '',
    'You are not the only agent of the session any more. How the room works from now on:',
    ...ROOM_RULES,
    `- \`${tools.ask}\` on the \`${tools.server}\` server asks another agent a question while you work: what it does, what it did, what it knows.`,
    '',
    NEWS_ENDING
  ].join('\n')
}

/** What an agent that was asked to write its handover is told when it stays after all. */
export function stayBrief(why: string): string {
  return newsBrief([
    `- The user did not take you out of the session after all: ${why} You stay, and your work is still yours.`
  ])
}

/** The lines of the news, one for each thing that happens to the agents of a session. */
export const news = {
  joined: (name: string, cli: string): string => `- ${name} (${cli}) joined the session.`,
  left: (name: string, to?: string): string =>
    `- ${name} left the session for good.${to === undefined ? '' : ` Its work went to ${to}.`}`,
  replaced: (next: string, cli: string, old: string, withWork: boolean): string =>
    `- ${next} (${cli}) took the place of ${old}, which left for good.${withWork ? ` It has the work of ${old}.` : ''}`,
  onBreak: (name: string): string =>
    `- ${name} is on a break: it gets no message and cannot be asked until the user calls it back.`,
  backFromBreak: (name: string): string => `- ${name} is back from its break.`,
  away: (name: string): string => `- ${name} is away: its last turn failed.`,
  back: (name: string): string => `- ${name} is back.`,
  handedOver: (from: string, to: string): string => `- The work of ${from} went to ${to} for now.`,
  yourWorkWent: (to: string): string => `- The user handed your work over to ${to}.`,
  workedOnYours: (to: string, reply: string): string =>
    `- ${to} ended a turn on the work handed over from you. Its reply: <reply>${reply}</reply>`,
  toldEveryone: (text: string): string => `- The user told every agent: <message>${text}</message>`,
  noteAdded: (by: string, note: string): string =>
    `- ${by} wrote a note on the whiteboard: ${note}`,
  boardChanged: (what: string, note: string): string => `- ${what} ${note}`,
  alone: (): string => '- You are the only agent of the session now.'
}

/** What the tool that asks another agent answers when that agent is not there. */
export function absentAnswer(
  name: string,
  presence: 'break' | 'away' | 'left' | 'joining',
  handedTo?: string
): string {
  switch (presence) {
    case 'break':
      return `${name} is on a break: it cannot be asked until the user calls it back. Go on without its answer.`
    case 'away':
      return `${name} is away: its last turn failed. It cannot be asked until it is back. Go on without its answer.`
    case 'joining':
      return `${name} is not in the session yet. Go on without its answer.`
    case 'left':
      return `${name} left the session for good.${handedTo === undefined ? '' : ` Its work went to ${handedTo}: ask ${handedTo}.`}`
  }
}
