import type { AnswerChange, AnsweredQuestion, WhiteboardView } from '../../shared/api'
import type { AgentTool } from '../tools/server'

export type { AnsweredQuestion }

/** The tool an agent reads the whiteboard with. */
export const READ_WHITEBOARD_TOOL = 'read_whiteboard'

/**
 * The whiteboard of a session: what every agent can look at, whatever the
 * mode. The app writes on it; an agent reads it with a tool. For now it holds
 * the goal, and the questions the user answered, round by round. It keeps
 * nothing on disk itself: it says when it changed, and the app keeps it with
 * the session.
 */
export class Whiteboard {
  private readonly rounds: AnsweredQuestion[][]

  /**
   * @param goal What the user wants, as typed when the session started.
   * @param kept The rounds answered before, when a kept session opens again.
   * @param onChange Called after each thing written on it.
   */
  constructor(
    private readonly goal: string,
    kept: AnsweredQuestion[][] = [],
    private readonly onChange: () => void = () => {}
  ) {
    this.rounds = kept.map((round) => round.map((one) => ({ ...one, askedBy: [...one.askedBy] })))
  }

  readGoal(): string {
    return this.goal
  }

  /** Writes one round of questions with the answers of the user; returns the number of the round. */
  writeAnsweredQuestions(answered: AnsweredQuestion[]): number {
    this.rounds.push(answered.map((one) => ({ ...one, askedBy: [...one.askedBy] })))
    this.onChange()
    return this.rounds.length
  }

  /**
   * Changes an answer the user gave: `round` and `place` say which, from 0.
   * What the answer was is kept beside it. Returns the question as it is now.
   * Throws when there is no such question, or the answer is empty or the same.
   */
  changeAnswer(round: number, place: number, answer: string): AnsweredQuestion {
    const one = this.rounds[round]?.[place]
    if (one === undefined) throw new Error('This question is not on the whiteboard.')
    const now = answer.trim()
    if (now === '') throw new Error('The answer is empty: write the new answer.')
    if (now === one.answer.trim()) throw new Error('The answer is the same as before.')
    one.before = one.answer.trim()
    one.answer = now
    one.changedByUser = true
    // It is the user's own answer now, whoever decided the one before.
    delete one.decidedBySecretary
    this.onChange()
    return { ...one, askedBy: [...one.askedBy] }
  }

  /**
   * The whiteboard as an agent would read it once the given changes are
   * written, without writing them. Throws as `changeAnswer` does, and when
   * two changes are for one question.
   */
  previewChanges(changes: AnswerChange[]): string {
    const seen = new Set<string>()
    for (const change of changes) {
      const key = `${change.round}:${change.question}`
      if (seen.has(key)) throw new Error('Two changes are for the same question.')
      seen.add(key)
    }
    const copy = new Whiteboard(this.goal, this.readAnsweredRounds())
    for (const change of changes) copy.changeAnswer(change.round, change.question, change.answer)
    return copy.readAsText()
  }

  /** The rounds of answered questions, the first round first. */
  readAnsweredRounds(): AnsweredQuestion[][] {
    return this.rounds.map((round) => round.map((one) => ({ ...one, askedBy: [...one.askedBy] })))
  }

  /** What is on the whiteboard, for the window to show. */
  readAsView(): WhiteboardView {
    return { goal: this.goal, rounds: this.readAnsweredRounds() }
  }

  /** The whole whiteboard as text, as an agent reads it. */
  readAsText(): string {
    const lines = ['# Whiteboard', '', '## Goal', '', this.goal, '', '## Questions and answers']
    if (this.rounds.length === 0) lines.push('', 'The user has answered no question yet.')
    this.rounds.forEach((round, index) => {
      lines.push('', `### Round ${index + 1}`)
      round.forEach((one, number) => {
        lines.push(
          '',
          `Q${number + 1}. ${one.question}`,
          `Asked by: ${one.askedBy.join(', ')}`,
          one.answer.trim() === ''
            ? 'Answer: (the user gave no answer)'
            : one.decidedBySecretary
              ? `Answer (decided by the secretary, at the request of the user): ${one.answer.trim()}`
              : one.changedByUser
                ? `Answer (changed by the user): ${one.answer.trim()}`
                : `Answer: ${one.answer.trim()}`,
          ...(one.changedByUser && one.before !== undefined ? [`Before: ${one.before}`] : [])
        )
      })
    })
    return lines.join('\n')
  }
}

/** The tool that reads a whiteboard, for an agent. */
export function whiteboardTool(board: Whiteboard): AgentTool {
  return {
    name: READ_WHITEBOARD_TOOL,
    title: 'Read the whiteboard',
    description:
      'The whiteboard of the session, which every agent sees: the goal of the user, and every question the user answered, with the answer word for word. Call it when you are told the user answered, and whenever you need what was decided.',
    inputSchema: { type: 'object', properties: {} },
    call: () => ({ text: board.readAsText() })
  }
}
