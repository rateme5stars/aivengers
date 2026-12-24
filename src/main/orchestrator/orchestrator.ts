import type { AgentMessage, Mode, SessionBrief } from '../modes/mode'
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
 * passes on what the user does.
 *
 * It follows every turn it starts. What an agent wrote it keeps no copy of:
 * it reads it from the LiveSession.
 */
export class Orchestrator {
  /** The agents that are in a turn now, by name. */
  private readonly agentsInTurn = new Set<string>()
  private sessionClosed = false

  constructor(
    private readonly live: LiveSession,
    private readonly mode: Mode
  ) {}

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
   * The answers of the user to the questions that wait: the mode says what to
   * send now. Throws when an agent is in a turn: it could not take a message.
   */
  sendUserAnswers(answers: string[]): void {
    if (this.isAnyAgentInTurn()) {
      throw new Error('Wait until every agent has ended its turn, then send the answers.')
    }
    this.sendMessages(this.mode.messagesAfterUserAnswers(answers))
  }

  /** Stops the turn an agent is in. */
  stopAgentTurn(agent: string): Promise<void> {
    return this.live.agent(agent).stopTurn()
  }

  /** Ends the session: the CLI of every agent stops. */
  closeSession(): void {
    this.sessionClosed = true
    this.agentsInTurn.clear()
    this.live.stopAllClis()
  }

  /** All each agent wrote in its last turn, by the name of the agent, read from the LiveSession. */
  readLastReplyOfEveryAgent(): Map<string, string> {
    return new Map(
      this.live.listAgentNames().map((name) => [name, this.live.readLastTurnReply(name)])
    )
  }

  /** Gives each agent of the messages a turn; they work at once, none waits for another. */
  private sendMessages(messages: AgentMessage[]): void {
    for (const message of messages) this.startAgentTurn(message.agent, message.text)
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
   * An agent ended its turn: asks the mode what to send now, and asks it
   * again when it is one of the agents that discuss and none of them is in
   * a turn any more. A closed session asks nothing.
   */
  private handleAgentTurnEnd(agent: string, end: TurnEnd): void {
    if (this.sessionClosed) return
    this.agentsInTurn.delete(agent)
    const reply = this.live.readLastTurnReply(agent)
    this.sendMessages(this.mode.messagesAfterAgentTurn(agent, end, reply))
    // Only the agents that discuss count here: the secretary is not one of them.
    const members = this.live.listAgentNames()
    if (!members.includes(agent) || members.some((name) => this.agentsInTurn.has(name))) return
    this.sendMessages(this.mode.messagesAfterEveryAgentTurn(this.readLastReplyOfEveryAgent()))
  }
}
