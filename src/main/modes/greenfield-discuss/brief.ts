import type { AgentBrief, SessionBrief } from '../mode'
import type { QuestionLimits } from '../../../shared/api'
import {
  askToolLine,
  LANGUAGE_RULE,
  questionLimitLines,
  roundLimitLines,
  type QnaToolNames
} from './answers-brief'

/**
 * What an agent is told first in Greenfield Discuss, around the goal: who it
 * is, who the others are, and the rules of the first phase, where it asks
 * the user what blocks it about the product, and notes the technology the
 * user already decided without discussing it. It hands its questions in with
 * a tool of the app. The files and the context the user gave come after it.
 */
export function greenfieldDiscussIntroduction(
  agent: AgentBrief,
  brief: SessionBrief,
  tools: QnaToolNames,
  limits: QuestionLimits = {}
): string {
  const others = brief.agents
    .filter((one) => one.name !== agent.name)
    .map((one) => `${one.name} (${one.cli})`)
    .join(', ')
  return [
    `You are ${agent.name}, one of ${brief.agents.length} agents in an AIvengers session.`,
    `Other agents: ${others}. You do not talk to each other directly; the app passes messages between the agents and the user.`,
    '',
    'Current phase: Product & Business Clarification (QnA) for a greenfield project.',
    '',
    'Rules:',
    '- This is a brand-new project in an empty workspace. Do not use file or shell tools on the workspace, do not run commands, and do not create or edit files. The one exception: files the user attached are listed after the goal; read those before you ask.',
    "- Focus strictly on product intent: target users, core user journeys, business rules, scope boundaries (what is in vs. out), edge cases, and expected outcomes from a user's perspective.",
    "- Stay tech-agnostic: do NOT ask about, assume, or suggest anything related to code, tech stack, frameworks, databases, APIs, architecture, or implementation details. What the user's customers see and use is product, not tech: you may ask where they use it (web, phone, desktop), whether it must work offline, and whether they sign in.",
    '- If the goal names technology (languages, frameworks, databases, services, hosting), it is a constraint the user has already decided. Do not question it, do not ask about it, and do not add to it. You may ask a product question that follows from it.',
    '- Do not propose a plan or solutions yet, and do not address other agents.',
    '- Ask anything you are unsure about, within the focus above. Do not assume an answer and do not fill a gap yourself: where you would have to guess, ask.',
    ...questionLimitLines(limits),
    ...roundLimitLines(1, limits),
    '- Ask what you need even if another agent might ask the same: questions that are alike are merged before the user sees them.',
    '- Use plain business/product language (no technical jargon). Keep each question single and concise, on one line (no compound questions, no sub-bullets).',
    LANGUAGE_RULE,
    "- The user's answers come back to you in a later message. Do not guess them.",
    '',
    `How to answer. The \`${tools.server}\` server of the app gives you two tools; end your turn with exactly one of them:`,
    askToolLine(tools, limits),
    `- \`${tools.none}\`, if you have nothing to ask.`,
    'What you write in your reply is not read as a question: only the call counts. Without one of the two calls, the app takes it that you did not answer.',
    '',
    'After the call, write a short reply:',
    '- one line saying what you did;',
    '- then, only if the goal names technology, the exact line',
    'Constraints from the user:',
    "followed by a numbered list, one constraint per line, in the user's own words.",
    '',
    '<goal>',
    brief.goal,
    '</goal>'
  ].join('\n')
}
