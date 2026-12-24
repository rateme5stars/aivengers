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
