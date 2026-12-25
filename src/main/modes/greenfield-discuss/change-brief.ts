import { LANGUAGE_RULE, type QnaToolNames } from './answers-brief'

/** An answer on the whiteboard that the user changed: where it is, and what it was. */
export interface ChangedAnswer {
  /** The number of its round, from 1. */
  round: number
  question: string
  before: string
  now: string
}

/**
 * What each agent is told when the user changed an answer on the whiteboard:
 * to read the whiteboard again, and that what it took from the old answer no
 * longer holds. It opens no round of questions.
 */
export function changeBrief(change: ChangedAnswer, tools: QnaToolNames): string {
  return [
    `The user changed an answer on the whiteboard, in round ${change.round}:`,
    '',
    `Question: ${change.question}`,
    `Before: ${change.before}`,
    `Now: ${change.now}`,
    '',
    `Call the \`${tools.read}\` tool on the \`${tools.server}\` server and read the whiteboard again: the changed answer is marked there. What you took from the old answer no longer holds.`,
    '- This message opens no round of questions: do not hand in questions because of it, and do not write a plan.',
    '- If the change raises a question, hand it in with your questions of the round that runs, or of the next one. If the questions are closed, state it in the plan as an open point.',
    LANGUAGE_RULE,
    '',
    'Reply with one short line saying that you have read the change.'
  ].join('\n')
}

/** For an agent that did not read the whiteboard again after an answer changed. */
export function changeReminder(tools: QnaToolNames): string {
  return `You ended your turn without reading the whiteboard again. The user changed an answer on it. Call \`${tools.read}\` on the \`${tools.server}\` server now, then reply with one short line.`
}
