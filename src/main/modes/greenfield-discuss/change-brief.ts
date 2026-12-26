import { LANGUAGE_RULE, type QnaToolNames } from './answers-brief'

/** An answer on the whiteboard that the user changes: where it is, and what it was. */
export interface ChangedAnswer {
  /** The number of its round, from 1. */
  round: number
  /** The number of its question in the round, from 1. */
  number: number
  question: string
  before: string
  now: string
}

/** The tool the secretary names the conflicts of the changes with. */
export const RAISE_CONFLICTS_TOOL = 'raise_conflicts'
/** The tool the secretary says with that the changes conflict with nothing. */
export const NO_CONFLICTS_TOOL = 'no_conflicts'

/** The changes as an agent reads them, one after the other. */
function changeLines(changes: ChangedAnswer[]): string[] {
  return changes.flatMap((change, index) => [
    ...(index === 0 ? [] : ['']),
    `Round ${change.round}, question ${change.number}: ${change.question}`,
    `Before: ${change.before}`,
    `Now: ${change.now}`
  ])
}

/**
 * What the secretary is told when the user wants to change answers on the
 * whiteboard: to check the whiteboard as it will be for answers that cannot
 * both hold, and to say what it found with one of its two tools. Nothing is
 * written, and no agent is told, before it has.
 */
export function reviewBrief(
  changes: ChangedAnswer[],
  whiteboardAfter: string,
  again: boolean,
  toolsServer: string
): string {
  const count = changes.length === 1 ? '1 answer' : `${changes.length} answers`
  return [
    `You are the secretary of an AIvengers session. The user wants to change ${count} on the whiteboard. Before the changes are written and the agents are told, check them for conflicts.`,
    '',
    ...(again
      ? [
          'You raised conflicts on an earlier version of these changes. The user has edited the answers since. Check the whiteboard below again as it is now; do not assume a conflict you raised before is still there.',
          ''
        ]
      : []),
    'Your job in this turn: read the whiteboard as it will be after the changes, and find every answer that conflicts with another.',
    '',
    'What a conflict is:',
    '- Two answers conflict when both cannot be true for the same product, or when one makes the other impossible to build. Example: "data stays on one phone" and "the user sees their data on the web".',
    '- An answer that is merely different from what you would choose, vague, or short is not a conflict.',
    '- An answer you decided earlier has no special standing: if it conflicts with what the user now says, raise it.',
    '',
    'The goal comes first:',
    '- The goal is what the user asked for, and it is not changed here. No answer may contradict it.',
    '- Check every changed answer against the goal before anything else. If a changed answer cannot be true for the product the goal describes, that is a conflict: raise it on that changed answer, with the goal as what it conflicts with, and propose a text that keeps as much of what the user now wants as the goal allows.',
    '- Do not propose changing other answers so that they fit an answer that conflicts with the goal.',
    '',
    'Rules:',
    '- Compare every changed answer with every other answer and with the goal. Compare the changed answers with each other too.',
    '- Raise a conflict only when you can name the two answers and say in one sentence why both cannot hold. Do not raise a doubt, a risk or a suggestion.',
    "- For each conflict between two answers, name one answer to change and propose its new text. Prefer changing an answer the user did not just change: the user's new answers say what they want now. This does not hold for a changed answer that conflicts with the goal.",
    '- Do not change anything yourself. Do not use file or shell tools.',
    "- Write the reasons and the proposed answers in the language the user writes in: the language of the goal and of the user's answers.",
    '',
    'How to answer:',
    `- If you found conflicts, call the \`${RAISE_CONFLICTS_TOOL}\` tool on the \`${toolsServer}\` server once with all of them. Each item has \`round\`, \`question\`, \`conflicts_with\`, \`reason\` and \`proposed_answer\`.`,
    `- If you found none, call the \`${NO_CONFLICTS_TOOL}\` tool on the \`${toolsServer}\` server.`,
    '- If a tool refuses, fix what it names and call it again. After it accepts, reply with only: Done.',
    '',
    '<changes>',
    ...changeLines(changes),
    '</changes>',
    '',
    '<whiteboard_after_the_changes>',
    whiteboardAfter,
    '</whiteboard_after_the_changes>'
  ].join('\n')
}

/** For a secretary that ended its turn without saying whether the changes conflict. */
export function reviewReminder(toolsServer: string): string {
  return `You ended your turn without saying whether the changes conflict. Call \`${RAISE_CONFLICTS_TOOL}\` with every conflict you found, or \`${NO_CONFLICTS_TOOL}\` if there is none, on the \`${toolsServer}\` server now.`
}

/**
 * What each agent is told when answers on the whiteboard have changed: to
 * read the whiteboard again, and that what it took from the old answers no
 * longer holds. It opens no round of questions.
 */
export function changeBrief(changes: ChangedAnswer[], tools: QnaToolNames): string {
  const one = changes.length === 1
  return [
    one
      ? 'The user changed an answer on the whiteboard:'
      : `The user changed ${changes.length} answers on the whiteboard:`,
    '',
    ...changeLines(changes),
    '',
    `Call the \`${tools.read}\` tool on the \`${tools.server}\` server and read the whiteboard again: ${one ? 'the changed answer is' : 'the changed answers are'} marked there. What you took from the old ${one ? 'answer' : 'answers'} no longer holds.`,
    '- This message opens no round of questions: do not hand in questions because of it, and do not write a plan.',
    '- If a change raises a question, hand it in with your questions of the round that runs, or of the next one. If the questions are closed, state it in the plan as an open point.',
    LANGUAGE_RULE,
    '',
    `Reply with one short line saying that you have read the ${one ? 'change' : 'changes'}.`
  ].join('\n')
}

/** For an agent that did not read the whiteboard again after answers changed. */
export function changeReminder(tools: QnaToolNames): string {
  return `You ended your turn without reading the whiteboard again. The user changed what is on it. Call \`${tools.read}\` on the \`${tools.server}\` server now, then reply with one short line.`
}
