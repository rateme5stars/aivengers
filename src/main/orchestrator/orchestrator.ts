import type { AgentExpectation, AgentMessage, Mode, SessionBrief } from '../modes/mode'
import type { LiveSession, TurnEnd } from '../session/live'

/** How many times an agent is reminded of what one message expected, at most. */
export const MAX_REMINDERS = 3

/**
 * Leads a session that runs: all that is said to an agent goes through it.
 * It is given the session on the side of the CLIs, takes each agent from it
 * by name, and talks to the agent. What a CLI asks the user, and the user's
 * answer, do not come here: they go through the LiveSession itself.
 *
 * What is said, to whom and when, the mode decides: the orchestrator asks the
 * mode when the session starts and when one agent ends its turn, and sends
 * what the mode answers, as it sends what the mode hands it in between. It also passes on what the user does, and what the
 * mode says changed: what an agent hands in with a tool of the app reaches
 * the mode first, and the mode tells the orchestrator, so that every event of
 * the session goes through it.
 *
 * A message of the mode may say what the agent owes by the end of its turn.
 * When the turn ends well without it, the orchestrator reminds the agent
 * before it tells the mode, three times at most: whether the agent did, the
 * mode answers.
 *
 * It follows every turn it starts. What an agent wrote it keeps no copy of:
 * it reads it from the LiveSession.
 */
export class Orchestrator {
  /** The agents that are in a turn now, by name. */
  private readonly agentsInTurn = new Set<string>()
  /**
   * What each agent in a turn owes by the end of it, when its message asked
   * for something, and how many times the agent was reminded of it.
   */
  private readonly owed = new Map<string, { expectation: AgentExpectation; reminders: number }>()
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
    mode.listenToMessages((messages) => {
      if (!this.sessionClosed) this.sendMessages(messages)
    })
  }

  /**
   * Starts the session: sends the messages the mode starts with. Returns
   * once the messages are on their way.
   */
  sendStartMessages(brief: SessionBrief): void {
    this.sendMessages(this.mode.messagesAtStart(brief))
  }

  /** Sends the messages the mode made for something the user did. */
  sendModeMessages(messages: AgentMessage[]): void {
    this.sendMessages(messages)
  }

  /** The names of the agents that are in a turn now. */
  listAgentsInTurn(): string[] {
    return [...this.agentsInTurn]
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
        if (expects !== undefined) this.owed.set(agent, { expectation: expects, reminders: 0 })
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
   * Reminds an agent when its turn ended well without what its
   * message expected: it gets a turn more, and the mode is not told of the
   * one that ended. A turn that failed or was stopped is not reminded: the
   * agent did not forget, it could not. After `MAX_REMINDERS` reminders the
   * turn counts as it ended. Returns whether it reminded.
   */
  private remindAgent(agent: string, end: TurnEnd): boolean {
    const owed = this.owed.get(agent)
    this.owed.delete(agent)
    if (owed === undefined || owed.reminders >= MAX_REMINDERS || end.outcome !== 'done') {
      return false
    }
    if (owed.expectation.isMet()) return false
    try {
      this.startAgentTurn(agent, owed.expectation.reminder)
    } catch {
      // A reminder that cannot go leaves the turn as it ended.
      return false
    }
    this.owed.set(agent, { expectation: owed.expectation, reminders: owed.reminders + 1 })
    return true
  }

  /** An agent ended its turn: asks the mode what to send now. A closed session asks nothing. */
  private handleAgentTurnEnd(agent: string, end: TurnEnd): void {
    if (this.sessionClosed) return
    this.agentsInTurn.delete(agent)
    if (this.remindAgent(agent, end)) return
    const reply = this.live.readLastTurnReply(agent)
    this.sendMessages(this.mode.messagesAfterAgentTurn(agent, end, reply))
  }
}
