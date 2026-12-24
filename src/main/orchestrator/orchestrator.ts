import type { LiveSession } from '../session/live'
import { firstMessage } from '../session/uploads'

/** What one agent alone is given when the session starts. */
export interface AgentBrief {
  /** The name of the agent in the session. */
  name: string
  /** What only this agent is told; the others do not see it. */
  privateContext?: string
  /** The files only this agent was given, each by its whole path. */
  privateFiles?: string[]
}

/** What the user gave when the session starts. */
export interface SessionBrief {
  /** What the user wants, as typed: every agent gets it. */
  goal: string
  /** The files every agent was given, each by its whole path. */
  sharedFiles?: string[]
  /** What each agent alone is given. */
  agents: AgentBrief[]
}

/**
 * Leads a session that runs: all that is said to an agent goes through it.
 * It is given the session on the side of the CLIs, takes each agent from it
 * by name, and talks to the agent. What a CLI asks the user, and the user's
 * answer, do not come here: they go through the LiveSession itself.
 *
 * When the session starts it gives every agent the goal with what came with
 * it. After that it passes on what the user does.
 */
export class Orchestrator {
  constructor(private readonly live: LiveSession) {}

  /**
   * Starts the session: every agent gets one message, with the goal, the
   * files given to all, and what it alone was given. The agents work at
   * once: none waits for another. Returns once the messages are on their way.
   */
  sendGoalToEveryAgent(brief: SessionBrief): void {
    for (const agent of brief.agents) {
      const message = firstMessage(brief.goal, {
        shared: brief.sharedFiles ?? [],
        context: agent.privateContext ?? '',
        own: agent.privateFiles ?? []
      })
      void this.live.agent(agent.name).sendMessage(message)
    }
  }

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
