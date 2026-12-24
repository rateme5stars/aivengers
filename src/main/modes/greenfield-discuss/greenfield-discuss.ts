import { RULES_TOOL } from '../../fence/explain'
import type { ModeFence } from '../../fence/rules'
import type { TurnEnd } from '../../session/live'
import { firstMessage } from '../../session/uploads'
import type { AgentTool, ToolAnswer } from '../../tools/server'
import type { AgentMessage, Mode, SessionBrief } from '../mode'
import { greenfieldDiscussIntroduction } from './brief'
import {
  checkMergedQuestions,
  readEveryAgentQuestions,
  unmergedQuestions,
  type AskedQuestion,
  type MergedDraft,
  type MergedQuestion
} from './questions'
import { secretaryBrief, SUBMIT_QUESTIONS_TOOL } from './secretary-brief'

/** The questions that wait for the user, after a round of questions. */
export interface QuestionsForUser {
  questions: MergedQuestion[]
  /** Why nobody merged them, when the secretary could not: the user reads it. */
  problem?: string
}

/**
 * Where the round of questions is:
 * - `asking`: the agents read the goal and write their questions;
 * - `merging`: the secretary merges the questions that ask the same;
 * - `answering`: the questions wait for the user.
 */
type Phase = 'asking' | 'merging' | 'answering'

/**
 * Greenfield Discuss: in a project that starts from an empty folder, the
 * agents talk a goal over, and the session ends with a plan.
 *
 * For now it runs the first part of a round of questions. Every agent is
 * told who it is and who the others are, and gets the goal with what came
 * with it, all at once. When all have answered, the app reads their
 * questions; the secretary, when the session has one, merges those that ask
 * the same and hands the list in. The list then waits for the user.
 */
export class GreenfieldDiscuss implements Mode {
  /** The agents read the project and change none of its files. */
  readonly fence: ModeFence = { projectAccess: 'read-only' }

  private phase: Phase = 'asking'
  /** The goal of the user, as the session started with it. */
  private goal = ''
  /** The questions of the round, as the agents asked them. */
  private asked: AskedQuestion[] = []
  private waiting?: QuestionsForUser

  /** `secretary` is the name of the secretary, when the session has one. */
  constructor(private readonly secretary?: string) {}

  /** The questions that wait for the user; undefined while there are none. */
  questionsForUser(): QuestionsForUser | undefined {
    return this.waiting
  }

  toolsFor(agent: string): AgentTool[] {
    if (agent !== this.secretary) return []
    return [
      {
        name: SUBMIT_QUESTIONS_TOOL,
        title: 'Hand in the merged questions',
        description:
          'Hands the merged questions in, for the user to answer. Give the whole list at once. Every id of the questions you were given must be in exactly one item. The call is refused, with what to fix, when an id is missing, is there twice, or is not one you were given.',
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
    this.goal = brief.goal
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
    if (this.asked.length === 0) return []
    if (this.secretary === undefined) {
      this.waitForUser(unmergedQuestions(this.asked))
      return []
    }
    this.phase = 'merging'
    return [
      { agent: this.secretary, text: secretaryBrief(this.asked, this.goal, RULES_TOOL.server) }
    ]
  }

  /** A call of the secretary's tool: takes the list when it holds every question once. */
  private takeMergedQuestions(input: Record<string, unknown>): ToolAnswer {
    if (this.phase !== 'merging') {
      return { text: 'There are no questions to merge now.', failed: true }
    }
    const drafts = readMergedDrafts(input.questions)
    if (drafts === undefined) {
      return {
        text: 'Give "questions": a list of items, each with "text" (a string) and "sources" (a list of ids).',
        failed: true
      }
    }
    const checked = checkMergedQuestions(this.asked, drafts)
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
    this.waiting = { questions, ...(problem === undefined ? {} : { problem }) }
  }
}

/** The items of a call, when they have the shape the tool asks for. */
function readMergedDrafts(value: unknown): MergedDraft[] | undefined {
  if (!Array.isArray(value)) return undefined
  const drafts: MergedDraft[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null) return undefined
    const { text, sources } = item as Record<string, unknown>
    if (typeof text !== 'string' || !Array.isArray(sources)) return undefined
    if (!sources.every((source) => typeof source === 'string')) return undefined
    drafts.push({ text, sources: sources as string[] })
  }
  return drafts
}
