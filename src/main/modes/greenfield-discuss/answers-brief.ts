/**
 * What each agent is told when the user has answered a round of questions:
 * to read the answers on the whiteboard, and to ask what is still open.
 */
export function answersBrief(round: number, whiteboardTool: string, toolsServer: string): string {
  return [
    `The user has answered the questions of round ${round}. The app wrote every question and its answer on the whiteboard, word for word.`,
    '',
    `Before you write anything, call the \`${whiteboardTool}\` tool on the \`${toolsServer}\` server and read the answers. They include the questions of the other agents: read them all.`,
    '',
    'Then, with the same focus and rules as before:',
    '- Ask what you still need to know, and any product question the answers raise.',
    '- Do not ask again what the whiteboard already answers.',
    '- A question marked as not answered stays open. Do not assume its answer; ask it again only if you cannot go on without it.',
    '- Do not write a plan, and do not address the other agents.',
    '',
    'Output, in the same format as before. Either the exact line',
    'Questions for the user:',
    'followed by a numbered list, one concise question per line; or, if nothing is left to ask, the exact line',
    'No questions.'
  ].join('\n')
}
