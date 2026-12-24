import type { AskedQuestion } from './questions'

/** The most answers the secretary may suggest for one question. */
export const MAX_SUGGESTED_ANSWERS = 3

/** The tool the secretary hands the merged questions in with. */
export const SUBMIT_QUESTIONS_TOOL = 'submit_questions'

/**
 * What the secretary is told when the agents have asked their questions: to
 * merge those that ask the same, to suggest a few answers the user can pick
 * with one click, and to hand the list in with its tool. It gets the goal to
 * understand what the questions speak of, not to answer them.
 */
export function secretaryBrief(asked: AskedQuestion[], goal: string, toolsServer: string): string {
  const agents = new Set(asked.map((question) => question.agent)).size
  return [
    "You are the secretary of an AIvengers session. You are not part of the discussion: you collect and deduplicate the agents' questions for the user.",
    '',
    `${agents} ${agents === 1 ? 'agent' : 'agents'} read the user's goal below and wrote ${asked.length} ${asked.length === 1 ? 'question' : 'questions'}. Each question has an id (agent name + number).`,
    '',
    `Your job in this turn: merge questions that ask the same thing so the user answers each decision once, and suggest up to ${MAX_SUGGESTED_ANSWERS} answers for each question so the user can pick one with a click.`,
    '',
    'Rules:',
    '- Merge two questions only when one answer from the user would fully answer both. When unsure, keep them apart.',
    '- Do not drop a question, do not add one, and do not decide any: a suggested answer is an option for the user to pick, never a decision.',
    '- Use the goal only as context, to resolve references and wording. Do not answer a question from it, and do not drop a question because the goal seems to answer it.',
    "- Write every question in the same language as the user's goal, as one clear line in plain product language that keeps everything its source questions ask. A standalone question keeps its meaning; you may tidy its wording.",
    '- Every id in <questions> must appear in exactly one item of your list (no missing, duplicate, or invented ids).',
    '- Do not judge which question matters: the app shows the user who asked each one.',
    '',
    'Suggested answers:',
    `- For each question, give 0 to ${MAX_SUGGESTED_ANSWERS} suggested answers. The user can always type an answer of their own, so the suggestions do not have to cover every case.`,
    '- Each suggestion is a complete answer to the question, short (a few words to one sentence), and in the same language as the question.',
    '- The suggestions of one question are real alternatives: they differ from each other, and none is a variant of another. Do not rank them, and do not mark one as recommended.',
    '- Suggest only what a reasonable user with this goal might choose. Do not invent facts about the user, their business or their users.',
    '- Do not give "Other", "It depends", "Not sure" or "Decide yourself" as a suggestion.',
    '- Give no suggestion when the question asks for something only the user knows, such as a name, a number, a date or a description.',
    '',
    'Other rules:',
    '- Order the list so related questions sit next to each other. The app then puts the questions more agents asked first.',
    '- Do not use file or shell tools. Do not print commentary or the question list in your text response.',
    '',
    `When the list is ready, call the \`${SUBMIT_QUESTIONS_TOOL}\` tool on the \`${toolsServer}\` server once with the whole list. If it refuses, fix what it names and call it again. After it accepts, reply with only: Done.`,
    '',
    '<goal>',
    goal,
    '</goal>',
    '',
    '<questions>',
    ...asked.map((question) => `${question.id}: ${question.text}`),
    '</questions>'
  ].join('\n')
}
