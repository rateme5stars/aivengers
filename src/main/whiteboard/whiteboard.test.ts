import { describe, expect, it } from 'vitest'
import { READ_WHITEBOARD_TOOL, Whiteboard, whiteboardTool } from './whiteboard'

describe('Whiteboard', () => {
  it('holds the goal, and says that nothing is answered yet', () => {
    const board = new Whiteboard('A shop that sells tea.')

    expect(board.readGoal()).toBe('A shop that sells tea.')
    expect(board.readAsText()).toBe(
      [
        '# Whiteboard',
        '',
        '## Goal',
        '',
        'A shop that sells tea.',
        '',
        '## Questions and answers',
        '',
        'The user has answered no question yet.'
      ].join('\n')
    )
  })

  it('keeps each round of answers word for word, with who asked', () => {
    const board = new Whiteboard('A shop that sells tea.')

    expect(
      board.writeAnsweredQuestions([
        { question: 'Who buys the tea?', askedBy: ['Planner', 'Critic'], answer: ' Tea lovers. ' },
        { question: 'Is it sold abroad?', askedBy: ['Critic'], answer: '' }
      ])
    ).toBe(1)
    expect(
      board.writeAnsweredQuestions([
        { question: 'In which currency?', askedBy: ['Planner'], answer: 'Dong.' }
      ])
    ).toBe(2)

    expect(board.readAsText().split('## Questions and answers\n')[1]).toBe(
      [
        '',
        '### Round 1',
        '',
        'Q1. Who buys the tea?',
        'Asked by: Planner, Critic',
        'Answer: Tea lovers.',
        '',
        'Q2. Is it sold abroad?',
        'Asked by: Critic',
        'Answer: (the user gave no answer)',
        '',
        '### Round 2',
        '',
        'Q1. In which currency?',
        'Asked by: Planner',
        'Answer: Dong.'
      ].join('\n')
    )
    expect(board.readAnsweredRounds()).toHaveLength(2)
    // The window gets the same, as data.
    expect(board.readAsView()).toMatchObject({
      goal: 'A shop that sells tea.',
      rounds: [[{ answer: ' Tea lovers. ' }, { answer: '' }], [{ question: 'In which currency?' }]]
    })
  })

  it('starts with the rounds kept before, and says when it changed', () => {
    const kept = [[{ question: 'Who buys the tea?', askedBy: ['Planner'], answer: 'Tea lovers.' }]]
    let changes = 0
    const board = new Whiteboard('A shop that sells tea.', kept, () => (changes += 1))

    expect(board.readAnsweredRounds()).toEqual(kept)
    expect(changes).toBe(0)
    expect(
      board.writeAnsweredQuestions([
        { question: 'In which currency?', askedBy: ['Planner'], answer: 'Dong.' }
      ])
    ).toBe(2)
    expect(changes).toBe(1)
    // What was given is left as it was.
    expect(kept).toHaveLength(1)
  })

  it('is read by an agent with a tool', () => {
    const board = new Whiteboard('A shop that sells tea.')
    const tool = whiteboardTool(board)

    expect(tool.name).toBe(READ_WHITEBOARD_TOOL)
    expect(tool.call({})).toEqual({ text: board.readAsText() })
  })
})

describe('Whiteboard: an answer the user changes', () => {
  /** A whiteboard with one round: one answer of the user, one of the secretary. */
  function answered(onChange: () => void = () => {}): Whiteboard {
    const board = new Whiteboard('A shop that sells tea.', [], onChange)
    board.writeAnsweredQuestions([
      { question: 'Who buys the tea?', askedBy: ['Planner'], answer: 'Tea lovers.' },
      {
        question: 'Is it sold abroad?',
        askedBy: ['Critic'],
        answer: 'No.',
        decidedBySecretary: true
      }
    ])
    return board
  }

  it('keeps what the answer was, marks the change, and says that it changed', () => {
    let changes = 0
    const board = answered(() => (changes += 1))
    changes = 0

    const changed = board.changeAnswer(0, 1, ' Yes, to Japan. ')

    expect(changed).toEqual({
      question: 'Is it sold abroad?',
      askedBy: ['Critic'],
      answer: 'Yes, to Japan.',
      before: 'No.',
      changedByUser: true
    })
    expect(changes).toBe(1)
    expect(board.readAnsweredRounds()[0][1]).toEqual(changed)
    const text = board.readAsText()
    expect(text).toContain('Answer (changed by the user): Yes, to Japan.\nBefore: No.')
    // It is the user's own answer now.
    expect(text).not.toContain('decided by the secretary')
    expect(text).toContain('Answer: Tea lovers.')
  })

  it('keeps only the answer just before, when one is changed twice', () => {
    const board = answered()
    board.changeAnswer(0, 0, 'Shops.')

    expect(board.changeAnswer(0, 0, 'Shops and cafés.').before).toBe('Shops.')
  })

  it('changes nothing for a question that is not there, an empty answer, or the same one', () => {
    const board = answered()

    expect(() => board.changeAnswer(1, 0, 'X.')).toThrow('This question is not on the whiteboard.')
    expect(() => board.changeAnswer(0, 5, 'X.')).toThrow('This question is not on the whiteboard.')
    expect(() => board.changeAnswer(0, 0, '  ')).toThrow('The answer is empty')
    expect(() => board.changeAnswer(0, 0, ' Tea lovers. ')).toThrow('the same as before')
    expect(board.readAnsweredRounds()[0][0].changedByUser).toBeUndefined()
  })

  it('shows the whiteboard as the changes would make it, without writing them', () => {
    const board = answered()

    const text = board.previewChanges([
      { round: 0, question: 0, answer: 'Shops.' },
      { round: 0, question: 1, answer: 'Yes.' }
    ])

    expect(text).toContain('Answer (changed by the user): Shops.\nBefore: Tea lovers.')
    expect(text).toContain('Answer (changed by the user): Yes.\nBefore: No.')
    expect(board.readAsText()).toContain('Answer: Tea lovers.')
    expect(() => board.previewChanges([{ round: 0, question: 0, answer: ' ' }])).toThrow(
      'The answer is empty'
    )
    expect(() =>
      board.previewChanges([
        { round: 0, question: 0, answer: 'A.' },
        { round: 0, question: 0, answer: 'B.' }
      ])
    ).toThrow('Two changes are for the same question.')
  })
})

describe('Whiteboard: the notes', () => {
  it('keeps the notes of the user and of the agents, each with a number of its own', () => {
    let changes = 0
    const board = new Whiteboard('', [], () => (changes += 1))

    expect(board.writeNote('Planner', ' I own a.ts ')).toEqual({
      number: 1,
      by: 'Planner',
      text: 'I own a.ts'
    })
    board.writeNote('You', 'Use pnpm')
    board.removeNote(2)
    // The number of a note that was removed is not given again while a later one is there.
    board.writeNote('Critic', 'First')
    board.writeNote('Critic', 'Second')
    board.removeNote(2)

    expect(board.readNotes()).toEqual([
      { number: 1, by: 'Planner', text: 'I own a.ts' },
      { number: 3, by: 'Critic', text: 'Second' }
    ])
    expect(changes).toBe(6)
    expect(board.readAsView()).toEqual({ goal: '', rounds: [], notes: board.readNotes() })
  })

  it('refuses a note that is empty or too long, and a note that is not there', () => {
    const board = new Whiteboard('')

    expect(() => board.writeNote('You', '  ')).toThrow(
      'The note is empty: write what the others should read.'
    )
    expect(() => board.writeNote('You', 'x'.repeat(2001))).toThrow(
      'The note is too long: write 2000 characters at most.'
    )
    expect(() => board.removeNote(1)).toThrow('This note is not on the whiteboard.')
  })

  it('reads as its notes alone when the session has no goal', () => {
    const board = new Whiteboard('')

    expect(board.readAsText()).toBe('# Whiteboard\n\n## Notes\n\nNobody has written a note yet.')
    board.writeNote('You', 'Use pnpm')
    expect(board.readAsText()).toBe('# Whiteboard\n\n## Notes\n\nN1. By You: Use pnpm')
  })

  it('shows the notes after the questions of a session that has a goal, and none when there are none', () => {
    const board = new Whiteboard('A shop.', [], () => {}, [{ number: 4, by: 'You', text: 'Kept' }])

    expect(board.readAsText()).toBe(
      [
        '# Whiteboard',
        '',
        '## Goal',
        '',
        'A shop.',
        '',
        '## Questions and answers',
        '',
        'The user has answered no question yet.',
        '',
        '## Notes',
        '',
        'N4. By You: Kept'
      ].join('\n')
    )
    expect(new Whiteboard('A shop.').readAsText()).not.toContain('## Notes')
    expect(new Whiteboard('A shop.').readAsView()).toEqual({ goal: 'A shop.', rounds: [] })
  })
})
