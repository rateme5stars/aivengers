import type { ModeFence } from '../../fence/rules'
import { firstMessage } from '../../session/uploads'
import type { AgentMessage, Mode, SessionBrief } from '../mode'
import { greenfieldDiscussIntroduction } from './brief'

/**
 * Greenfield Discuss: in a project that starts from an empty folder, the
 * agents talk a goal over, and the session ends with a plan.
 *
 * For now it only starts the discussion: every agent is told who it is and
 * who the others are, and gets the goal with what came with it, all at once.
 * What follows a turn comes next.
 */
export class GreenfieldDiscuss implements Mode {
  /** The agents read the project and change none of its files. */
  readonly fence: ModeFence = { projectAccess: 'read-only' }

  messagesAtStart(brief: SessionBrief): AgentMessage[] {
    return brief.agents.map((agent) => ({
      agent: agent.name,
      text: firstMessage(greenfieldDiscussIntroduction(agent, brief), {
        shared: brief.sharedFiles ?? [],
        context: agent.privateContext ?? '',
        own: agent.privateFiles ?? []
      })
    }))
  }

  messagesAfterAgentTurn(): AgentMessage[] {
    return []
  }

  messagesAfterEveryAgentTurn(): AgentMessage[] {
    return []
  }
}
