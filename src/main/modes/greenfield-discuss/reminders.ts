import type { QnaToolNames } from './answers-brief'
import { SUBMIT_DECISIONS_TOOL } from './decide-brief'
import { SUBMIT_QUESTIONS_TOOL } from './secretary-brief'

// What an agent is told, once, when its turn ended without the call its
// message asked for. Each names the tool to call now.

/** For an agent that discusses and handed in neither questions nor that it has none. */
export function askReminder(round: number, tools: QnaToolNames): string {
  return `You ended your turn without handing anything in, so the app has nothing from you for round ${round}. What you wrote in your reply is not read as a question. Call \`${tools.ask}\` with your questions, or \`${tools.none}\` if you have none, on the \`${tools.server}\` server now.`
}

/** For the secretary that did not hand in the merged questions. */
export function mergeReminder(toolsServer: string): string {
  return `You ended your turn without handing in the merged questions. Call \`${SUBMIT_QUESTIONS_TOOL}\` on the \`${toolsServer}\` server now, with the whole list.`
}

/** For the secretary that did not hand in its decisions. */
export function decideReminder(toolsServer: string): string {
  return `You ended your turn without handing in your decisions. Call \`${SUBMIT_DECISIONS_TOOL}\` on the \`${toolsServer}\` server now, with one item for each question number.`
}
