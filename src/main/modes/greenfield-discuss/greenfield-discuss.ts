import type {
  AgentSignal,
  AnswerChange,
  AnswerConflict,
  AnswerReview,
  QnaState,
  QuestionLimits,
  QuestionsList,
  SecretaryDecision
} from '../../../shared/api'
import { RULES_TOOL } from '../../fence/explain'
import type { ModeFence } from '../../fence/rules'
import type { TurnEnd } from '../../session/live'
import { firstMessage } from '../../session/uploads'
import type { AgentTool, ToolAnswer } from '../../tools/server'
import { READ_WHITEBOARD_TOOL, whiteboardTool, type Whiteboard } from '../../whiteboard/whiteboard'
import type { AgentExpectation, AgentMessage, QnaMode, SessionBrief } from '../mode'
import { answersBrief, closingBrief, closingReminder, type QnaToolNames } from './answers-brief'
import { greenfieldDiscussIntroduction } from './brief'
import {
  changeBrief,
  changeReminder,
  NO_CONFLICTS_TOOL,
  RAISE_CONFLICTS_TOOL,
  reviewBrief,
  reviewReminder,
  type ChangedAnswer
} from './change-brief'
import { decideBrief, SUBMIT_DECISIONS_TOOL } from './decide-brief'
import {
  checkMergedQuestions,
  numberQuestions,
  sortByAgentCount,
  unmergedQuestions,
  type AskedQuestion,
  type MergedDraft,
  type MergedQuestion
} from './questions'
import { askReminder, decideReminder, mergeReminder } from './reminders'
import { MAX_SUGGESTED_ANSWERS, secretaryBrief, SUBMIT_QUESTIONS_TOOL } from './secretary-brief'

/** The tool an agent hands its questions for the user in with. */
export const ASK_QUESTIONS_TOOL = 'ask_questions'
/** The tool an agent says with that it has no question in this round. */
export const NO_QUESTIONS_TOOL = 'no_questions'

/** What a Greenfield Discuss is made with. */
export interface GreenfieldDiscussSetting {
  /** The agents that discuss, by name, in the order of the session. */
  agents: string[]
  /** The whiteboard of the session: it has the goal, and takes the answers of the user. */
  whiteboard: Whiteboard
  /** The name of the secretary, when the session has one. */
  secretary?: string
  /** The files the user gave every agent, each by its whole path: the secretary reads them to decide. */
  sharedFiles?: string[]
  /** The limits the user set on the questions; none when left out. */
  limits?: QuestionLimits
  /** Where the questions were when a kept session was closed, to go on from there. */
  kept?: QnaState
}

/** The kinds of things an agent hands in with a tool; one of each is held for a turn. */
type HeldKind = 'read' | 'signal' | 'merge' | 'decide' | 'review'

/**
 * Greenfield Discuss: in a project that starts from an empty folder, the
 * agents talk a goal over, and the session ends with a plan.
 *
 * For now it runs the rounds of questions. Every agent is told who it is and
 * who the others are, and gets the goal with what came with it, all at once.
 *
 * An agent says nothing to the app by what it writes: it hands its questions
 * in with a tool, or says with another that it has none. What each agent
 * last handed in for the round is kept in a table; an agent that handed in
 * nothing has no place in it, whether it works still, failed, or did not do
 * as told. From the second round on, an agent hands nothing in before it
 * read the answers on the whiteboard.
 *
 * Nothing goes on by itself. The user sees the table, and asks for the
 * questions in it to be gathered: the secretary, when the session has one,
 * merges those that ask the same and hands the list in. The user can talk to
 * an agent so that it hands its questions in again, and gather again. The
 * user can leave questions of the list to the secretary: it decides them in
 * one turn, the user sees each decision and can change it, and a decision
 * sent as it was is marked as the secretary's on the whiteboard. The
 * answers of the user go on the whiteboard, word for word; the table is
 * emptied, and every agent is told to read them and to ask what is still
 * open: the next round. When the user set a number of rounds, the answers of
 * the last one close the questions: the agents read them, ask nothing more,
 * and are told to state what is still open in the plan. The questions are
 * over too when every agent says it has none left. When the user set
 * how many questions an agent asks in a round, a list with more is refused.
 *
 * Each message that asks for a call says so to the orchestrator: an agent
 * whose turn ends without the call is reminded once.
 *
 * What an agent hands in with a tool is checked at once, and answered with
 * taken or refused. It counts only when the turn of the agent is over:
 * until then nothing shows, and nothing can be done with it.
 */
export class GreenfieldDiscuss implements QnaMode {
  /** The agents read the project and change none of its files. */
  readonly fence: ModeFence = { projectAccess: 'read-only' }

  /** The number of the round of questions that runs, from 1. */
  private round: number
  /** What each agent last handed in for the round, by its name. */
  private readonly signals = new Map<string, AgentSignal>()
  /** The agents that read the whiteboard in this round. */
  private readonly readBy = new Set<string>()
  /** The agents that read the whiteboard since the user last changed an answer on it. */
  private rereadBy = new Set<string>()
  /**
   * What each agent handed in with a tool during the turn it is in, by kind.
   * Nothing an agent does counts before its turn is over: until then the user
   * could not send it anything. A later call of the same kind takes the place
   * of the earlier one.
   */
  private held = new Map<string, Map<HeldKind, () => void>>()
  /**
   * The changes of the user to the whiteboard that are not written yet.
   * `cleared` is set when the secretary said they conflict with nothing:
   * they are written when its turn ends.
   */
  private review: (AnswerReview & { cleared?: true; again?: true }) | undefined
  /** Whether the secretary merges now. */
  private merging = false
  /** The questions the secretary was last given, each with its id. */
  private asked: AskedQuestion[] = []
  /** The questions that wait for the user. */
  private list?: {
    questions: MergedQuestion[]
    problem?: string
    draftAnswers?: string[]
    /** What the secretary decided, by the place of the question. */
    decisions: Map<number, SecretaryDecision>
    /** The questions the secretary decides now, by their place. */
    deciding?: number[]
    decideProblem?: string
  }
  private readonly sharedFiles: string[]
  private readonly limits: QuestionLimits
  private readonly agents: string[]
  private readonly whiteboard: Whiteboard
  private readonly secretary?: string
  private tellChange: () => void = () => {}

  constructor(setting: GreenfieldDiscussSetting) {
    this.agents = [...setting.agents]
    this.whiteboard = setting.whiteboard
    this.secretary = setting.secretary
    this.sharedFiles = [...(setting.sharedFiles ?? [])]
    this.limits = { ...setting.limits }
    // A kept session that opens again goes on after the rounds it answered,
    // with what the agents had handed in and what waited for the user.
    this.round = this.whiteboard.readAnsweredRounds().length + 1
    const kept = setting.kept
    if (kept !== undefined && kept.round === this.round) {
      for (const [agent, signal] of Object.entries(kept.signals)) this.signals.set(agent, signal)
      for (const agent of kept.readBy) this.readBy.add(agent)
      if (kept.review !== undefined) {
        this.review = { ...kept.review, changes: kept.review.changes.map((one) => ({ ...one })) }
      }
      if (kept.list !== undefined) {
        this.list = {
          // The ids they stood for are not needed any more: who asked is known.
          questions: kept.list.questions.map((question) => ({ ...question, sources: [] })),
          ...(kept.list.problem === undefined ? {} : { problem: kept.list.problem }),
          ...(kept.list.draftAnswers === undefined
            ? {}
            : { draftAnswers: [...kept.list.draftAnswers] }),
          decisions: new Map(
            Object.entries(kept.list.decisions ?? {}).map(([place, one]) => [
              Number(place),
              { ...one }
            ])
          ),
          ...(kept.list.decideProblem === undefined
            ? {}
            : { decideProblem: kept.list.decideProblem })
        }
      }
    }
  }

  listenToChanges(listener: () => void): void {
    this.tellChange = listener
  }

  qnaState(): QnaState {
    const list: QuestionsList | undefined =
      this.list === undefined
        ? undefined
        : {
            questions: this.list.questions.map(({ text, askedBy, suggestedAnswers }) => ({
              text,
              askedBy,
              ...(suggestedAnswers === undefined ? {} : { suggestedAnswers })
            })),
            ...(this.list.problem === undefined ? {} : { problem: this.list.problem }),
            ...(this.list.draftAnswers === undefined
              ? {}
              : { draftAnswers: [...this.list.draftAnswers] }),
            ...(this.list.decisions.size === 0
              ? {}
              : { decisions: Object.fromEntries(this.list.decisions) }),
            ...(this.list.deciding === undefined ? {} : { deciding: [...this.list.deciding] }),
            ...(this.list.decideProblem === undefined
              ? {}
              : { decideProblem: this.list.decideProblem })
          }
    const review: AnswerReview | undefined =
      this.review === undefined
        ? undefined
        : {
            changes: this.review.changes.map((one) => ({ ...one })),
            reviewing: this.review.reviewing,
            ...(this.review.conflicts === undefined
              ? {}
              : { conflicts: this.review.conflicts.map((one) => ({ ...one })) }),
            ...(this.review.problem === undefined ? {} : { problem: this.review.problem })
          }
    return {
      round: this.round,
      // In the order of the session.
      signals: Object.fromEntries(
        this.agents.flatMap((agent) => {
          const signal = this.signals.get(agent)
          return signal === undefined ? [] : [[agent, signal]]
        })
      ),
      readBy: this.agents.filter((agent) => this.readBy.has(agent)),
      merging: this.merging,
      ...(this.isClosed()
        ? { closed: 'rounds' as const }
        : this.agents.every((agent) => this.signals.get(agent)?.kind === 'none')
          ? { closed: 'no-questions' as const }
          : {}),
      ...(review === undefined ? {} : { review }),
      ...(list === undefined ? {} : { list })
    }
  }

  /**
   * An agent that discusses reads the whiteboard, and hands its questions in
   * or says it has none; the secretary hands the merged questions in.
   */
  toolsFor(agent: string): AgentTool[] {
    // Everyone reads the whiteboard, the secretary too: what it decides follows it.
    const board = whiteboardTool(this.whiteboard)
    if (agent === this.secretary) {
      return [
        {
          ...board,
          call: (input) => {
            this.rereadBy.add(agent)
            return board.call(input)
          }
        },
        this.submitQuestionsTool(),
        this.submitDecisionsTool(),
        this.raiseConflictsTool(),
        this.noConflictsTool()
      ]
    }
    return [
      {
        ...board,
        call: (input) => {
          this.rereadBy.add(agent)
          // Who read the answers of the round is told of the agents that discuss only.
          this.holdUntilTurnEnd(agent, 'read', () => this.readBy.add(agent))
          return board.call(input)
        }
      },
      {
        name: ASK_QUESTIONS_TOOL,
        title: 'Hand in your questions for the user',
        description:
          'Hands your questions for the user in, for this round. It is the only way a question of yours reaches the user: what you write in your reply is not read as a question. Give every question at once; a later call in the same round takes the place of the earlier one.',
        inputSchema: {
          type: 'object',
          properties: {
            questions: {
              type: 'array',
              items: { type: 'string' },
              description: 'Your questions, each a single concise question on one line.'
            }
          },
          required: ['questions']
        },
        call: (input) => this.takeAgentQuestions(agent, input)
      },
      {
        name: NO_QUESTIONS_TOOL,
        title: 'Say that you have no question',
        description:
          'Says that you have no question for the user in this round. It is the only way to say so: without it, or without your questions handed in, the app takes it that you did not answer. You can still ask in a later round.',
        inputSchema: { type: 'object', properties: {} },
        call: () => this.takeNoQuestions(agent)
      }
    ]
  }

  messagesAtStart(brief: SessionBrief): AgentMessage[] {
    return brief.agents.map((agent) => ({
      agent: agent.name,
      text: firstMessage(
        greenfieldDiscussIntroduction(agent, brief, this.toolNames(), this.limits),
        {
          shared: brief.sharedFiles ?? [],
          context: agent.privateContext ?? '',
          own: agent.privateFiles ?? []
        }
      ),
      expects: this.expectQuestions(agent.name)
    }))
  }

  /** The secretary that ends its turn without handing the list in leaves the questions unmerged. */
  messagesAfterAgentTurn(agent: string, end: TurnEnd): AgentMessage[] {
    // Its turn is over, however it ended: what it handed in counts now.
    if (this.applyHeld(agent)) this.tellChange()
    if (agent !== this.secretary) return []
    if (this.review?.reviewing) {
      this.review.reviewing = false
      if (this.review.cleared) return this.writeChanges()
      if (this.review.conflicts === undefined) {
        this.review.problem =
          end.outcome === 'failed'
            ? `The secretary could not check the changes: ${end.error}`
            : end.outcome === 'stopped'
              ? 'The secretary was stopped before it checked the changes.'
              : 'The secretary ended its turn without saying whether the changes conflict.'
      }
      this.tellChange()
      return []
    }
    if (this.list?.deciding !== undefined) {
      delete this.list.deciding
      this.list.decideProblem =
        end.outcome === 'failed'
          ? `The secretary could not decide: ${end.error}`
          : end.outcome === 'stopped'
            ? 'The secretary was stopped before it decided.'
            : 'The secretary ended its turn without handing in its decisions.'
      this.tellChange()
      return []
    }
    if (!this.merging) return []
    const why =
      end.outcome === 'failed'
        ? `The secretary could not merge the questions: ${end.error}`
        : end.outcome === 'stopped'
          ? 'The secretary was stopped before it merged the questions.'
          : 'The secretary ended its turn without handing in the merged questions.'
    this.waitForUser(unmergedQuestions(this.asked), why)
    return []
  }

  /** Nothing goes on by itself when the agents ended their turns: the user gathers the questions. */
  messagesAfterEveryAgentTurn(): AgentMessage[] {
    return []
  }

  /**
   * The user gathers the questions handed in so far: the secretary merges
   * them, or without one they wait as they are. Agents that handed in
   * nothing are left out; a list that waited is replaced.
   */
  messagesAfterMergeRequest(): AgentMessage[] {
    if (this.merging) throw new Error('The secretary is merging the questions now.')
    if (this.list?.deciding !== undefined) {
      throw new Error('The secretary is deciding questions now.')
    }
    if (this.review !== undefined) {
      throw new Error('Changes to the whiteboard wait: save or drop them first.')
    }
    const asked = this.agents.flatMap((agent) => {
      const signal = this.signals.get(agent)
      return signal?.kind === 'asked' ? numberQuestions(agent, signal.questions) : []
    })
    if (asked.length === 0) throw new Error('No agent has handed in a question in this round.')
    this.asked = asked
    if (this.secretary === undefined) {
      this.waitForUser(unmergedQuestions(asked))
      return []
    }
    this.list = undefined
    this.merging = true
    this.tellChange()
    return [
      {
        agent: this.secretary,
        text: secretaryBrief(asked, this.whiteboard.readGoal(), RULES_TOOL.server),
        expects: {
          hasAgentAnswered: () => !this.merging || this.hasHeld(this.secretary!, 'merge'),
          reminder: mergeReminder(RULES_TOOL.server)
        }
      }
    ]
  }

  /**
   * The user leaves questions of the list to the secretary: it gets them all
   * in one message, with the whiteboard and the files every agent was given.
   */
  messagesAfterDecideRequest(places: number[], answers: string[]): AgentMessage[] {
    if (this.secretary === undefined) throw new Error('This session has no secretary to decide.')
    if (this.list === undefined) throw new Error('No question waits for an answer now.')
    if (this.list.deciding !== undefined) {
      throw new Error('The secretary is deciding questions now.')
    }
    const { questions } = this.list
    const chosen = [...new Set(places)].sort((one, other) => one - other)
    if (chosen.length === 0)
      throw new Error('Choose at least one question to leave to the secretary.')
    if (
      chosen.some((place) => !Number.isInteger(place) || place < 0 || place >= questions.length)
    ) {
      throw new Error('A question left to the secretary is not in the list.')
    }
    if (answers.length !== questions.length) {
      throw new Error(
        `There are ${questions.length} questions and ${answers.length} answers: give one answer for each question.`
      )
    }
    // What the user wrote so far is kept, and the secretary reads it.
    this.list.draftAnswers = [...answers]
    this.list.deciding = chosen
    delete this.list.decideProblem
    this.tellChange()
    const answeredSoFar = questions.flatMap((question, place) =>
      chosen.includes(place) || answers[place].trim() === ''
        ? []
        : ['', `Q${place + 1}. ${question.text}`, `Answer: ${answers[place].trim()}`]
    )
    return [
      {
        agent: this.secretary,
        text: decideBrief(
          chosen.map((place) => ({ number: place + 1, text: questions[place].text })),
          [
            this.whiteboard.readAsText(),
            ...(answeredSoFar.length === 0
              ? []
              : [
                  '',
                  `### Round ${this.round} (answered by the user so far, not sent yet)`,
                  ...answeredSoFar
                ])
          ].join('\n'),
          this.sharedFiles,
          RULES_TOOL.server
        ),
        expects: {
          hasAgentAnswered: () =>
            this.list?.deciding === undefined || this.hasHeld(this.secretary!, 'decide'),
          reminder: decideReminder(RULES_TOOL.server)
        }
      }
    ]
  }

  /**
   * The user hands in changes to answers that are on the whiteboard. Nothing
   * is written yet: the secretary checks them for conflicts first. They take
   * the place of changes that waited. A session without a secretary writes
   * them at once.
   */
  messagesAfterChangeRequest(changes: AnswerChange[]): AgentMessage[] {
    if (this.list !== undefined || this.merging) {
      throw new Error(
        'Questions wait for your answers: send them first, then change the whiteboard.'
      )
    }
    if (this.review?.reviewing) throw new Error('The secretary is checking the changes now.')
    if (changes.length === 0) throw new Error('Nothing is changed.')
    // Throws when a change cannot be written.
    const after = this.whiteboard.previewChanges(changes)
    const again = this.review !== undefined
    const review: NonNullable<typeof this.review> = {
      changes: changes.map((one) => ({ ...one, answer: one.answer.trim() })),
      reviewing: true,
      ...(again ? { again: true as const } : {})
    }
    this.review = review
    if (this.secretary === undefined) {
      review.reviewing = false
      return this.writeChanges()
    }
    this.tellChange()
    return [
      {
        agent: this.secretary,
        text: reviewBrief(this.describeChanges(review.changes), after, again, RULES_TOOL.server),
        expects: {
          // It said what it found, or these changes are no longer the ones that wait.
          hasAgentAnswered: () => this.review !== review || this.hasHeld(this.secretary!, 'review'),
          reminder: reviewReminder(RULES_TOOL.server)
        }
      }
    ]
  }

  /** The user has the changes that wait written as they are, whatever the secretary said. */
  messagesAfterSaveRequest(): AgentMessage[] {
    if (this.review === undefined) throw new Error('No change to the whiteboard waits.')
    if (this.review.reviewing) throw new Error('The secretary is checking the changes now.')
    return this.writeChanges()
  }

  /** The user drops the changes that wait: the whiteboard stays as it is. */
  dropAnswerChanges(): void {
    if (this.review === undefined) throw new Error('No change to the whiteboard waits.')
    if (this.review.reviewing) throw new Error('The secretary is checking the changes now.')
    this.review = undefined
    this.tellChange()
  }

  /** The changes with the words of their questions, numbered as on the whiteboard. */
  private describeChanges(changes: AnswerChange[]): ChangedAnswer[] {
    const rounds = this.whiteboard.readAnsweredRounds()
    return changes.map((change) => {
      const one = rounds[change.round][change.question]
      return {
        round: change.round + 1,
        number: change.question + 1,
        question: one.question,
        before: one.answer.trim(),
        now: change.answer.trim()
      }
    })
  }

  /**
   * Writes the changes that wait on the whiteboard, and tells every agent
   * that discusses to read it again. No round of questions opens.
   */
  private writeChanges(): AgentMessage[] {
    const changes = this.review!.changes
    const described = this.describeChanges(changes)
    for (const change of changes) {
      this.whiteboard.changeAnswer(change.round, change.question, change.answer)
    }
    this.review = undefined
    // Each set of changes is read anew: who read the one before has not read this one.
    const reread = new Set<string>()
    this.rereadBy = reread
    this.tellChange()
    const text = changeBrief(described, this.toolNames())
    return this.agents.map((agent) => ({
      agent,
      text,
      expects: {
        // Later changes ask anew, with their own message.
        hasAgentAnswered: () => this.rereadBy !== reread || reread.has(agent),
        reminder: changeReminder(this.toolNames())
      }
    }))
  }

  /** What the user wrote so far, kept with the questions. */
  keepDraftAnswers(answers: string[]): void {
    if (this.list === undefined) return
    this.list.draftAnswers = [...answers]
    this.tellChange()
  }

  /**
   * The user answered: the app writes each question with its answer on the
   * whiteboard, empties the table, and tells every agent to read the answers.
   * The next round starts.
   */
  messagesAfterUserAnswers(answers: string[]): AgentMessage[] {
    if (this.list === undefined) throw new Error('No question waits for an answer now.')
    if (this.list.deciding !== undefined) {
      throw new Error('Wait until the secretary has decided, then send the answers.')
    }
    const { questions, decisions } = this.list
    if (answers.length !== questions.length) {
      throw new Error(
        `There are ${questions.length} questions and ${answers.length} answers: give one answer for each question.`
      )
    }
    // No question goes on the whiteboard without an answer: the user answers it, or leaves it to the secretary.
    const empty = answers.findIndex((answer) => answer.trim() === '')
    if (empty >= 0) {
      throw new Error(
        this.secretary === undefined
          ? `Question ${empty + 1} has no answer: answer every question, then send.`
          : `Question ${empty + 1} has no answer: answer it or let the secretary decide it, then send.`
      )
    }
    const round = this.whiteboard.writeAnsweredQuestions(
      questions.map((question, index) => ({
        question: question.text,
        askedBy: question.askedBy,
        answer: answers[index],
        // A decision the user changed is the user's own answer.
        ...(answers[index].trim() === decisions.get(index)?.answer
          ? { decidedBySecretary: true as const }
          : {})
      }))
    )
    this.list = undefined
    this.asked = []
    this.signals.clear()
    this.readBy.clear()
    this.merging = false
    this.round = round + 1
    this.tellChange()
    // After the last round the session allows, the agents ask nothing more.
    const text = this.isClosed()
      ? closingBrief(round, this.toolNames())
      : answersBrief(round, this.toolNames(), this.limits)
    // After the last round the agents owe no question: they owe reading the answers.
    return this.agents.map((agent) => ({
      agent,
      text,
      expects: this.isClosed()
        ? {
            hasAgentAnswered: () => this.readBy.has(agent) || this.hasHeld(agent, 'read'),
            reminder: closingReminder(round, this.toolNames())
          }
        : this.expectQuestions(agent)
    }))
  }

  /**
   * What an agent that discusses owes in the round that runs: its questions,
   * or that it has none. Once the round is over, nothing is owed for it.
   */
  private expectQuestions(agent: string): AgentExpectation {
    const round = this.round
    return {
      hasAgentAnswered: () =>
        this.round !== round || this.signals.has(agent) || this.hasHeld(agent, 'signal'),
      reminder: askReminder(round, this.toolNames())
    }
  }

  /** Keeps what an agent handed in until its turn is over; a later one of the kind replaces it. */
  private holdUntilTurnEnd(agent: string, kind: HeldKind, apply: () => void): void {
    const own = this.held.get(agent) ?? new Map<HeldKind, () => void>()
    own.set(kind, apply)
    this.held.set(agent, own)
  }

  /** Whether the agent handed in something of this kind in the turn it is in. */
  private hasHeld(agent: string, kind: HeldKind): boolean {
    return this.held.get(agent)?.has(kind) === true
  }

  /** Makes what the agent handed in count, in the order it came; says whether there was any. */
  private applyHeld(agent: string): boolean {
    const own = this.held.get(agent)
    if (own === undefined) return false
    this.held.delete(agent)
    for (const apply of own.values()) apply()
    return true
  }

  /** Whether the user answered the last round the session allows. */
  private isClosed(): boolean {
    return this.limits.maxRounds !== undefined && this.round > this.limits.maxRounds
  }

  private toolNames(): QnaToolNames {
    return {
      server: RULES_TOOL.server,
      read: READ_WHITEBOARD_TOOL,
      ask: ASK_QUESTIONS_TOOL,
      none: NO_QUESTIONS_TOOL
    }
  }

  /** Why an agent cannot hand anything in yet; undefined when it can. */
  private refusalBeforeReading(agent: string): ToolAnswer | undefined {
    if (this.isClosed()) {
      return {
        text: 'The questions are closed: the user answered the last round. What is still open, you state in the plan.',
        failed: true
      }
    }
    if (this.round === 1 || this.readBy.has(agent) || this.hasHeld(agent, 'read')) return undefined
    return {
      text: `Read the answers of the user first: call the \`${READ_WHITEBOARD_TOOL}\` tool, then call this one again.`,
      failed: true
    }
  }

  /** A call of an agent's tool to ask: its questions take the place of what it handed in before. */
  private takeAgentQuestions(agent: string, input: Record<string, unknown>): ToolAnswer {
    const refusal = this.refusalBeforeReading(agent)
    if (refusal !== undefined) return refusal
    const given = input.questions
    if (!isListOfStrings(given)) {
      return { text: 'Give "questions": a list of strings, one question each.', failed: true }
    }
    // One question on one line each, whatever the agent put around it.
    const questions = given.map((question) => question.replace(/\s+/g, ' ').trim())
    if (questions.some((question) => question === '')) {
      return { text: 'A question is empty. Give each question its words.', failed: true }
    }
    if (questions.length === 0) {
      return {
        text: `The list is empty. If you have no question, call the \`${NO_QUESTIONS_TOOL}\` tool instead.`,
        failed: true
      }
    }
    const max = this.limits.maxQuestions
    if (max !== undefined && questions.length > max) {
      return {
        text: `You handed in ${questions.length} questions; the limit is ${max} in a round. Choose the ${max === 1 ? 'one whose answer' : `${max} whose answers`} would change the product most and call again. Nothing was taken.`,
        failed: true
      }
    }
    const again = this.signals.has(agent) || this.hasHeld(agent, 'signal')
    this.holdUntilTurnEnd(agent, 'signal', () =>
      this.signals.set(agent, { kind: 'asked', questions })
    )
    const count = questions.length === 1 ? '1 question' : `${questions.length} questions`
    return {
      text: `Taken: ${count} for the user, in round ${this.round}.${again ? ' They take the place of what you handed in before in this round.' : ''} The answers come in a later message.`
    }
  }

  /** A call of an agent's tool to say it has no question in this round. */
  private takeNoQuestions(agent: string): ToolAnswer {
    const refusal = this.refusalBeforeReading(agent)
    if (refusal !== undefined) return refusal
    this.holdUntilTurnEnd(agent, 'signal', () => this.signals.set(agent, { kind: 'none' }))
    return { text: `Noted: you have no question in round ${this.round}.` }
  }

  private submitQuestionsTool(): AgentTool {
    return {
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
  }

  private raiseConflictsTool(): AgentTool {
    return {
      name: RAISE_CONFLICTS_TOOL,
      title: 'Name the conflicts of the changes',
      description:
        'Names every answer that cannot hold beside another once the changes of the user are written, all at once. The call is refused, with what to fix, when an item names a question that is not on the whiteboard, names one twice, or has an empty field, and when the list is empty: without a conflict, call no_conflicts.',
      inputSchema: {
        type: 'object',
        properties: {
          conflicts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                round: { type: 'integer', description: 'The round of the answer to change.' },
                question: {
                  type: 'integer',
                  description: 'The number of its question in that round, as on the whiteboard.'
                },
                conflicts_with: {
                  type: 'string',
                  description:
                    'The answer it conflicts with: its round, its question, and its words.'
                },
                reason: {
                  type: 'string',
                  description: 'Why both cannot hold, in one sentence, for the user.'
                },
                proposed_answer: {
                  type: 'string',
                  description: 'The new text you propose for the answer to change.'
                }
              },
              required: ['round', 'question', 'conflicts_with', 'reason', 'proposed_answer']
            }
          }
        },
        required: ['conflicts']
      },
      call: (input) => this.takeConflicts(input)
    }
  }

  private noConflictsTool(): AgentTool {
    return {
      name: NO_CONFLICTS_TOOL,
      title: 'Say that the changes conflict with nothing',
      description:
        'Says that no answer conflicts with another once the changes of the user are written. The changes are then written, and the agents are told.',
      inputSchema: { type: 'object', properties: {} },
      call: () => {
        if (!this.review?.reviewing) {
          return { text: 'No change to the whiteboard is being checked now.', failed: true }
        }
        const review = this.review
        this.holdUntilTurnEnd(this.secretary!, 'review', () => {
          delete review.conflicts
          review.cleared = true
        })
        return { text: 'Taken: the changes will be written.' }
      }
    }
  }

  /** Takes the conflicts the secretary names, or refuses them with what to fix. */
  private takeConflicts(input: unknown): ToolAnswer {
    if (!this.review?.reviewing) {
      return { text: 'No change to the whiteboard is being checked now.', failed: true }
    }
    const given = (input as { conflicts?: unknown } | null)?.conflicts
    if (!Array.isArray(given)) {
      return { text: 'Give "conflicts": a list with one item for each conflict.', failed: true }
    }
    if (given.length === 0) {
      return {
        text: `The list is empty. If nothing conflicts, call \`${NO_CONFLICTS_TOOL}\` instead.`,
        failed: true
      }
    }
    const rounds = this.whiteboard.readAnsweredRounds()
    const conflicts: AnswerConflict[] = []
    const problems: string[] = []
    const seen = new Set<string>()
    given.forEach((item: unknown, index) => {
      const one = (item ?? {}) as Record<string, unknown>
      const where = `Item ${index + 1}`
      const round = one['round']
      const question = one['question']
      if (
        typeof round !== 'number' ||
        typeof question !== 'number' ||
        rounds[round - 1]?.[question - 1] === undefined
      ) {
        problems.push(`${where}: there is no round ${String(round)}, question ${String(question)}.`)
        return
      }
      const key = `${round}:${question}`
      if (seen.has(key)) {
        problems.push(`${where}: round ${round}, question ${question} is named twice.`)
        return
      }
      seen.add(key)
      const texts = ['conflicts_with', 'reason', 'proposed_answer'].map((field) => {
        const text = one[field]
        if (typeof text !== 'string' || text.trim() === '') {
          problems.push(`${where}: "${field}" is empty.`)
          return ''
        }
        return text.trim()
      })
      conflicts.push({
        round: round - 1,
        question: question - 1,
        conflictsWith: texts[0],
        reason: texts[1],
        proposedAnswer: texts[2]
      })
    })
    if (problems.length > 0) {
      return {
        text: ['Nothing was taken. Fix this and call again:', ...problems].join('\n'),
        failed: true
      }
    }
    const review = this.review
    this.holdUntilTurnEnd(this.secretary!, 'review', () => {
      delete review.cleared
      review.conflicts = conflicts
    })
    return { text: 'Taken: the user sees the conflicts.' }
  }

  private submitDecisionsTool(): AgentTool {
    return {
      name: SUBMIT_DECISIONS_TOOL,
      title: 'Hand in your decisions',
      description:
        'Hands in what you decided for the questions the user left to you. Give one item for each number you were given, all at once. The call is refused, with what to fix, when a number is missing, is there twice, or is not one you were given, or when a decision or a reason is empty.',
      inputSchema: {
        type: 'object',
        properties: {
          decisions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                question: { type: 'integer', description: 'The number of the question.' },
                decision: {
                  type: 'string',
                  description: 'What you decide: a complete answer in one or two sentences.'
                },
                reason: {
                  type: 'string',
                  description:
                    'Why you chose it, in one short sentence, for the user who reviews it.'
                }
              },
              required: ['question', 'decision', 'reason']
            }
          }
        },
        required: ['decisions']
      },
      call: (input) => this.takeDecisions(input)
    }
  }

  /** A call of the secretary's tool to decide: takes one decision for each question it was left. */
  private takeDecisions(input: Record<string, unknown>): ToolAnswer {
    const list = this.list
    if (list?.deciding === undefined) {
      return { text: 'There is no question to decide now.', failed: true }
    }
    const given = input.decisions
    if (
      !Array.isArray(given) ||
      !given.every(
        (one): one is { question: number; decision: string; reason: string } =>
          typeof one === 'object' &&
          one !== null &&
          Number.isInteger((one as { question?: unknown }).question) &&
          typeof (one as { decision?: unknown }).decision === 'string' &&
          typeof (one as { reason?: unknown }).reason === 'string'
      )
    ) {
      return {
        text: 'Give "decisions": a list of items, each with "question" (its number), "decision" (a string) and "reason" (a string).',
        failed: true
      }
    }
    const wanted = list.deciding.map((place) => place + 1)
    const problems: string[] = []
    for (const number of wanted) {
      const count = given.filter((one) => one.question === number).length
      if (count === 0) problems.push(`Question ${number} has no decision.`)
      if (count > 1) problems.push(`Question ${number} has ${count} decisions: give one.`)
    }
    for (const one of given) {
      if (!wanted.includes(one.question)) {
        problems.push(`Question ${one.question} was not left to you.`)
      } else if (one.decision.trim() === '') {
        problems.push(`The decision for question ${one.question} is empty.`)
      } else if (one.reason.trim() === '') {
        problems.push(`The reason for question ${one.question} is empty.`)
      }
    }
    if (problems.length > 0) {
      return {
        text: `The decisions are not taken. Fix this and call again:\n${[...new Set(problems)].map((problem) => `- ${problem}`).join('\n')}`,
        failed: true
      }
    }
    this.holdUntilTurnEnd(this.secretary!, 'decide', () => {
      // Each decision takes the place of what was written for its question: the user sees it there.
      const drafts = list.questions.map((_, place) => list.draftAnswers?.[place] ?? '')
      for (const one of given) {
        const answer = one.decision.trim()
        list.decisions.set(one.question - 1, { answer, reason: one.reason.trim() })
        drafts[one.question - 1] = answer
      }
      list.draftAnswers = drafts
      delete list.deciding
    })
    const count = given.length === 1 ? '1 decision' : `${given.length} decisions`
    return { text: `Taken: ${count}. The user sees them and can change them before sending.` }
  }

  /**
   * A call of the secretary's tool: takes the list when it holds every
   * question it was given once. Also while a list waits for the user: the
   * user may ask the secretary to merge the same questions another way.
   */
  private takeMergedQuestions(input: Record<string, unknown>): ToolAnswer {
    const again =
      !this.merging &&
      this.list !== undefined &&
      this.list.deciding === undefined &&
      this.asked.length > 0
    if (!this.merging && !again) {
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
    this.holdUntilTurnEnd(this.secretary!, 'merge', () => this.waitForUser(checked.merged))
    const count = checked.merged.length
    const taken = `Taken: ${count} ${count === 1 ? 'question' : 'questions'} for the user.`
    return {
      text: again
        ? `${taken} They take the place of the list the user had; what the user had written for it is gone.`
        : `${taken} Your work for this round is done.`
    }
  }

  private waitForUser(questions: MergedQuestion[], problem?: string): void {
    this.merging = false
    // The question most agents asked comes first: it is where the goal says least.
    this.list = {
      questions: sortByAgentCount(questions),
      ...(problem === undefined ? {} : { problem }),
      decisions: new Map()
    }
    this.tellChange()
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
