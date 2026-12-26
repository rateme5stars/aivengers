import type { AnswerChange } from '../../shared/api'
import {
  isQnaMode,
  type AgentExpectation,
  type AgentMessage,
  type Mode,
  type QnaMode,
  type SessionBrief
} from '../modes/mode'
import type { LiveSession, TurnEnd } from '../session/live'

/**
 * Leads a session that runs: all that is said to an agent goes through it.
 * It is given the session on the side of the CLIs, takes each agent from it
 * by name, and talks to the agent. What a CLI asks the user, and the user's
 * answer, do not come here: they go through the LiveSession itself.
 *
 * What is said, to whom and when, the mode decides: the orchestrator asks the
 * mode when the session starts, when one agent ends its turn, and when no
 * agent is in a turn any more, and sends what the mode answers. It also
 * passes on what the user does, and what the mode says changed: what an
 * agent hands in with a tool of the app reaches the mode first, and the mode
 * tells the orchestrator, so that every event of the session goes through it.
 *
 * A message of the mode may say what the agent owes by the end of its turn.
 * When the turn ends well without it, the orchestrator reminds the agent
 * once before it tells the mode: whether the agent did, the mode answers.
 *
 * It follows every turn it starts. What an agent wrote it keeps no copy of:
 * it reads it from the LiveSession.
 */
export class Orchestrator {
  /** The agents that are in a turn now, by name. */
  private readonly agentsInTurn = new Set<string>()
  /**
   * What each agent in a turn owes by the end of it, when its message asked
   * for something, and whether the agent was reminded of it already.
   */
  private readonly owed = new Map<string, { expectation: AgentExpectation; reminded: boolean }>()
  private sessionClosed = false

  /**
   * `onModeChange` is called when what the window shows of the mode changed:
   * the mode tells the orchestrator, and the orchestrator tells the app.
   */
  constructor(
    private readonly live: LiveSession,
    private readonly mode: Mode,
    onModeChange: () => void = () => {}
  ) {
    mode.listenToChanges(() => {
      if (!this.sessionClosed) onModeChange()
    })
  }

  /** Whether any agent is in a turn now. */
  isAnyAgentInTurn(): boolean {
    return this.agentsInTurn.size > 0
  }

  /**
   * Starts the session: sends the messages the mode starts with. Returns
   * once the messages are on their way.
   */
  sendStartMessages(brief: SessionBrief): void {
    this.sendMessages(this.mode.messagesAtStart(brief))
  }

  /**
   * A message of the user to an agent: it answers in a turn of its own.
   * Returns once the message is on its way.
   */
  sendUserMessage(agent: string, text: string): void {
    this.startAgentTurn(agent, text)
  }

  /**
   * Sends messages the mode made for something the user did, when no method
   * here is for it: the mode of the session is asked by the one that knows it.
   */
  sendModeMessages(messages: AgentMessage[]): void {
    this.sendMessages(messages)
  }

  /** The names of the agents that are in a turn now. */
  listAgentsInTurn(): string[] {
    return [...this.agentsInTurn]
  }

  /** The mode, when it has rounds of questions. Throws when it has none. */
  private qnaMode(): QnaMode {
    if (!isQnaMode(this.mode)) throw new Error('This session has no rounds of questions.')
    return this.mode
  }

  /**
   * The user asked for the questions handed in so far to be gathered into one
   * list: the mode says what to send now. Agents that still work are not
   * waited for: the user chose to go on with what is there.
   */
  sendMergeRequest(): void {
    this.sendMessages(this.qnaMode().messagesAfterMergeRequest())
  }

  /** The user left questions to the secretary: the mode says what to send now. */
  sendDecideRequest(questions: number[], answers: string[]): void {
    this.sendMessages(this.qnaMode().messagesAfterDecideRequest(questions, answers))
  }

  /**
   * The answers of the user to the questions that wait: the mode says what to
   * send now. Throws when an agent is in a turn: it could not take a message.
   */
  sendUserAnswers(answers: string[]): void {
    if (this.isAnyAgentInTurn()) {
      throw new Error('Wait until every agent has ended its turn, then send the answers.')
    }
    this.sendMessages(this.qnaMode().messagesAfterUserAnswers(answers))
  }

  /**
   * The user hands in changes to the whiteboard: the mode says what to send
   * now. Throws when an agent is in a turn: it could not be told.
   */
  sendChangeRequest(changes: AnswerChange[]): void {
    this.refuseChangeDuringTurn()
    this.sendMessages(this.qnaMode().messagesAfterChangeRequest(changes))
  }

  /** The user has the changes that wait written as they are: the mode says what to send now. */
  sendSaveRequest(): void {
    this.refuseChangeDuringTurn()
    this.sendMessages(this.qnaMode().messagesAfterSaveRequest())
  }

  /** The user drops the changes that wait. */
  dropAnswerChanges(): void {
    this.qnaMode().dropAnswerChanges()
  }

  private refuseChangeDuringTurn(): void {
    if (this.isAnyAgentInTurn()) {
      throw new Error('Wait until every agent has ended its turn, then change the answers.')
    }
  }

  /** Stops the turn an agent is in. */
  stopAgentTurn(agent: string): Promise<void> {
    return this.live.agent(agent).stopTurn()
  }

  /** Ends the session: the CLI of every agent stops. */
  closeSession(): void {
    this.sessionClosed = true
    this.agentsInTurn.clear()
    this.owed.clear()
    this.live.stopAllClis()
  }

  /** All each agent wrote in its last turn, by the name of the agent, read from the LiveSession. */
  readLastReplyOfEveryAgent(): Map<string, string> {
    return new Map(
      this.live.listAgentNames().map((name) => [name, this.live.readLastTurnReply(name)])
    )
  }

  /**
   * Gives each agent of the messages a turn; they work at once, none waits
   * for another. A message of the mode that cannot go, such as to an agent
   * that still works on what the user sent it, is told to the mode as a turn
   * that failed: the mode never takes a message for sent that was not, and
   * the other messages still go.
   */
  private sendMessages(messages: AgentMessage[]): void {
    for (const { agent, text, expects } of messages) {
      try {
        this.startAgentTurn(agent, text)
        if (expects !== undefined) this.owed.set(agent, { expectation: expects, reminded: false })
      } catch (error) {
        const end: TurnEnd = {
          outcome: 'failed',
          error: error instanceof Error ? error.message : String(error)
        }
        this.sendMessages(this.mode.messagesAfterAgentTurn(agent, end, ''))
      }
    }
  }

  /**
   * Gives an agent a turn and follows it to its end. Throws when the message
   * cannot go: then no turn started, and nothing is followed.
   */
  private startAgentTurn(agent: string, text: string): void {
    const turn = this.live.agent(agent).sendMessage(text)
    this.agentsInTurn.add(agent)
    void turn.then((end) => this.handleAgentTurnEnd(agent, end))
  }

  /**
   * Reminds an agent, once, when its turn ended well without what its
   * message expected: it gets a turn more, and the mode is not told of the
   * one that ended. A turn that failed or was stopped is not reminded: the
   * agent did not forget, it could not. Returns whether it reminded.
   */
  private remindAgent(agent: string, end: TurnEnd): boolean {
    const owed = this.owed.get(agent)
    this.owed.delete(agent)
    if (owed === undefined || owed.reminded || end.outcome !== 'done') return false
    if (owed.expectation.hasAgentAnswered()) return false
    try {
      this.startAgentTurn(agent, owed.expectation.reminder)
    } catch {
      // A reminder that cannot go leaves the turn as it ended.
      return false
    }
    this.owed.set(agent, { expectation: owed.expectation, reminded: true })
    return true
  }

  /**
   * An agent ended its turn: asks the mode what to send now, and asks it
   * again when it is one of the agents that discuss and none of them is in
   * a turn any more. A closed session asks nothing.
   */
  private handleAgentTurnEnd(agent: string, end: TurnEnd): void {
    if (this.sessionClosed) return
    this.agentsInTurn.delete(agent)
    if (this.remindAgent(agent, end)) return
    const reply = this.live.readLastTurnReply(agent)
    this.sendMessages(this.mode.messagesAfterAgentTurn(agent, end, reply))
    // Only the agents that discuss count here: the secretary is not one of them.
    const members = this.live.listAgentNames()
    if (!members.includes(agent) || members.some((name) => this.agentsInTurn.has(name))) return
    this.sendMessages(this.mode.messagesAfterEveryAgentTurn(this.readLastReplyOfEveryAgent()))
  }
}
