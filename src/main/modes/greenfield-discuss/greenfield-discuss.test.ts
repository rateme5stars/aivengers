import { describe, expect, it } from 'vitest'
import type { SessionBrief } from '../mode'
import { GreenfieldDiscuss } from './greenfield-discuss'

const BRIEF: SessionBrief = {
  goal: 'A shop that sells tea.',
  sharedFiles: ['/data/shared/mockup.png'],
  agents: [
    {
      name: 'Planner',
      cli: 'Claude Code',
      privateContext: 'You lead.',
      privateFiles: ['/data/planner/spec.md']
    },
    { name: 'Critic', cli: 'Antigravity' },
    { name: 'Builder', cli: 'Codex' }
  ]
}

describe('GreenfieldDiscuss', () => {
  it('lets the agents read the project and change none of its files', () => {
    expect(new GreenfieldDiscuss().fence).toEqual({ projectAccess: 'read-only' })
  })

  it('starts with one message for every agent', () => {
    const messages = new GreenfieldDiscuss().messagesAtStart(BRIEF)

    expect(messages.map((message) => message.agent)).toEqual(['Planner', 'Critic', 'Builder'])
  })

  it('tells each agent who it is and who the others are, with the CLI of each', () => {
    const [planner, critic] = new GreenfieldDiscuss().messagesAtStart(BRIEF)

    expect(planner.text).toContain('You are Planner, one of 3 agents in an AIvengers session.')
    expect(planner.text).toContain(
      'Other agents: Critic (Antigravity), Builder (Codex). You do not talk'
    )
    expect(critic.text).toContain('You are Critic, one of 3 agents in an AIvengers session.')
    expect(critic.text).toContain(
      'Other agents: Planner (Claude Code), Builder (Codex). You do not talk'
    )
  })

  it('tells each agent the rules of the first phase, and how to write its questions', () => {
    const [planner] = new GreenfieldDiscuss().messagesAtStart(BRIEF)

    expect(planner.text).toContain('Current phase: Product & Business Clarification (QnA)')
    expect(planner.text).toContain('do not create or edit files')
    expect(planner.text).toContain('files the user attached are listed after the goal')
    expect(planner.text).toContain('Stay tech-agnostic')
    expect(planner.text).toContain('Ask anything you are unsure about')
    expect(planner.text).toContain('Questions for the user:')
    expect(planner.text).toContain('No questions.')
    // No assumptions in this turn: one is noted only when the user says to decide.
    expect(planner.text).not.toContain('Assumptions:')
    expect(planner.text).toContain('Do not write assumptions now.')
  })

  it('tells each agent to note the technology the user decided, and not to discuss it', () => {
    const [planner] = new GreenfieldDiscuss().messagesAtStart(BRIEF)

    expect(planner.text).toContain('it is a constraint the user has already decided')
    expect(planner.text).toContain('Do not question it, do not ask about it, and do not add to it.')
    expect(planner.text).toContain('Constraints from the user:')
    expect(planner.text).toContain("in the user's own words")
  })

  it('gives each agent the goal, the shared files, and its own context and files only', () => {
    const [planner, critic] = new GreenfieldDiscuss().messagesAtStart(BRIEF)

    expect(planner.text).toContain('<goal>\nA shop that sells tea.\n</goal>')
    expect(planner.text).toContain('/data/shared/mockup.png')
    expect(planner.text).toContain('Only for you; the other agents do not see this:\nYou lead.')
    expect(planner.text).toContain('/data/planner/spec.md')
    // What the user gave comes after the goal, as the rules say.
    expect(planner.text.indexOf('/data/shared/mockup.png')).toBeGreaterThan(
      planner.text.indexOf('</goal>')
    )
    expect(critic.text).toContain('<goal>\nA shop that sells tea.\n</goal>')
    expect(critic.text).toContain('/data/shared/mockup.png')
    expect(critic.text).not.toContain('You lead.')
    expect(critic.text).not.toContain('/data/planner/spec.md')
  })

  it('sends nothing after a turn, for now', () => {
    const discuss = new GreenfieldDiscuss()

    expect(discuss.messagesAfterAgentTurn()).toEqual([])
    expect(discuss.messagesAfterEveryAgentTurn()).toEqual([])
  })
})
