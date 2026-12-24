import type { QuestionsForUser } from '../../../shared/api'
import { RULES_TOOL } from '../../fence/explain'
import type { ModeFence } from '../../fence/rules'
import type { TurnEnd } from '../../session/live'
import { firstMessage } from '../../session/uploads'
import type { AgentTool, ToolAnswer } from '../../tools/server'
import { READ_WHITEBOARD_TOOL, whiteboardTool, type Whiteboard } from '../../whiteboard/whiteboard'
import type { AgentMessage, Mode, SessionBrief } from '../mode'
import { answersBrief } from './answers-brief'
import { greenfieldDiscussIntroduction } from './brief'
import {
  checkMergedQuestions,
  readEveryAgentQuestions,
  sortByAgentCount,
  unmergedQuestions,
  type AskedQuestion,
  type MergedDraft,
  type MergedQuestion
} from './questions'
import { MAX_SUGGESTED_ANSWERS, secretaryBrief, SUBMIT_QUESTIONS_TOOL } from './secretary-brief'

/**
 * Where the round of questions is:
 * - `asking`: the agents read the goal and write their questions;
 * - `merging`: the secretary merges the questions that ask the same;
 * - `answering`: the questions wait for the user;
 * - `asked`: no agent has a question left.
 */
type Phase = 'asking' | 'merging' | 'answering' | 'asked'

/** What a Greenfield Discuss is made with. */
export interface GreenfieldDiscussSetting {
  /** The agents that discuss, by name, in the order of the session. */
  agents: string[]
  /** The whiteboard of the session: it has the goal, and takes the answers of the user. */
  whiteboard: Whiteboard
  /** The name of the secretary, when the session has one. */
  secretary?: string
  /** The questions that waited for the user when a kept session was closed, to wait again. */
  keptQuestions?: QuestionsForUser
  /**
   * Called when the questions that wait for the user change; undefined when
   * none wait any more.
   */
  onQuestionsChange?: (questions: QuestionsForUser | undefined) => void
  /** Called when what the user wrote for the questions, and did not send, changed. */
  onDraftChange?: () => void
}

/**
 * Greenfield Discuss: in a project that starts from an empty folder, the
 * agents talk a goal over, and the session ends with a plan.
 *
 * For now it runs the rounds of questions. Every agent is told who it is and
 * who the others are, and gets the goal with what came with it, all at once.
 * When all have answered, the app reads their questions; the secretary, when
 * the session has one, merges those that ask the same and hands the list in.
 * The list then waits for the user. The answers go on the whiteboard, word
 * for word, and every agent is told to read them and to ask what is still
 * open: the next round. The rounds end when no agent has a question left.
 */
export class GreenfieldDiscuss implements Mode {
  /** The agents read the project and change none of its files. */
  readonly fence: ModeFence = { projectAccess: 'read-only' }

  private phase: Phase = 'asking'
  /** The number of the round of questions that runs, from 1. */
  private round = 1
  /** The questions of the round, as the agents asked them. */
  private asked: AskedQuestion[] = []
  /** The questions that wait for the user, with the ids each stands for. */
  private waiting?: { questions: MergedQuestion[]; problem?: string; draftAnswers?: string[] }
  private readonly agents: string[]
  private readonly whiteboard: Whiteboard
  private readonly secretary?: string
  private readonly onQuestionsChange: (questions: QuestionsForUser | undefined) => void
  private readonly onDraftChange: () => void

  constructor(setting: GreenfieldDiscussSetting) {
    this.agents = [...setting.agents]
    this.whiteboard = setting.whiteboard
    // A kept session that opens again goes on after the rounds it answered.
    this.round = this.whiteboard.readAnsweredRounds().length + 1
    // And its questions that waited for the user wait again, with what was written for them.
    const kept = setting.keptQuestions
    if (kept !== undefined) {
      this.phase = 'answering'
      this.round = kept.round
      this.waiting = {
        // The ids they stood for are not needed any more: who asked is known.
        questions: kept.questions.map((question) => ({ ...question, sources: [] })),
        ...(kept.problem === undefined ? {} : { problem: kept.problem }),
        ...(kept.draftAnswers === undefined ? {} : { draftAnswers: [...kept.draftAnswers] })
      }
    }
    this.secretary = setting.secretary
    this.onQuestionsChange = setting.onQuestionsChange ?? (() => {})
    this.onDraftChange = setting.onDraftChange ?? (() => {})
  }

  questionsForUser(): QuestionsForUser | undefined {
    if (this.waiting === undefined) return undefined
    return {
      round: this.round,
      questions: this.waiting.questions.map(({ text, askedBy, suggestedAnswers }) => ({
        text,
        askedBy,
        ...(suggestedAnswers === undefined ? {} : { suggestedAnswers })
      })),
      ...(this.waiting.problem === undefined ? {} : { problem: this.waiting.problem }),
      ...(this.waiting.draftAnswers === undefined
        ? {}
        : { draftAnswers: [...this.waiting.draftAnswers] })
    }
  }

  /** An agent that discusses reads the whiteboard; the secretary hands the merged questions in. */
  toolsFor(agent: string): AgentTool[] {
    if (agent !== this.secretary) return [whiteboardTool(this.whiteboard)]
    return [
      {
        name: SUBMIT_QUESTIONS_TOOL,
        title: 'Hand in the merged questions',
        description: `Hands the merged questions in, for the user to answer. Give the whole list at once. Every id of the questions you were given must be in exactly one item. An item may suggest up to ${MAX_SUGGESTED_ANSWERS} answers for the user to pick from. The call is refused, with what to fix, when an id is missing, is there twice, or is not one you were given, or when an item suggests too many answers.`,
        inputSchema: {
          type: 'object',
          properties: {
            questions: {
              type: 'array',
              description: 'The merged questions, each with the ids it stands for.',
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string', description: 'The question, on one line.' },
                  sources: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'The ids of the questions it stands for, such as "Planner#2".'
                  },
                  suggested_answers: {
                    type: 'array',
                    items: { type: 'string' },
                    maxItems: MAX_SUGGESTED_ANSWERS,
                    description: `Up to ${MAX_SUGGESTED_ANSWERS} short answers the user can pick with a click; leave it out when only the user knows the answer.`
                  }
                },
                required: ['text', 'sources']
              }
            }
          },
          required: ['questions']
        },
        call: (input) => this.takeMergedQuestions(input)
      }
    ]
  }

  messagesAtStart(brief: SessionBrief): AgentMessage[] {
    this.phase = 'asking'
    return brief.agents.map((agent) => ({
      agent: agent.name,
      text: firstMessage(greenfieldDiscussIntroduction(agent, brief), {
        shared: brief.sharedFiles ?? [],
        context: agent.privateContext ?? '',
        own: agent.privateFiles ?? []
      })
    }))
  }

  /** The secretary that ends its turn without handing the list in leaves the questions unmerged. */
  messagesAfterAgentTurn(agent: string, end: TurnEnd): AgentMessage[] {
    if (agent !== this.secretary || this.phase !== 'merging') return []
    const why =
      end.outcome === 'failed'
        ? `The secretary could not merge the questions: ${end.error}`
        : end.outcome === 'stopped'
          ? 'The secretary was stopped before it merged the questions.'
          : 'The secretary ended its turn without handing in the merged questions.'
    this.waitForUser(unmergedQuestions(this.asked), why)
    return []
  }

  /** Every agent has answered: reads their questions, and has the secretary merge them. */
  messagesAfterEveryAgentTurn(lastReplies: ReadonlyMap<string, string>): AgentMessage[] {
    if (this.phase !== 'asking') return []
    this.asked = readEveryAgentQuestions(lastReplies)
    if (this.asked.length === 0) {
      this.phase = 'asked'
      return []
    }
    if (this.secretary === undefined) {
      this.waitForUser(unmergedQuestions(this.asked))
      return []
    }
    this.phase = 'merging'
    return [
      {
        agent: this.secretary,
        text: secretaryBrief(this.asked, this.whiteboard.readGoal(), RULES_TOOL.server)
      }
    ]
  }

  /** What the user wrote so far, kept with the questions; the window is not told: it has it. */
  keepDraftAnswers(answers: string[]): void {
    if (this.waiting === undefined) return
    this.waiting.draftAnswers = [...answers]
    this.onDraftChange()
  }

  /**
   * The user answered: the app writes each question with its answer on the
   * whiteboard, and tells every agent to read them. The next round starts.
   */
  messagesAfterUserAnswers(answers: string[]): AgentMessage[] {
    if (this.phase !== 'answering' || this.waiting === undefined) {
      throw new Error('No question waits for an answer now.')
    }
    const { questions } = this.waiting
    if (answers.length !== questions.length) {
      throw new Error(
        `There are ${questions.length} questions and ${answers.length} answers: give one answer for each question.`
      )
    }
    const round = this.whiteboard.writeAnsweredQuestions(
      questions.map((question, index) => ({
        question: question.text,
        askedBy: question.askedBy,
        answer: answers[index]
      }))
    )
    const text = answersBrief(round, READ_WHITEBOARD_TOOL, RULES_TOOL.server)
    this.waiting = undefined
    this.asked = []
    this.phase = 'asking'
    this.round = round + 1
    this.onQuestionsChange(undefined)
    return this.agents.map((agent) => ({ agent, text }))
  }

  /** A call of the secretary's tool: takes the list when it holds every question once. */
  private takeMergedQuestions(input: Record<string, unknown>): ToolAnswer {
    if (this.phase !== 'merging') {
      return { text: 'There are no questions to merge now.', failed: true }
    }
    const drafts = readMergedDrafts(input.questions)
    if (drafts === undefined) {
      return {
        text: 'Give "questions": a list of items, each with "text" (a string), "sources" (a list of ids) and, if you suggest answers, "suggested_answers" (a list of strings).',
        failed: true
      }
    }
    const checked = checkMergedQuestions(this.asked, drafts, MAX_SUGGESTED_ANSWERS)
    if ('problems' in checked) {
      return {
        text: `The list is not taken. Fix this and call again:\n${checked.problems.map((problem) => `- ${problem}`).join('\n')}`,
        failed: true
      }
    }
    this.waitForUser(checked.merged)
    const count = checked.merged.length
    return {
      text: `Taken: ${count} ${count === 1 ? 'question' : 'questions'} for the user. Your work for this round is done.`
    }
  }

  private waitForUser(questions: MergedQuestion[], problem?: string): void {
    this.phase = 'answering'
    // The question most agents asked comes first: it is where the goal says least.
    this.waiting = {
      questions: sortByAgentCount(questions),
      ...(problem === undefined ? {} : { problem })
    }
    this.onQuestionsChange(this.questionsForUser())
  }
}

const isListOfStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string')

/** The items of a call, when they have the shape the tool asks for. */
function readMergedDrafts(value: unknown): MergedDraft[] | undefined {
  if (!Array.isArray(value)) return undefined
  const drafts: MergedDraft[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null) return undefined
    const { text, sources, suggested_answers: suggested } = item as Record<string, unknown>
    if (typeof text !== 'string' || !Array.isArray(sources)) return undefined
    if (!sources.every((source) => typeof source === 'string')) return undefined
    if (suggested !== undefined && !isListOfStrings(suggested)) return undefined
    drafts.push({
      text,
      sources: sources as string[],
      ...(suggested === undefined ? {} : { suggestedAnswers: suggested })
    })
  }
  return drafts
}
