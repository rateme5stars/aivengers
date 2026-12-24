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

  it('gives only the secretary the tool that hands the questions in', () => {
    const discuss = new GreenfieldDiscuss('Secretary')

    expect(discuss.toolsFor('Secretary').map((tool) => tool.name)).toEqual(['submit_questions'])
    expect(discuss.toolsFor('Planner')).toEqual([])
    expect(new GreenfieldDiscuss().toolsFor('Secretary')).toEqual([])
  })
})

const REPLIES = new Map([
  ['Planner', 'Questions for the user:\n1. Who buys the tea?\n2. Is it sold abroad?'],
  ['Critic', 'Questions for the user:\n1. Who are the buyers?'],
  ['Builder', 'No questions.']
])
const DONE = { outcome: 'done' } as const

/** A session with a secretary, where the agents have just asked their questions. */
function asked(): { discuss: GreenfieldDiscuss; toSecretary: string; submit: SubmitTool } {
  const discuss = new GreenfieldDiscuss('Secretary')
  discuss.messagesAtStart(BRIEF)
  const [message] = discuss.messagesAfterEveryAgentTurn(REPLIES)
  expect(message.agent).toBe('Secretary')
  return { discuss, toSecretary: message.text, submit: discuss.toolsFor('Secretary')[0].call }
}
type SubmitTool = ReturnType<GreenfieldDiscuss['toolsFor']>[number]['call']

describe('a round of questions in GreenfieldDiscuss', () => {
  it('gives the secretary every question with its id, once all agents have answered', () => {
    const { discuss, toSecretary } = asked()

    expect(toSecretary).toContain('You are the secretary of an AIvengers session.')
    expect(toSecretary).toContain("2 agents read the user's goal below and wrote 3 questions.")
    // The goal is there to understand the questions, not to answer them.
    expect(toSecretary).toContain('<goal>\nA shop that sells tea.\n</goal>')
    expect(toSecretary).toContain('Use the goal only as context')
    expect(toSecretary).toContain("in the same language as the user's goal")
    expect(toSecretary).toContain(
      '<questions>\nPlanner#1: Who buys the tea?\nPlanner#2: Is it sold abroad?\nCritic#1: Who are the buyers?\n</questions>'
    )
    expect(toSecretary).toContain('call the `submit_questions` tool on the `aivengers` server')
    // Nothing waits for the user while the secretary works.
    expect(discuss.questionsForUser()).toBeUndefined()
  })

  it('takes the merged list, and works out who asked each question', () => {
    const { discuss, submit } = asked()

    const answer = submit({
      questions: [
        { text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] },
        { text: 'Is it sold abroad?', sources: ['Planner#2'] }
      ]
    })

    expect(answer).toEqual({
      text: 'Taken: 2 questions for the user. Your work for this round is done.'
    })
    expect(discuss.questionsForUser()).toEqual({
      questions: [
        {
          text: 'Who buys the tea?',
          sources: ['Planner#1', 'Critic#1'],
          askedBy: ['Planner', 'Critic']
        },
        { text: 'Is it sold abroad?', sources: ['Planner#2'], askedBy: ['Planner'] }
      ]
    })
    // The end of the secretary's turn changes nothing then.
    expect(discuss.messagesAfterAgentTurn('Secretary', DONE)).toEqual([])
    expect(discuss.questionsForUser()?.problem).toBeUndefined()
    // And the list is taken once.
    expect(submit({ questions: [] })).toMatchObject({ failed: true })
  })

  it('refuses a list that drops a question, and takes the one that is right after', () => {
    const { discuss, submit } = asked()

    const refused = submit({
      questions: [{ text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] }]
    })
    expect(refused).toEqual({
      text: 'The list is not taken. Fix this and call again:\n- These ids are in no item: Planner#2.',
      failed: true
    })
    expect(submit({ questions: 'all of them' })).toMatchObject({ failed: true })
    expect(discuss.questionsForUser()).toBeUndefined()

    const taken = submit({
      questions: [
        { text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] },
        { text: 'Is it sold abroad?', sources: ['Planner#2'] }
      ]
    })
    expect(taken.failed).toBeUndefined()
    expect(discuss.questionsForUser()?.questions).toHaveLength(2)
  })

  it('leaves the questions unmerged, and says why, when the secretary does not hand them in', () => {
    const failed = asked().discuss
    failed.messagesAfterAgentTurn('Secretary', { outcome: 'failed', error: 'Not signed in.' })
    expect(failed.questionsForUser()).toEqual({
      questions: [
        { text: 'Who buys the tea?', sources: ['Planner#1'], askedBy: ['Planner'] },
        { text: 'Is it sold abroad?', sources: ['Planner#2'], askedBy: ['Planner'] },
        { text: 'Who are the buyers?', sources: ['Critic#1'], askedBy: ['Critic'] }
      ],
      problem: 'The secretary could not merge the questions: Not signed in.'
    })

    const stopped = asked().discuss
    stopped.messagesAfterAgentTurn('Secretary', { outcome: 'stopped' })
    expect(stopped.questionsForUser()?.problem).toBe(
      'The secretary was stopped before it merged the questions.'
    )

    const silent = asked().discuss
    silent.messagesAfterAgentTurn('Secretary', DONE)
    expect(silent.questionsForUser()?.problem).toBe(
      'The secretary ended its turn without handing in the merged questions.'
    )
  })

  it('leaves the questions unmerged in a session without a secretary', () => {
    const discuss = new GreenfieldDiscuss()
    discuss.messagesAtStart(BRIEF)

    expect(discuss.messagesAfterEveryAgentTurn(REPLIES)).toEqual([])
    expect(discuss.questionsForUser()?.questions).toHaveLength(3)
    expect(discuss.questionsForUser()?.problem).toBeUndefined()
  })

  it('asks nobody anything when no agent has a question', () => {
    const discuss = new GreenfieldDiscuss('Secretary')
    discuss.messagesAtStart(BRIEF)

    expect(discuss.messagesAfterEveryAgentTurn(new Map([['Planner', 'No questions.']]))).toEqual([])
    expect(discuss.questionsForUser()).toBeUndefined()
  })

  it('reads the questions once: a later turn of an agent does not start the round again', () => {
    const { discuss } = asked()

    expect(discuss.messagesAfterAgentTurn('Planner', DONE)).toEqual([])
    expect(discuss.messagesAfterEveryAgentTurn(REPLIES)).toEqual([])
  })
})
