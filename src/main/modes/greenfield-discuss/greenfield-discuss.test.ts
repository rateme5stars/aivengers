import { describe, expect, it, vi } from 'vitest'
import type { SessionBrief } from '../mode'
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

/** How often the mode said that it changed. */
let changes: number
/** The whiteboard of the session the test last made. */
let board: Whiteboard

/** A Greenfield Discuss of the three agents of BRIEF, with a secretary when one is named. */
function makeDiscuss(secretary?: string): GreenfieldDiscuss {
  changes = 0
  board = new Whiteboard(BRIEF.goal)
  const discuss = new GreenfieldDiscuss({
    agents: BRIEF.agents.map((agent) => agent.name),
    whiteboard: board,
    sharedFiles: BRIEF.sharedFiles ?? [],
    ...(secretary === undefined ? {} : { secretary })
  })
  discuss.listenToChanges(() => (changes += 1))
  return discuss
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

  it('tells each agent the rules of the first phase, and how to hand its questions in', () => {
    const [planner] = makeDiscuss().messagesAtStart(BRIEF)

    expect(planner.text).toContain('Current phase: Product & Business Clarification (QnA)')
    expect(planner.text).toContain('do not create or edit files')
    expect(planner.text).toContain('files the user attached are listed after the goal')
    expect(planner.text).toContain('Stay tech-agnostic')
    expect(planner.text).toContain('Ask anything you are unsure about')
    expect(planner.text).toContain('`ask_questions`')
    expect(planner.text).toContain('`no_questions`')
    expect(planner.text).toContain('`aivengers` server')
    expect(planner.text).toContain('only the call counts')
    // Nothing is read from what the agent writes any more.
    expect(planner.text).not.toContain('Questions for the user:')
    // An agent never decides in the user's place: nothing is said of assumptions.
    expect(planner.text).not.toMatch(/assumption/i)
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

    expect(discuss.toolsFor('Secretary').map((tool) => tool.name)).toEqual([
      'read_whiteboard',
      'submit_questions',
      'submit_decisions',
      'raise_conflicts',
      'no_conflicts'
    ])
    // An agent that discusses reads the whiteboard, and hands its own questions in.
    expect(discuss.toolsFor('Planner').map((tool) => tool.name)).toEqual([
      'read_whiteboard',
      'ask_questions',
      'no_questions'
    ])
    expect(discuss.toolsFor('Planner')[0].call({}).text).toContain('A shop that sells tea.')
  })
})

/** Calls a tool of an agent, as its CLI would, in a turn that still runs. */
function callToolInTurn(
  discuss: GreenfieldDiscuss,
  agent: string,
  tool: string,
  input: Record<string, unknown> = {}
): { text: string; failed?: boolean } {
  const found = discuss.toolsFor(agent).find((one) => one.name === tool)
  if (found === undefined) throw new Error(`${agent} has no tool ${tool}.`)
  return found.call(input) as { text: string; failed?: boolean }
}

/**
 * A whole turn of an agent that calls one tool: what it hands in counts when
 * the turn is over. A refused call ends no turn: the agent would call again.
 */
function callTool(
  discuss: GreenfieldDiscuss,
  agent: string,
  tool: string,
  input: Record<string, unknown> = {}
): { text: string; failed?: boolean } {
  const answer = callToolInTurn(discuss, agent, tool, input)
  if (!answer.failed) discuss.messagesAfterAgentTurn(agent, { outcome: 'done' })
  return answer
}

/** The first round as the tests play it: two agents ask, one has no question. */
function handInFirstRound(discuss: GreenfieldDiscuss): void {
  discuss.messagesAtStart(BRIEF)
  callTool(discuss, 'Planner', 'ask_questions', {
    questions: ['Who buys the tea?', 'Is it sold abroad?']
  })
  callTool(discuss, 'Critic', 'ask_questions', { questions: ['Who are the buyers?'] })
  callTool(discuss, 'Builder', 'no_questions')
}

const MERGED = {
  questions: [
    { text: 'Who buys the tea?', sources: ['Planner#1', 'Critic#1'] },
    { text: 'Is it sold abroad?', sources: ['Planner#2'], suggested_answers: ['Yes', 'No'] }
  ]
}

describe('GreenfieldDiscuss: what the agents hand in', () => {
  it('keeps what each agent handed in, and says each time that it changed', () => {
    const discuss = makeDiscuss('Secretary')
    expect(discuss.qnaState()).toEqual({ round: 1, signals: {}, readBy: [], merging: false })

    handInFirstRound(discuss)

    expect(changes).toBe(3)
    expect(discuss.qnaState().signals).toEqual({
      Planner: { kind: 'asked', questions: ['Who buys the tea?', 'Is it sold abroad?'] },
      Critic: { kind: 'asked', questions: ['Who are the buyers?'] },
      Builder: { kind: 'none' }
    })
  })

  it('leaves an agent that handed in nothing out: it is not taken to have no question', () => {
    const discuss = makeDiscuss('Secretary')
    discuss.messagesAtStart(BRIEF)
    callTool(discuss, 'Planner', 'ask_questions', { questions: ['Who buys the tea?'] })

    // The turns of the others ended, well or not: nothing is read from that.
    expect(discuss.messagesAfterAgentTurn('Critic', { outcome: 'failed', error: 'x' })).toEqual([])
    expect(discuss.messagesAfterEveryAgentTurn()).toEqual([])

    expect(Object.keys(discuss.qnaState().signals)).toEqual(['Planner'])
    expect(discuss.qnaState().merging).toBe(false)
    expect(discuss.qnaState().list).toBeUndefined()
  })

  it('takes a later call of an agent in place of its earlier one', () => {
    const discuss = makeDiscuss()
    handInFirstRound(discuss)

    const answer = callTool(discuss, 'Planner', 'ask_questions', { questions: ['Who pays?'] })
    expect(answer.text).toContain('take the place of what you handed in before')
    expect(discuss.qnaState().signals.Planner).toEqual({ kind: 'asked', questions: ['Who pays?'] })

    callTool(discuss, 'Planner', 'no_questions')
    expect(discuss.qnaState().signals.Planner).toEqual({ kind: 'none' })
  })

  it('puts each question on one line, and refuses what is no list of questions', () => {
    const discuss = makeDiscuss()

    callTool(discuss, 'Planner', 'ask_questions', { questions: ['  Who buys\n the tea?  '] })
    expect(discuss.qnaState().signals.Planner).toEqual({
      kind: 'asked',
      questions: ['Who buys the tea?']
    })

    expect(callTool(discuss, 'Critic', 'ask_questions', { questions: 'Who?' }).failed).toBe(true)
    expect(callTool(discuss, 'Critic', 'ask_questions', { questions: ['Who?', ' '] }).failed).toBe(
      true
    )
    const empty = callTool(discuss, 'Critic', 'ask_questions', { questions: [] })
    expect(empty.failed).toBe(true)
    expect(empty.text).toContain('`no_questions`')
    expect(discuss.qnaState().signals.Critic).toBeUndefined()
  })
})

describe('GreenfieldDiscuss: gathering the questions', () => {
  it('sends nothing to the secretary before the user asks', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)

    expect(discuss.messagesAfterEveryAgentTurn()).toEqual([])
    expect(discuss.qnaState().merging).toBe(false)
  })

  it('gives the secretary the questions handed in so far, each with its id', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)

    const [message, ...others] = discuss.messagesAfterMergeRequest()

    expect(others).toEqual([])
    expect(message.agent).toBe('Secretary')
    expect(message.text).toContain('Planner#1: Who buys the tea?')
    expect(message.text).toContain('Planner#2: Is it sold abroad?')
    expect(message.text).toContain('Critic#1: Who are the buyers?')
    expect(message.text).toContain('<goal>\nA shop that sells tea.\n</goal>')
    expect(discuss.qnaState().merging).toBe(true)
  })

  it('has nothing to gather when no agent handed in a question', () => {
    const discuss = makeDiscuss('Secretary')
    discuss.messagesAtStart(BRIEF)
    callTool(discuss, 'Builder', 'no_questions')

    expect(() => discuss.messagesAfterMergeRequest()).toThrow(
      'No agent has handed in a question in this round.'
    )
  })

  it('does not start a second merge while the secretary merges', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)
    discuss.messagesAfterMergeRequest()

    expect(() => discuss.messagesAfterMergeRequest()).toThrow('merging the questions now')
  })

  it('takes the list of the secretary: most asked first, with the answers it suggests', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)
    discuss.messagesAfterMergeRequest()

    const answer = callTool(discuss, 'Secretary', 'submit_questions', MERGED)

    expect(answer.failed).toBeUndefined()
    expect(discuss.qnaState().merging).toBe(false)
    expect(discuss.qnaState().list).toEqual({
      questions: [
        { text: 'Who buys the tea?', askedBy: ['Planner', 'Critic'] },
        { text: 'Is it sold abroad?', askedBy: ['Planner'], suggestedAnswers: ['Yes', 'No'] }
      ]
    })
  })

  it('refuses a list that drops a question, and says which', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)
    discuss.messagesAfterMergeRequest()

    const answer = callTool(discuss, 'Secretary', 'submit_questions', {
      questions: [MERGED.questions[0]]
    })

    expect(answer.failed).toBe(true)
    expect(answer.text).toContain('Planner#2')
    expect(discuss.qnaState().list).toBeUndefined()
    expect(discuss.qnaState().merging).toBe(true)
  })

  it('refuses the tool of the secretary when there is nothing to merge', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)

    expect(callTool(discuss, 'Secretary', 'submit_questions', MERGED)).toEqual({
      text: 'There are no questions to merge now.',
      failed: true
    })
  })

  it('gives the questions unmerged, with why, when the secretary ends without a list', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)
    discuss.messagesAfterMergeRequest()

    discuss.messagesAfterAgentTurn('Secretary', { outcome: 'failed', error: 'Not signed in.' })

    const list = discuss.qnaState().list!
    expect(list.problem).toBe('The secretary could not merge the questions: Not signed in.')
    expect(list.questions.map((question) => question.text)).toEqual([
      'Who buys the tea?',
      'Is it sold abroad?',
      'Who are the buyers?'
    ])
  })

  it('gives the questions as they are, at once, in a session without a secretary', () => {
    const discuss = makeDiscuss()
    handInFirstRound(discuss)

    expect(discuss.messagesAfterMergeRequest()).toEqual([])

    expect(discuss.qnaState().list!.questions).toHaveLength(3)
    expect(discuss.qnaState().list!.problem).toBeUndefined()
  })

  it('gathers again with what an agent handed in since: the new list replaces the old', () => {
    const discuss = makeDiscuss()
    discuss.messagesAtStart(BRIEF)
    callTool(discuss, 'Planner', 'ask_questions', { questions: ['Who buys the tea?'] })
    discuss.messagesAfterMergeRequest()
    discuss.keepDraftAnswers(['Tea lovers.'])
    expect(discuss.qnaState().list!.questions).toHaveLength(1)

    // Critic had failed; the user wrote to it, and it handed its question in.
    callTool(discuss, 'Critic', 'ask_questions', { questions: ['Is it a web shop?'] })
    discuss.messagesAfterMergeRequest()

    expect(discuss.qnaState().list).toEqual({
      questions: [
        { text: 'Who buys the tea?', askedBy: ['Planner'] },
        { text: 'Is it a web shop?', askedBy: ['Critic'] }
      ]
    })
  })

  it('lets the secretary hand the same questions in again while the list waits', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)
    discuss.messagesAfterMergeRequest()
    callTool(discuss, 'Secretary', 'submit_questions', MERGED)

    const answer = callTool(discuss, 'Secretary', 'submit_questions', {
      questions: [
        { text: 'Who are the buyers, and where?', sources: ['Planner#1', 'Planner#2', 'Critic#1'] }
      ]
    })

    expect(answer.text).toContain('take the place of the list the user had')
    expect(discuss.qnaState().list!.questions).toHaveLength(1)
  })
})

describe('GreenfieldDiscuss: the answers of the user', () => {
  /** A session where two questions wait for the user. */
  function waiting(): GreenfieldDiscuss {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)
    discuss.messagesAfterMergeRequest()
    callTool(discuss, 'Secretary', 'submit_questions', MERGED)
    return discuss
  }

  it('keeps what the user wrote and did not send, with the list', () => {
    const discuss = waiting()

    discuss.keepDraftAnswers(['Tea lovers.', ''])

    expect(discuss.qnaState().list!.draftAnswers).toEqual(['Tea lovers.', ''])
  })

  it('writes the answers on the whiteboard, empties the table, and starts the next round', () => {
    const discuss = waiting()

    const messages = discuss.messagesAfterUserAnswers(['Tea lovers.', 'No.'])

    expect(board.readAnsweredRounds()).toEqual([
      [
        { question: 'Who buys the tea?', askedBy: ['Planner', 'Critic'], answer: 'Tea lovers.' },
        { question: 'Is it sold abroad?', askedBy: ['Planner'], answer: 'No.' }
      ]
    ])
    expect(discuss.qnaState()).toEqual({ round: 2, signals: {}, readBy: [], merging: false })
    // Every agent that discusses is told, the secretary is not.
    expect(messages.map((message) => message.agent)).toEqual(['Planner', 'Critic', 'Builder'])
    expect(messages[0].text).toContain('answered the questions of round 1')
    expect(messages[0].text).toContain('`read_whiteboard`')
    expect(messages[0].text).toContain('`ask_questions`')
    expect(messages[0].text).toContain('`no_questions`')
  })

  it('takes no answers while a question has none: it is answered, or left to the secretary', () => {
    const discuss = waiting()

    expect(() => discuss.messagesAfterUserAnswers(['Tea lovers.', '  '])).toThrow(
      'Question 2 has no answer: answer it or let the secretary decide it, then send.'
    )
    expect(board.readAnsweredRounds()).toEqual([])
    expect(discuss.qnaState().list!.questions).toHaveLength(2)

    // Without a secretary, the user answers every one.
    const alone = makeDiscuss()
    handInFirstRound(alone)
    alone.messagesAfterMergeRequest()
    expect(() => alone.messagesAfterUserAnswers(['A.', '', 'C.'])).toThrow(
      'Question 2 has no answer: answer every question, then send.'
    )
  })

  it('takes no answers when no list waits, or when their number is wrong', () => {
    const discuss = makeDiscuss()
    expect(() => discuss.messagesAfterUserAnswers([])).toThrow(
      'No question waits for an answer now.'
    )

    expect(() => waiting().messagesAfterUserAnswers(['One.'])).toThrow(
      'There are 2 questions and 1 answers'
    )
  })

  it('takes nothing from an agent in a later round before it read the whiteboard', () => {
    const discuss = waiting()
    discuss.messagesAfterUserAnswers(['Tea lovers.', 'No.'])

    const refused = callTool(discuss, 'Planner', 'ask_questions', { questions: ['Who pays?'] })
    expect(refused.failed).toBe(true)
    expect(refused.text).toContain('`read_whiteboard`')
    expect(callTool(discuss, 'Planner', 'no_questions').failed).toBe(true)
    expect(discuss.qnaState().signals).toEqual({})

    expect(callTool(discuss, 'Planner', 'read_whiteboard').text).toContain('Tea lovers.')
    expect(discuss.qnaState().readBy).toEqual(['Planner'])
    expect(callTool(discuss, 'Planner', 'no_questions').failed).toBeUndefined()
    expect(discuss.qnaState().signals).toEqual({ Planner: { kind: 'none' } })
  })

  it('goes on where a kept session was: the round, what was handed in, the list and the draft', () => {
    const first = waiting()
    first.keepDraftAnswers(['Tea lovers.', ''])
    const kept = first.qnaState()

    const again = new GreenfieldDiscuss({
      agents: BRIEF.agents.map((agent) => agent.name),
      whiteboard: new Whiteboard(BRIEF.goal),
      secretary: 'Secretary',
      kept
    })

    expect(again.qnaState()).toEqual(kept)
    // The user can gather again from what was handed in.
    expect(again.messagesAfterMergeRequest()[0].agent).toBe('Secretary')
  })

  it('drops what was kept for another round', () => {
    const kept = { ...waiting().qnaState(), round: 3 }

    const again = new GreenfieldDiscuss({
      agents: BRIEF.agents.map((agent) => agent.name),
      whiteboard: new Whiteboard(BRIEF.goal),
      kept
    })

    expect(again.qnaState()).toEqual({ round: 1, signals: {}, readBy: [], merging: false })
  })
})

describe('GreenfieldDiscuss: questions left to the secretary', () => {
  /** A session where two questions wait for the user, and the first round is on the whiteboard. */
  function waiting(): GreenfieldDiscuss {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)
    discuss.messagesAfterMergeRequest()
    callTool(discuss, 'Secretary', 'submit_questions', MERGED)
    return discuss
  }

  it('gives the secretary the questions left to it, with the whiteboard and the shared files', () => {
    const discuss = waiting()

    const [message, ...others] = discuss.messagesAfterDecideRequest([1], ['Tea lovers.', 'x'])

    expect(others).toEqual([])
    expect(message.agent).toBe('Secretary')
    expect(message.text).toContain('asked you to decide 1 question in their place')
    expect(message.text).toContain('<questions>\n2: Is it sold abroad?\n</questions>')
    expect(message.text).toContain('<whiteboard>\n# Whiteboard')
    expect(message.text).toContain('A shop that sells tea.')
    expect(message.text).toContain('- /data/shared/mockup.png')
    // What the user answered so far in this round is there; what it wrote for the question left is not.
    expect(message.text).toContain(
      '### Round 1 (answered by the user so far, not sent yet)\n\nQ1. Who buys the tea?\nAnswer: Tea lovers.\n</whiteboard>'
    )
    expect(message.text).toContain('`submit_decisions`')
    expect(discuss.qnaState().list!.deciding).toEqual([1])
  })

  it('shows each decision as the answer of its question, and keeps what the user wrote for the others', () => {
    const discuss = waiting()
    discuss.messagesAfterDecideRequest([1], ['Tea lovers.', 'Not sure'])

    const answer = callTool(discuss, 'Secretary', 'submit_decisions', {
      decisions: [{ question: 2, decision: ' No. ', reason: ' The goal names one country. ' }]
    })

    expect(answer.failed).toBeUndefined()
    const list = discuss.qnaState().list!
    expect(list.deciding).toBeUndefined()
    expect(list.decisions).toEqual({
      1: { answer: 'No.', reason: 'The goal names one country.' }
    })
    expect(list.draftAnswers).toEqual(['Tea lovers.', 'No.'])
  })

  it('refuses decisions that miss a question, repeat one, name another, or are empty', () => {
    const discuss = waiting()
    discuss.messagesAfterDecideRequest([0, 1], ['', ''])

    const answer = callTool(discuss, 'Secretary', 'submit_decisions', {
      decisions: [
        { question: 1, decision: 'Tea lovers.', reason: 'R.' },
        { question: 1, decision: 'Shops.', reason: 'R.' },
        { question: 5, decision: 'Yes.', reason: 'R.' }
      ]
    })

    expect(answer.failed).toBe(true)
    expect(answer.text).toContain('Question 1 has 2 decisions')
    expect(answer.text).toContain('Question 2 has no decision.')
    expect(answer.text).toContain('Question 5 was not left to you.')
    expect(discuss.qnaState().list!.deciding).toEqual([0, 1])
    expect(
      callTool(discuss, 'Secretary', 'submit_decisions', {
        decisions: [
          { question: 1, decision: ' ', reason: 'R.' },
          { question: 2, decision: 'No.', reason: ' ' }
        ]
      }).text
    ).toMatch(/The decision for question 1 is empty\.\n- The reason for question 2 is empty\./)
    expect(callTool(discuss, 'Secretary', 'submit_decisions', { decisions: 'No.' }).failed).toBe(
      true
    )
  })

  it('marks on the whiteboard a decision sent as it was, and not one the user changed', () => {
    const discuss = waiting()
    discuss.messagesAfterDecideRequest([0, 1], ['', ''])
    callTool(discuss, 'Secretary', 'submit_decisions', {
      decisions: [
        { question: 1, decision: 'Tea lovers.', reason: 'R.' },
        { question: 2, decision: 'No.', reason: 'R.' }
      ]
    })

    discuss.messagesAfterUserAnswers(['Tea lovers.', 'Yes, to Japan.'])

    expect(board.readAnsweredRounds()[0]).toEqual([
      {
        question: 'Who buys the tea?',
        askedBy: ['Planner', 'Critic'],
        answer: 'Tea lovers.',
        decidedBySecretary: true
      },
      { question: 'Is it sold abroad?', askedBy: ['Planner'], answer: 'Yes, to Japan.' }
    ])
    expect(board.readAsText()).toContain(
      'Answer (decided by the secretary, at the request of the user): Tea lovers.'
    )
    expect(board.readAsText()).toContain('Answer: Yes, to Japan.')
  })

  it('says why when the secretary ends its turn without deciding', () => {
    const discuss = waiting()
    discuss.messagesAfterDecideRequest([0], ['', ''])

    discuss.messagesAfterAgentTurn('Secretary', { outcome: 'failed', error: 'Not signed in.' })

    const list = discuss.qnaState().list!
    expect(list.deciding).toBeUndefined()
    expect(list.decideProblem).toBe('The secretary could not decide: Not signed in.')
    // The questions still wait, as they were.
    expect(list.questions).toHaveLength(2)
    // Asking again clears what went wrong.
    discuss.messagesAfterDecideRequest([0], ['', ''])
    expect(discuss.qnaState().list!.decideProblem).toBeUndefined()
  })

  it('takes no answers, no second request and no new merge while the secretary decides', () => {
    const discuss = waiting()
    discuss.messagesAfterDecideRequest([0], ['', ''])

    expect(() => discuss.messagesAfterUserAnswers(['A.', 'B.'])).toThrow(
      'Wait until the secretary has decided'
    )
    expect(() => discuss.messagesAfterDecideRequest([1], ['', ''])).toThrow(
      'deciding questions now'
    )
    expect(() => discuss.messagesAfterMergeRequest()).toThrow('deciding questions now')
  })

  it('leaves nothing to a secretary that is not there, and no question that is not in the list', () => {
    const without = makeDiscuss()
    handInFirstRound(without)
    without.messagesAfterMergeRequest()
    expect(() => without.messagesAfterDecideRequest([0], ['', ''])).toThrow('has no secretary')

    const discuss = waiting()
    expect(() => discuss.messagesAfterDecideRequest([], ['', ''])).toThrow(
      'Choose at least one question'
    )
    expect(() => discuss.messagesAfterDecideRequest([2], ['', ''])).toThrow('is not in the list')
    expect(callTool(discuss, 'Secretary', 'submit_decisions', { decisions: [] })).toEqual({
      text: 'There is no question to decide now.',
      failed: true
    })
  })
})

describe('GreenfieldDiscuss: the limits on the questions', () => {
  /** A session with the limits given, and no secretary. */
  function limited(limits: { maxQuestions?: number; maxRounds?: number }): GreenfieldDiscuss {
    board = new Whiteboard(BRIEF.goal)
    return new GreenfieldDiscuss({
      agents: BRIEF.agents.map((agent) => agent.name),
      whiteboard: board,
      limits
    })
  }
  /** Plays one round: Planner asks one question, the user gathers and answers it. */
  function answerRound(discuss: GreenfieldDiscuss): string {
    if (discuss.qnaState().round > 1) callTool(discuss, 'Planner', 'read_whiteboard')
    callTool(discuss, 'Planner', 'ask_questions', { questions: ['Who buys the tea?'] })
    discuss.messagesAfterMergeRequest()
    return discuss.messagesAfterUserAnswers(['Tea lovers.'])[0].text
  }

  it('says nothing of limits when the user set none', () => {
    const [first] = limited({}).messagesAtStart(BRIEF)

    expect(first.text).not.toContain('at most')
    expect(first.text).not.toContain('rounds of questions')
    expect(first.text).toContain('`ask_questions`, with every question you have')
  })

  it('tells each agent how many questions it may ask in a round, in every round', () => {
    const discuss = limited({ maxQuestions: 5 })

    const [first] = discuss.messagesAtStart(BRIEF)
    expect(first.text).toContain('- You may ask at most 5 questions in this round.')
    expect(first.text).toContain('`ask_questions`, with at most 5 questions')
    const next = answerRound(discuss)
    expect(next).toContain('- You may ask at most 5 questions in this round.')
    expect(next).toContain('`ask_questions`, with at most 5 questions')
  })

  it('refuses a list with more questions than the limit, and takes nothing of it', () => {
    const discuss = limited({ maxQuestions: 2 })
    discuss.messagesAtStart(BRIEF)

    const answer = callTool(discuss, 'Planner', 'ask_questions', { questions: ['A?', 'B?', 'C?'] })

    expect(answer.failed).toBe(true)
    expect(answer.text).toBe(
      'You handed in 3 questions; the limit is 2 in a round. Choose the 2 whose answers would change the product most and call again. Nothing was taken.'
    )
    expect(discuss.qnaState().signals.Planner).toBeUndefined()
    // A list within the limit is taken.
    expect(callTool(discuss, 'Planner', 'ask_questions', { questions: ['A?', 'B?'] }).failed).toBe(
      undefined
    )
  })

  it('tells each agent where a round is among the rounds, and closes the questions after the last', () => {
    const discuss = limited({ maxRounds: 3 })

    const [first] = discuss.messagesAtStart(BRIEF)
    expect(first.text).toContain('- There are 3 rounds of questions; this is round 1.')
    expect(answerRound(discuss)).toContain('- This is round 2 of 3.')
    expect(answerRound(discuss)).toContain(
      '- This is round 3, the last round of questions: after it you cannot ask again. What is still open after it, you state in the plan.'
    )
    expect(discuss.qnaState().closed).toBeUndefined()

    const closing = answerRound(discuss)

    expect(closing).toContain('answered the questions of round 3, the last round of questions')
    expect(closing).toContain('The questions are closed: you cannot ask the user anything more.')
    expect(closing).toContain('state it there as an open point')
    expect(closing).toContain('`read_whiteboard`')
    expect(discuss.qnaState().closed).toBe('rounds')
  })

  it('expects each agent to read the answers of the last round, and reminds the one that did not', () => {
    const discuss = limited({ maxRounds: 1 })
    discuss.messagesAtStart(BRIEF)
    callTool(discuss, 'Planner', 'ask_questions', { questions: ['Who buys the tea?'] })
    discuss.messagesAfterMergeRequest()
    const [closing] = discuss.messagesAfterUserAnswers(['Tea lovers.'])

    expect(closing.expects?.hasAgentAnswered()).toBe(false)
    expect(closing.expects?.reminder).toBe(
      'You ended your turn without reading the answers of round 1, the last round. Call `read_whiteboard` on the `aivengers` server now, then reply with one short line.'
    )

    // The call counts at once for the reminder, and for the user once the turn is over.
    callToolInTurn(discuss, closing.agent, 'read_whiteboard')
    expect(closing.expects?.hasAgentAnswered()).toBe(true)
    expect(discuss.qnaState().readBy).toEqual([])
    discuss.messagesAfterAgentTurn(closing.agent, { outcome: 'done' })
    expect(discuss.qnaState().readBy).toEqual([closing.agent])
    expect(closing.expects?.hasAgentAnswered()).toBe(true)
  })

  it('takes nothing from an agent once the questions are closed, but lets it read the answers', () => {
    const discuss = limited({ maxRounds: 1 })
    const [first] = discuss.messagesAtStart(BRIEF)
    expect(first.text).toContain('- This is the only round of questions')
    answerRound(discuss)

    expect(callTool(discuss, 'Planner', 'read_whiteboard').text).toContain('Tea lovers.')
    expect(discuss.qnaState().readBy).toEqual(['Planner'])
    for (const tool of ['ask_questions', 'no_questions']) {
      const answer = callTool(discuss, 'Planner', tool, { questions: ['Who pays?'] })
      expect(answer.failed).toBe(true)
      expect(answer.text).toContain('The questions are closed')
    }
    expect(discuss.qnaState().signals).toEqual({})
  })

  it('stays closed in a kept session opened again', () => {
    const whiteboard = new Whiteboard(BRIEF.goal, [
      [{ question: 'Who buys the tea?', askedBy: ['Planner'], answer: 'Tea lovers.' }]
    ])

    const again = new GreenfieldDiscuss({
      agents: BRIEF.agents.map((agent) => agent.name),
      whiteboard,
      limits: { maxRounds: 1 }
    })

    expect(again.qnaState().closed).toBe('rounds')
  })
})

describe('GreenfieldDiscuss: the language of the user', () => {
  it('tells an agent in every message to write in the language the user writes in', () => {
    board = new Whiteboard(BRIEF.goal)
    const discuss = new GreenfieldDiscuss({
      agents: BRIEF.agents.map((agent) => agent.name),
      whiteboard: board,
      limits: { maxRounds: 2 }
    })
    const rule = 'in the language the user writes in'
    const answerRound = (): string => {
      if (discuss.qnaState().round > 1) callTool(discuss, 'Planner', 'read_whiteboard')
      callTool(discuss, 'Planner', 'ask_questions', { questions: ['Who buys the tea?'] })
      discuss.messagesAfterMergeRequest()
      return discuss.messagesAfterUserAnswers(['Tea lovers.'])[0].text
    }

    // The first round, the next round, and the message that closes the questions.
    expect(discuss.messagesAtStart(BRIEF)[0].text).toContain(rule)
    expect(answerRound()).toContain(rule)
    const closing = answerRound()
    expect(closing).toContain('The questions are closed')
    expect(closing).toContain(rule)
  })
})

describe('GreenfieldDiscuss: what each message expects', () => {
  it('expects of an agent that discusses its questions, or that it has none, for the round', () => {
    const discuss = makeDiscuss()
    const [planner, critic] = discuss.messagesAtStart(BRIEF)

    expect(planner.expects!.hasAgentAnswered()).toBe(false)
    expect(planner.expects!.reminder).toContain('nothing from you for round 1')
    expect(planner.expects!.reminder).toContain('`ask_questions`')
    expect(planner.expects!.reminder).toContain('`no_questions`')

    callTool(discuss, 'Planner', 'ask_questions', { questions: ['Who buys the tea?'] })
    callTool(discuss, 'Critic', 'no_questions')

    expect(planner.expects!.hasAgentAnswered()).toBe(true)
    expect(critic.expects!.hasAgentAnswered()).toBe(true)
  })

  it('does not take a refused call for an answer', () => {
    board = new Whiteboard(BRIEF.goal)
    const discuss = new GreenfieldDiscuss({
      agents: BRIEF.agents.map((agent) => agent.name),
      whiteboard: board,
      limits: { maxQuestions: 1 }
    })
    const [planner] = discuss.messagesAtStart(BRIEF)

    callTool(discuss, 'Planner', 'ask_questions', { questions: ['A?', 'B?'] })

    expect(planner.expects!.hasAgentAnswered()).toBe(false)
  })

  it('owes nothing for a round once the user answered it', () => {
    const discuss = makeDiscuss()
    const [, critic] = discuss.messagesAtStart(BRIEF)
    callTool(discuss, 'Planner', 'ask_questions', { questions: ['Who buys the tea?'] })
    discuss.messagesAfterMergeRequest()

    const [next] = discuss.messagesAfterUserAnswers(['Tea lovers.'])

    // Critic never answered round 1, and is not reminded of it any more.
    expect(critic.expects!.hasAgentAnswered()).toBe(true)
    // The next round is owed anew.
    expect(next.expects!.hasAgentAnswered()).toBe(false)
    expect(next.expects!.reminder).toContain('round 2')
  })

  it('expects of the secretary the merged list, then its decisions', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)

    const [merge] = discuss.messagesAfterMergeRequest()
    expect(merge.expects!.hasAgentAnswered()).toBe(false)
    expect(merge.expects!.reminder).toContain('`submit_questions`')
    callTool(discuss, 'Secretary', 'submit_questions', MERGED)
    expect(merge.expects!.hasAgentAnswered()).toBe(true)

    const [decide] = discuss.messagesAfterDecideRequest([0], ['', ''])
    expect(decide.expects!.hasAgentAnswered()).toBe(false)
    expect(decide.expects!.reminder).toContain('`submit_decisions`')
    callTool(discuss, 'Secretary', 'submit_decisions', {
      decisions: [{ question: 1, decision: 'Tea lovers.', reason: 'R.' }]
    })
    expect(decide.expects!.hasAgentAnswered()).toBe(true)
  })
})

describe('GreenfieldDiscuss: no agent has a question left', () => {
  it('says the questions are over when every agent has none, and opens them when one asks after all', () => {
    const discuss = makeDiscuss('Secretary')
    discuss.messagesAtStart(BRIEF)
    callTool(discuss, 'Planner', 'no_questions')
    callTool(discuss, 'Critic', 'no_questions')
    expect(discuss.qnaState().closed).toBeUndefined()

    callTool(discuss, 'Builder', 'no_questions')
    expect(discuss.qnaState().closed).toBe('no-questions')

    // The user wrote to one agent, and it asks after all.
    expect(
      callTool(discuss, 'Builder', 'ask_questions', { questions: ['Who pays?'] }).failed
    ).toBeUndefined()
    expect(discuss.qnaState().closed).toBeUndefined()
  })
})

describe('GreenfieldDiscuss: answers the user changes', () => {
  const DONE = { outcome: 'done' } as const
  const CHANGE = [{ round: 0, question: 1, answer: ' Yes, to Japan. ' }]
  const CONFLICT = {
    round: 1,
    question: 1,
    conflicts_with: 'Round 1, question 2: Yes, to Japan.',
    reason: 'Tea lovers at home cannot be the only buyers of a shop that sells abroad.',
    proposed_answer: 'Tea lovers at home and in Japan.'
  }

  /** A session whose first round the user answered. */
  function answered(secretary: string | undefined = 'Secretary'): GreenfieldDiscuss {
    const discuss = makeDiscuss(secretary)
    handInFirstRound(discuss)
    discuss.messagesAfterMergeRequest()
    if (secretary !== undefined) callTool(discuss, secretary, 'submit_questions', MERGED)
    discuss.messagesAfterUserAnswers(
      discuss.qnaState().list!.questions.map((_, index) => (index === 1 ? 'No.' : 'Tea lovers.'))
    )
    return discuss
  }

  it('hands the changes to the secretary first, and writes nothing', () => {
    const discuss = answered()

    const messages = discuss.messagesAfterChangeRequest(CHANGE)

    expect(messages.map((message) => message.agent)).toEqual(['Secretary'])
    const { text } = messages[0]
    expect(text).toContain('The user wants to change 1 answer on the whiteboard.')
    expect(text).toContain(
      '<changes>\nRound 1, question 2: Is it sold abroad?\nBefore: No.\nNow: Yes, to Japan.\n</changes>'
    )
    // The whiteboard as it will be, not as it is.
    expect(text).toContain('Answer (changed by the user): Yes, to Japan.\nBefore: No.')
    // The goal is not up for change: an answer that contradicts it is a conflict.
    expect(text).toContain('No answer may contradict it.')
    expect(text).toContain(
      'raise it on that changed answer, with the goal as what it conflicts with'
    )
    expect(text).toContain('`raise_conflicts`')
    expect(text).toContain('`no_conflicts`')
    expect(text).toContain('in the language the user writes in')
    expect(text).not.toContain('You raised conflicts on an earlier version')
    expect(board.readAnsweredRounds()[0][1].answer).toBe('No.')
    expect(discuss.qnaState().review).toEqual({
      changes: [{ round: 0, question: 1, answer: 'Yes, to Japan.' }],
      reviewing: true
    })
    expect(messages[0].expects!.hasAgentAnswered()).toBe(false)
    expect(messages[0].expects!.reminder).toContain('without saying whether the changes conflict')
  })

  it('writes the changes when the secretary found no conflict, once its turn is over', () => {
    const discuss = answered()
    const [review] = discuss.messagesAfterChangeRequest(CHANGE)

    expect(callToolInTurn(discuss, 'Secretary', 'no_conflicts').failed).toBeUndefined()
    expect(review.expects!.hasAgentAnswered()).toBe(true)
    // Its turn still runs: nothing is written, and no agent could be told.
    expect(board.readAnsweredRounds()[0][1].answer).toBe('No.')

    const messages = discuss.messagesAfterAgentTurn('Secretary', DONE)

    expect(board.readAnsweredRounds()[0][1]).toMatchObject({
      answer: 'Yes, to Japan.',
      before: 'No.',
      changedByUser: true
    })
    expect(messages.map((message) => message.agent)).toEqual(['Planner', 'Critic', 'Builder'])
    expect(messages[0].text).toContain('The user changed an answer on the whiteboard:')
    expect(messages[0].text).toContain(
      'Round 1, question 2: Is it sold abroad?\nBefore: No.\nNow: Yes, to Japan.'
    )
    expect(messages[0].text).toContain('This message opens no round of questions')
    // The round that runs is as it was, and nothing waits any more.
    expect(discuss.qnaState()).toEqual({ round: 2, signals: {}, readBy: [], merging: false })
    // Each agent owes a new reading of the whiteboard.
    callTool(discuss, 'Critic', 'read_whiteboard')
    expect(messages[0].expects!.hasAgentAnswered()).toBe(false)
    expect(messages[1].expects!.hasAgentAnswered()).toBe(true)
    expect(messages[0].expects!.reminder).toContain('without reading the whiteboard again')
  })

  it('shows the conflicts the secretary raised once its turn is over, and writes nothing', () => {
    const discuss = answered()
    const [review] = discuss.messagesAfterChangeRequest(CHANGE)

    expect(
      callToolInTurn(discuss, 'Secretary', 'raise_conflicts', { conflicts: [CONFLICT] }).failed
    ).toBeUndefined()
    expect(review.expects!.hasAgentAnswered()).toBe(true)
    // Not before its turn is over: the user could not send it anything yet.
    expect(discuss.qnaState().review).toEqual({
      changes: [{ round: 0, question: 1, answer: 'Yes, to Japan.' }],
      reviewing: true
    })

    expect(discuss.messagesAfterAgentTurn('Secretary', DONE)).toEqual([])

    expect(discuss.qnaState().review).toEqual({
      changes: [{ round: 0, question: 1, answer: 'Yes, to Japan.' }],
      reviewing: false,
      conflicts: [
        {
          round: 0,
          question: 0,
          conflictsWith: CONFLICT.conflicts_with,
          reason: CONFLICT.reason,
          proposedAnswer: CONFLICT.proposed_answer
        }
      ]
    })
    expect(board.readAnsweredRounds()[0][1].answer).toBe('No.')
  })

  it('has the secretary check again what the user sends after a conflict', () => {
    const discuss = answered()
    discuss.messagesAfterChangeRequest(CHANGE)
    callToolInTurn(discuss, 'Secretary', 'raise_conflicts', { conflicts: [CONFLICT] })
    discuss.messagesAfterAgentTurn('Secretary', DONE)

    const [again] = discuss.messagesAfterChangeRequest([
      ...CHANGE,
      { round: 0, question: 0, answer: 'Tea lovers at home and in Japan.' }
    ])

    expect(again.text).toContain('The user wants to change 2 answers on the whiteboard.')
    expect(again.text).toContain('You raised conflicts on an earlier version of these changes.')
    expect(discuss.qnaState().review).toEqual({
      changes: [
        { round: 0, question: 1, answer: 'Yes, to Japan.' },
        { round: 0, question: 0, answer: 'Tea lovers at home and in Japan.' }
      ],
      reviewing: true
    })
    callToolInTurn(discuss, 'Secretary', 'no_conflicts')
    expect(discuss.messagesAfterAgentTurn('Secretary', DONE)).toHaveLength(3)
    expect(board.readAnsweredRounds()[0].map((one) => one.answer)).toEqual([
      'Tea lovers at home and in Japan.',
      'Yes, to Japan.'
    ])
  })

  it('refuses conflicts that name no answer, name one twice, or lack a field', () => {
    const discuss = answered()
    discuss.messagesAfterChangeRequest(CHANGE)

    expect(callToolInTurn(discuss, 'Secretary', 'raise_conflicts', { conflicts: [] })).toEqual({
      text: 'The list is empty. If nothing conflicts, call `no_conflicts` instead.',
      failed: true
    })
    expect(
      callToolInTurn(discuss, 'Secretary', 'raise_conflicts', {
        conflicts: [
          { ...CONFLICT, round: 4 },
          CONFLICT,
          { ...CONFLICT, reason: ' ' },
          { ...CONFLICT, question: 2, proposed_answer: '' }
        ]
      })
    ).toEqual({
      text: [
        'Nothing was taken. Fix this and call again:',
        'Item 1: there is no round 4, question 1.',
        'Item 3: round 1, question 1 is named twice.',
        'Item 4: "proposed_answer" is empty.'
      ].join('\n'),
      failed: true
    })
    expect(callToolInTurn(discuss, 'Secretary', 'raise_conflicts', {}).failed).toBe(true)
  })

  it('takes no word of the secretary when no change is being checked', () => {
    const discuss = answered()

    for (const tool of ['raise_conflicts', 'no_conflicts']) {
      expect(callToolInTurn(discuss, 'Secretary', tool, { conflicts: [CONFLICT] })).toEqual({
        text: 'No change to the whiteboard is being checked now.',
        failed: true
      })
    }
  })

  it('says why when the secretary ended its turn without a word, and lets the user save anyway', () => {
    const discuss = answered()
    discuss.messagesAfterChangeRequest(CHANGE)

    expect(() => discuss.messagesAfterSaveRequest()).toThrow(
      'The secretary is checking the changes now.'
    )
    expect(() => discuss.dropAnswerChanges()).toThrow('The secretary is checking the changes now.')
    discuss.messagesAfterAgentTurn('Secretary', { outcome: 'failed', error: 'No network.' })

    expect(discuss.qnaState().review).toEqual({
      changes: [{ round: 0, question: 1, answer: 'Yes, to Japan.' }],
      reviewing: false,
      problem: 'The secretary could not check the changes: No network.'
    })

    const messages = discuss.messagesAfterSaveRequest()

    expect(messages.map((message) => message.agent)).toEqual(['Planner', 'Critic', 'Builder'])
    expect(board.readAnsweredRounds()[0][1].answer).toBe('Yes, to Japan.')
    expect(discuss.qnaState().review).toBeUndefined()
    expect(() => discuss.messagesAfterSaveRequest()).toThrow('No change to the whiteboard waits.')
  })

  it('drops the changes that wait, and leaves the whiteboard as it is', () => {
    const discuss = answered()
    discuss.messagesAfterChangeRequest(CHANGE)
    callToolInTurn(discuss, 'Secretary', 'raise_conflicts', { conflicts: [CONFLICT] })
    discuss.messagesAfterAgentTurn('Secretary', DONE)

    discuss.dropAnswerChanges()

    expect(discuss.qnaState().review).toBeUndefined()
    expect(board.readAnsweredRounds()[0][1].answer).toBe('No.')
    expect(() => discuss.dropAnswerChanges()).toThrow('No change to the whiteboard waits.')
  })

  it('takes no changes while questions wait, and merges none while changes wait', () => {
    const discuss = answered()
    callTool(discuss, 'Planner', 'read_whiteboard')
    callTool(discuss, 'Planner', 'ask_questions', { questions: ['Who pays?'] })
    discuss.messagesAfterChangeRequest(CHANGE)

    expect(() => discuss.messagesAfterMergeRequest()).toThrow(
      'Changes to the whiteboard wait: save or drop them first.'
    )
    expect(() => discuss.messagesAfterChangeRequest(CHANGE)).toThrow(
      'The secretary is checking the changes now.'
    )
    callToolInTurn(discuss, 'Secretary', 'no_conflicts')
    discuss.messagesAfterAgentTurn('Secretary', DONE)

    discuss.messagesAfterMergeRequest()
    expect(() =>
      discuss.messagesAfterChangeRequest([{ round: 0, question: 0, answer: 'Shops.' }])
    ).toThrow('Questions wait for your answers: send them first, then change the whiteboard.')
  })

  it('takes no change that cannot be written', () => {
    const discuss = answered()

    expect(() => discuss.messagesAfterChangeRequest([])).toThrow('Nothing is changed.')
    expect(() =>
      discuss.messagesAfterChangeRequest([{ round: 0, question: 1, answer: ' ' }])
    ).toThrow('The answer is empty')
    expect(() =>
      discuss.messagesAfterChangeRequest([{ round: 3, question: 0, answer: 'X.' }])
    ).toThrow('This question is not on the whiteboard.')
    expect(discuss.qnaState().review).toBeUndefined()
  })

  it('goes on with the changes that waited in a session opened again', () => {
    const discuss = answered()
    discuss.messagesAfterChangeRequest(CHANGE)
    callToolInTurn(discuss, 'Secretary', 'raise_conflicts', { conflicts: [CONFLICT] })
    discuss.messagesAfterAgentTurn('Secretary', DONE)

    const again = new GreenfieldDiscuss({
      agents: ['Planner', 'Critic', 'Builder'],
      whiteboard: board,
      secretary: 'Secretary',
      kept: discuss.qnaState()
    })

    expect(again.qnaState().review).toEqual(discuss.qnaState().review)
    expect(again.messagesAfterSaveRequest()).toHaveLength(3)
  })
})

describe('GreenfieldDiscuss: nothing counts before the turn is over', () => {
  const DONE = { outcome: 'done' } as const

  it('shows what an agent handed in only when its turn ended, however it ended', () => {
    const discuss = makeDiscuss('Secretary')
    const [planner] = discuss.messagesAtStart(BRIEF)
    const changes = vi.fn()
    discuss.listenToChanges(changes)

    expect(
      callToolInTurn(discuss, 'Planner', 'ask_questions', { questions: ['Who buys the tea?'] })
        .failed
    ).toBeUndefined()

    // Taken, but the turn still runs: nothing shows, and nothing can be merged.
    expect(discuss.qnaState().signals).toEqual({})
    expect(changes).not.toHaveBeenCalled()
    expect(() => discuss.messagesAfterMergeRequest()).toThrow(
      'No agent has handed in a question in this round.'
    )
    // The orchestrator does not remind it: it did hand in.
    expect(planner.expects!.hasAgentAnswered()).toBe(true)

    // A later call in the same turn takes the place of the earlier one.
    expect(
      callToolInTurn(discuss, 'Planner', 'ask_questions', { questions: ['Who pays?'] }).text
    ).toContain('They take the place of what you handed in before')

    discuss.messagesAfterAgentTurn('Planner', { outcome: 'failed', error: 'No network.' })

    expect(discuss.qnaState().signals).toEqual({
      Planner: { kind: 'asked', questions: ['Who pays?'] }
    })
    expect(changes).toHaveBeenCalledTimes(1)
  })

  it('lets an agent read the whiteboard and hand in within one turn of a later round', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)
    discuss.messagesAfterMergeRequest()
    callTool(discuss, 'Secretary', 'submit_questions', MERGED)
    discuss.messagesAfterUserAnswers(['Tea lovers.', 'No.'])

    callToolInTurn(discuss, 'Planner', 'read_whiteboard')
    expect(discuss.qnaState().readBy).toEqual([])
    expect(callToolInTurn(discuss, 'Planner', 'no_questions').failed).toBeUndefined()
    expect(discuss.qnaState().signals).toEqual({})

    discuss.messagesAfterAgentTurn('Planner', DONE)

    expect(discuss.qnaState()).toMatchObject({
      readBy: ['Planner'],
      signals: { Planner: { kind: 'none' } }
    })
  })

  it('shows the merged list and the decisions only when the turn of the secretary ended', () => {
    const discuss = makeDiscuss('Secretary')
    handInFirstRound(discuss)
    const [merge] = discuss.messagesAfterMergeRequest()

    expect(callToolInTurn(discuss, 'Secretary', 'submit_questions', MERGED).failed).toBeUndefined()
    expect(discuss.qnaState()).toMatchObject({ merging: true })
    expect(discuss.qnaState().list).toBeUndefined()
    expect(merge.expects!.hasAgentAnswered()).toBe(true)

    discuss.messagesAfterAgentTurn('Secretary', DONE)

    expect(discuss.qnaState().merging).toBe(false)
    expect(discuss.qnaState().list!.questions).toHaveLength(2)
    expect(discuss.qnaState().list!.problem).toBeUndefined()

    const [decide] = discuss.messagesAfterDecideRequest([1], ['Tea lovers.', ''])
    callToolInTurn(discuss, 'Secretary', 'submit_decisions', {
      decisions: [{ question: 2, decision: 'No.', reason: 'It is simple.' }]
    })
    expect(discuss.qnaState().list).toMatchObject({ deciding: [1] })
    expect(discuss.qnaState().list!.decisions).toBeUndefined()
    expect(decide.expects!.hasAgentAnswered()).toBe(true)
    // The user cannot send while it still works.
    expect(() => discuss.messagesAfterUserAnswers(['Tea lovers.', 'No.'])).toThrow()

    discuss.messagesAfterAgentTurn('Secretary', DONE)

    expect(discuss.qnaState().list!.deciding).toBeUndefined()
    expect(discuss.qnaState().list!.decisions).toEqual({
      1: { answer: 'No.', reason: 'It is simple.' }
    })
    expect(discuss.qnaState().list!.decideProblem).toBeUndefined()
  })
})
