import type { QuestionLimits } from '../../../shared/api'

/** The names an agent calls the app's tools by, in a brief. */
export interface QnaToolNames {
  /** The server of the app's tools. */
  server: string
  /** Reads the whiteboard. */
  read: string
  /** Hands questions in. */
  ask: string
  /** Says there is no question. */
  none: string
}

/** The rule every message to an agent that discusses has: to write in the language of the user. */
export const LANGUAGE_RULE =
  "- Write your questions and your replies in the language the user writes in: the language of the goal and of the user's answers."

/** The line that tells an agent how many questions it may hand in; none without a limit. */
export function questionLimitLines(limits: QuestionLimits): string[] {
  const max = limits.maxQuestions
  if (max === undefined) return []
  const count = max === 1 ? '1 question' : `${max} questions`
  return [
    `- You may ask at most ${count} in this round. If you have more, hand in the ${max === 1 ? 'one' : max} whose ${max === 1 ? 'answer' : 'answers'} would change the product most. Do not join two questions into one to fit.`
  ]
}

/** The line that tells an agent where a round is among the rounds; none without a limit. */
export function roundLimitLines(round: number, limits: QuestionLimits): string[] {
  const max = limits.maxRounds
  if (max === undefined) return []
  if (max === 1) {
    return [
      '- This is the only round of questions: you cannot ask again after it. What is still open after it, you state in the plan.'
    ]
  }
  if (round === max) {
    return [
      `- This is round ${round}, the last round of questions: after it you cannot ask again. What is still open after it, you state in the plan.`
    ]
  }
  return round === 1
    ? [
        `- There are ${max} rounds of questions; this is round 1. After each round you read the user's answers and may ask again. What you could not ask now, you may ask in a later round.`
      ]
    : [`- This is round ${round} of ${max}.`]
}

/** How an agent is told to call the tool that hands questions in. */
export function askToolLine(tools: QnaToolNames, limits: QuestionLimits): string {
  const max = limits.maxQuestions
  const many =
    max === undefined
      ? 'every question you have'
      : `at most ${max === 1 ? '1 question' : `${max} questions`}`
  return `- \`${tools.ask}\`, with ${many}, each a single concise question on one line; or`
}

/**
 * What each agent is told when the user has answered a round of questions
 * and another round follows: to read the answers on the whiteboard, and to
 * hand in what is still open. `round` is the round the user answered.
 */
export function answersBrief(
  round: number,
  tools: QnaToolNames,
  limits: QuestionLimits = {}
): string {
  return [
    `The user has answered the questions of round ${round}. The app wrote every question and its answer on the whiteboard, word for word.`,
    '',
    `Before anything else, call the \`${tools.read}\` tool on the \`${tools.server}\` server and read the answers. They include the questions of the other agents: read them all. The app takes nothing from you in this round before you have read them.`,
    '',
    'Then, with the same focus and rules as before:',
    '- Ask what you still need to know, and any product question the answers raise.',
    '- Do not ask again what the whiteboard already answers.',
    '- Do not write a plan, and do not address the other agents.',
    LANGUAGE_RULE,
    ...roundLimitLines(round + 1, limits),
    ...questionLimitLines(limits),
    '',
    'End your turn with exactly one of these two calls, on the same server:',
    askToolLine(tools, limits),
    `- \`${tools.none}\`, if nothing is left to ask.`,
    'What you write in your reply is not read as a question: only the call counts. After the call, write one short line saying what you did.'
  ].join('\n')
}

/**
 * What each agent is told when the user has answered the last round of
 * questions: to read the answers, to ask nothing more, and to state what is
 * still open in the plan.
 */
export function closingBrief(round: number, tools: QnaToolNames): string {
  return [
    `The user has answered the questions of round ${round}, the last round of questions. The app wrote every question and its answer on the whiteboard, word for word.`,
    '',
    `Call the \`${tools.read}\` tool on the \`${tools.server}\` server and read the answers. They include the questions of the other agents: read them all.`,
    '',
    'The questions are closed: you cannot ask the user anything more.',
    `- Do not call \`${tools.ask}\` or \`${tools.none}\`; the app refuses them now.`,
    '- If something you need is still open, do not assume an answer silently. Keep it in mind: when you write the plan, state it there as an open point, with what it blocks.',
    '- Do not write the plan yet, and do not address the other agents.',
    LANGUAGE_RULE,
    '',
    'Reply with one short line saying that you have read the answers.'
  ].join('\n')
}

/** For an agent that ended its turn after the last round without reading the answers. */
export function closingReminder(round: number, tools: QnaToolNames): string {
  return `You ended your turn without reading the answers of round ${round}, the last round. Call \`${tools.read}\` on the \`${tools.server}\` server now, then reply with one short line.`
}
