import { describe, expect, it } from 'vitest'
import type { SessionBrief } from '../mode'
import type { QuestionsForUser } from '../../../shared/api'
import { Whiteboard } from '../../whiteboard/whiteboard'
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

/** What the mode last said of the questions that wait: undefined when none wait. */
let told: QuestionsForUser | undefined
/** The whiteboard of the session the test last made. */
let board: Whiteboard

/** A Greenfield Discuss of the three agents of BRIEF, with a secretary when one is named. */
function makeDiscuss(secretary?: string): GreenfieldDiscuss {
  told = undefined
  board = new Whiteboard(BRIEF.goal)
  return new GreenfieldDiscuss({
    agents: BRIEF.agents.map((agent) => agent.name),
    whiteboard: board,
    ...(secretary === undefined ? {} : { secretary }),
    onQuestionsChange: (questions) => (told = questions)
  })
}

describe('GreenfieldDiscuss', () => {
  it('lets the agents read the project and change none of its files', () => {
    expect(makeDiscuss().fence).toEqual({ projectAccess: 'read-only' })
  })

  it('starts with one message for every agent', () => {
    const messages = makeDiscuss().messagesAtStart(BRIEF)

    expect(messages.map((message) => message.agent)).toEqual(['Planner', 'Critic', 'Builder'])
  })

  it('tells each agent who it is and who the others are, with the CLI of each', () => {
    const [planner, critic] = makeDiscuss().messagesAtStart(BRIEF)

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
    const [planner] = makeDiscuss().messagesAtStart(BRIEF)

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
    const [planner] = makeDiscuss().messagesAtStart(BRIEF)

    expect(planner.text).toContain('it is a constraint the user has already decided')
    expect(planner.text).toContain('Do not question it, do not ask about it, and do not add to it.')
    expect(planner.text).toContain('Constraints from the user:')
    expect(planner.text).toContain("in the user's own words")
  })

  it('gives each agent the goal, the shared files, and its own context and files only', () => {
    const [planner, critic] = makeDiscuss().messagesAtStart(BRIEF)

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
    const discuss = makeDiscuss('Secretary')

    expect(discuss.toolsFor('Secretary').map((tool) => tool.name)).toEqual(['submit_questions'])
    // An agent that discusses reads the whiteboard instead.
    expect(discuss.toolsFor('Planner').map((tool) => tool.name)).toEqual(['read_whiteboard'])
    expect(discuss.toolsFor('Planner')[0].call({}).text).toContain('A shop that sells tea.')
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
  const discuss = makeDiscuss('Secretary')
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
      round: 1,
      questions: [
        { text: 'Who buys the tea?', askedBy: ['Planner', 'Critic'] },
        { text: 'Is it sold abroad?', askedBy: ['Planner'] }
      ]
    })
    // The window is told at once.
    expect(told).toEqual(discuss.questionsForUser())
    // The end of the secretary's turn changes nothing then.
    expect(discuss.messagesAfterAgentTurn('Secretary', DONE)).toEqual([])
    expect(discuss.questionsForUser()?.problem).toBeUndefined()
    // And the list is taken once.
    expect(submit({ questions: [] })).toMatchObject({ failed: true })
  })

  it('asks the secretary for up to 3 answers to pick from, and passes them to the user', () => {
    const { discuss, toSecretary, submit } = asked()
    expect(toSecretary).toContain('suggest up to 3 answers for each question')
    expect(toSecretary).toContain('The user can always type an answer of their own')
    expect(toSecretary).toContain('never a decision')

    expect(
      submit({
        questions: [
          { text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] },
          { text: 'Is it sold abroad?', sources: ['Planner#2'], suggested_answers: 'Yes' }
        ]
      })
    ).toMatchObject({ failed: true })
    submit({
      questions: [
        { text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] },
        { text: 'Is it sold abroad?', sources: ['Planner#2'], suggested_answers: ['Yes.', 'No.'] }
      ]
    })

    expect(discuss.questionsForUser()?.questions).toEqual([
      { text: 'Who buys the tea?', askedBy: ['Planner', 'Critic'] },
      { text: 'Is it sold abroad?', askedBy: ['Planner'], suggestedAnswers: ['Yes.', 'No.'] }
    ])
  })

  it('shows the user first the question most agents asked, whatever order the secretary gave', () => {
    const { discuss, submit } = asked()

    submit({
      questions: [
        { text: 'Is it sold abroad?', sources: ['Planner#2'] },
        { text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] }
      ]
    })

    expect(discuss.questionsForUser()?.questions.map((question) => question.text)).toEqual([
      'Who buys the tea?',
      'Is it sold abroad?'
    ])
    // The answers follow the order the user saw.
    discuss.messagesAfterUserAnswers(['Tea lovers.', 'No.'])
    expect(board.readAsText()).toContain(
      'Q1. Who buys the tea?\nAsked by: Planner, Critic\nAnswer: Tea lovers.'
    )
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
      round: 1,
      questions: [
        { text: 'Who buys the tea?', askedBy: ['Planner'] },
        { text: 'Is it sold abroad?', askedBy: ['Planner'] },
        { text: 'Who are the buyers?', askedBy: ['Critic'] }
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
    const discuss = makeDiscuss()
    discuss.messagesAtStart(BRIEF)

    expect(discuss.messagesAfterEveryAgentTurn(REPLIES)).toEqual([])
    expect(discuss.questionsForUser()?.questions).toHaveLength(3)
    expect(discuss.questionsForUser()?.problem).toBeUndefined()
  })

  it('asks nobody anything when no agent has a question', () => {
    const discuss = makeDiscuss('Secretary')
    discuss.messagesAtStart(BRIEF)

    expect(discuss.messagesAfterEveryAgentTurn(new Map([['Planner', 'No questions.']]))).toEqual([])
    expect(discuss.questionsForUser()).toBeUndefined()
  })

  it('reads the questions once: a later turn of an agent does not start the round again', () => {
    const { discuss } = asked()

    expect(discuss.messagesAfterAgentTurn('Planner', DONE)).toEqual([])
    expect(discuss.messagesAfterEveryAgentTurn(REPLIES)).toEqual([])
  })

  it('writes the answers on the whiteboard, and tells every agent to read them', () => {
    const { discuss, submit } = asked()
    submit({
      questions: [
        { text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] },
        { text: 'Is it sold abroad?', sources: ['Planner#2'] }
      ]
    })

    const messages = discuss.messagesAfterUserAnswers(['Tea lovers.', ''])

    // Every agent that discusses, also the one that asked nothing; not the secretary.
    expect(messages.map((message) => message.agent)).toEqual(['Planner', 'Critic', 'Builder'])
    expect(messages[0].text).toContain('The user has answered the questions of round 1.')
    expect(messages[0].text).toContain('call the `read_whiteboard` tool on the `aivengers` server')
    expect(messages[0].text).toContain('Questions for the user:')
    expect(messages[0].text).toContain('No questions.')
    expect(new Set(messages.map((message) => message.text)).size).toBe(1)
    // Word for word, with who asked; a question left empty is said so.
    expect(board.readAsText()).toContain(
      [
        '### Round 1',
        '',
        'Q1. Who buys the tea?',
        'Asked by: Planner, Critic',
        'Answer: Tea lovers.',
        '',
        'Q2. Is it sold abroad?',
        'Asked by: Planner',
        'Answer: (the user gave no answer)'
      ].join('\n')
    )
    // Nothing waits any more, and the window is told.
    expect(discuss.questionsForUser()).toBeUndefined()
    expect(told).toBeUndefined()
  })

  it('runs the next round when the agents ask again, and ends when none does', () => {
    const { discuss, submit } = asked()
    submit({
      questions: [
        { text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] },
        { text: 'Is it sold abroad?', sources: ['Planner#2'] }
      ]
    })
    discuss.messagesAfterUserAnswers(['Tea lovers.', 'No.'])

    // Round 2: one agent asks again, and the secretary gets its question alone.
    const [toSecretary] = discuss.messagesAfterEveryAgentTurn(
      new Map([
        ['Planner', 'No questions.'],
        ['Critic', 'Questions for the user:\n1. In which currency?'],
        ['Builder', 'No questions.']
      ])
    )
    expect(toSecretary.agent).toBe('Secretary')
    expect(toSecretary.text).toContain('<questions>\nCritic#1: In which currency?\n</questions>')
    discuss.toolsFor('Secretary')[0].call({
      questions: [{ text: 'In which currency?', sources: ['Critic#1'] }]
    })
    expect(discuss.questionsForUser()).toEqual({
      round: 2,
      questions: [{ text: 'In which currency?', askedBy: ['Critic'] }]
    })
    discuss.messagesAfterUserAnswers(['Dong.'])
    expect(board.readAnsweredRounds()).toHaveLength(2)

    // Round 3: nobody asks, and the rounds are over.
    const none = new Map(BRIEF.agents.map((agent) => [agent.name, 'No questions.']))
    expect(discuss.messagesAfterEveryAgentTurn(none)).toEqual([])
    expect(discuss.questionsForUser()).toBeUndefined()
    expect(discuss.messagesAfterEveryAgentTurn(REPLIES)).toEqual([])
  })

  it('goes on after the rounds a kept session had answered', () => {
    const kept = new Whiteboard(BRIEF.goal, [
      [{ question: 'Who buys the tea?', askedBy: ['Planner'], answer: 'Tea lovers.' }]
    ])
    const discuss = new GreenfieldDiscuss({
      agents: BRIEF.agents.map((agent) => agent.name),
      whiteboard: kept
    })

    discuss.messagesAfterEveryAgentTurn(REPLIES)

    expect(discuss.questionsForUser()?.round).toBe(2)
  })

  it('keeps what the user wrote and did not send, and waits again in a kept session', () => {
    const { discuss, submit } = asked()
    // Nothing waits yet: nothing is kept.
    discuss.keepDraftAnswers(['Too early.'])
    submit({
      questions: [
        { text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] },
        { text: 'Is it sold abroad?', sources: ['Planner#2'], suggested_answers: ['Yes.', 'No.'] }
      ]
    })
    expect(discuss.questionsForUser()?.draftAnswers).toBeUndefined()

    discuss.keepDraftAnswers(['Tea lov', ''])
    const kept = discuss.questionsForUser()!
    expect(kept.draftAnswers).toEqual(['Tea lov', ''])

    // The session is closed and opened again: the same questions wait, with the draft.
    const again = new GreenfieldDiscuss({
      agents: BRIEF.agents.map((agent) => agent.name),
      whiteboard: board,
      secretary: 'Secretary',
      keptQuestions: kept
    })
    expect(again.questionsForUser()).toEqual(kept)
    // And the user answers them as before.
    const messages = again.messagesAfterUserAnswers(['Tea lovers.', 'No.'])
    expect(messages.map((message) => message.agent)).toEqual(['Planner', 'Critic', 'Builder'])
    expect(board.readAsText()).toContain(
      'Q1. Who buys the tea?\nAsked by: Planner, Critic\nAnswer: Tea lovers.'
    )
    expect(again.questionsForUser()).toBeUndefined()
  })

  it('refuses answers when no question waits, or when they do not match the questions', () => {
    const { discuss, submit } = asked()
    expect(() => discuss.messagesAfterUserAnswers([])).toThrow(
      'No question waits for an answer now.'
    )

    submit({
      questions: [
        { text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] },
        { text: 'Is it sold abroad?', sources: ['Planner#2'] }
      ]
    })
    expect(() => discuss.messagesAfterUserAnswers(['Tea lovers.'])).toThrow(
      'There are 2 questions and 1 answers: give one answer for each question.'
    )
    // Nothing was written, and the questions still wait.
    expect(board.readAnsweredRounds()).toEqual([])
    expect(discuss.questionsForUser()?.questions).toHaveLength(2)
  })
})
