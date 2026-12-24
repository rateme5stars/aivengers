import type { AnsweredQuestion, WhiteboardView } from '../../shared/api'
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
            : `Answer: ${one.answer.trim()}`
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
