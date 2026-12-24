import type { LiveSession, TurnEnd } from '../session/live'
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

/** Who is told when turns end. Each part only when someone wants to know. */
export interface TurnListener {
  /**
   * One agent ended its turn: it is done, it failed, or it was stopped.
   * `reply` is all it wrote in that turn.
   */
  onAgentTurnEnded?(agent: string, end: TurnEnd, reply: string): void
  /**
   * No agent is in a turn any more: the last one that worked has just ended.
   * Gives all each agent wrote in its last turn, by the name of the agent;
   * empty for an agent that wrote nothing or had no turn yet.
   */
  onEveryAgentTurnEnded?(lastReplies: ReadonlyMap<string, string>): void
}

/**
 * Leads a session that runs: all that is said to an agent goes through it.
 * It is given the session on the side of the CLIs, takes each agent from it
 * by name, and talks to the agent. What a CLI asks the user, and the user's
 * answer, do not come here: they go through the LiveSession itself.
 *
 * When the session starts it gives every agent the goal with what came with
 * it. After that it passes on what the user does.
 *
 * It follows every turn it starts: it knows when each agent ends its turn,
 * and when no agent is in a turn any more. What an agent wrote it keeps no
 * copy of: it reads it from the LiveSession.
 */
export class Orchestrator {
  /** The agents that are in a turn now, by name. */
  private readonly agentsInTurn = new Set<string>()
  private sessionClosed = false

  constructor(
    private readonly live: LiveSession,
    private readonly listener: TurnListener = {}
  ) {}

  /** Whether any agent is in a turn now. */
  isAnyAgentInTurn(): boolean {
    return this.agentsInTurn.size > 0
  }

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
      this.startAgentTurn(agent.name, message)
    }
  }

  /**
   * A message of the user to an agent: it answers in a turn of its own.
   * Returns once the message is on its way.
   */
  sendUserMessage(agent: string, text: string): void {
    this.startAgentTurn(agent, text)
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

  /**
   * Gives an agent a turn and follows it to its end. Throws when the message
   * cannot go: then no turn started, and nothing is followed.
   */
  private startAgentTurn(agent: string, text: string): void {
    const turn = this.live.agent(agent).sendMessage(text)
    this.agentsInTurn.add(agent)
    void turn.then((end) => this.recordAgentTurnEnd(agent, end))
  }

  /** All each agent wrote in its last turn, by the name of the agent, read from the LiveSession. */
  readLastReplyOfEveryAgent(): Map<string, string> {
    return new Map(
      this.live.listAgentNames().map((name) => [name, this.live.readLastTurnReply(name)])
    )
  }

  /** Notes that an agent ended its turn, and tells the listener; a closed session tells no one. */
  private recordAgentTurnEnd(agent: string, end: TurnEnd): void {
    if (this.sessionClosed) return
    this.agentsInTurn.delete(agent)
    this.listener.onAgentTurnEnded?.(agent, end, this.live.readLastTurnReply(agent))
    if (this.agentsInTurn.size === 0) {
      this.listener.onEveryAgentTurnEnded?.(this.readLastReplyOfEveryAgent())
    }
  }
}
