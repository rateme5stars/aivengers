import type { LiveSession } from '../session/live'

/**
 * Leads a session that runs: all that is said to an agent goes through it.
 * It is given the session on the side of the CLIs, takes each agent from it
 * by name, and talks to the agent. What a CLI asks the user, and the user's
 * answer, do not come here: they go through the LiveSession itself.
 *
 * For now it passes on what the user does. What it sends by itself, such as
 * the goal when the session starts, comes next.
 */
export class Orchestrator {
  constructor(private readonly live: LiveSession) {}

  /**
   * A message of the user to an agent: it answers in a turn of its own.
   * Returns once the message is on its way.
   */
  sendUserMessage(agent: string, text: string): void {
    void this.live.agent(agent).sendMessage(text)
  }

  /** Stops the turn an agent is in. */
  stopAgentTurn(agent: string): Promise<void> {
    return this.live.agent(agent).stopTurn()
  }

  /** Ends the session: the CLI of every agent stops. */
  closeSession(): void {
    this.live.stopAllClis()
  }
}
