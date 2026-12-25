import { describe, expect, it } from 'vitest'
import {
  checkMergedQuestions,
  numberQuestions,
  sortByAgentCount,
  unmergedQuestions,
  type AskedQuestion
} from './questions'

describe('numberQuestions', () => {
  it('gives each question an agent handed in its id, in order', () => {
    expect(numberQuestions('Planner', ['Who buys the tea?', 'Is it sold abroad?'])).toEqual([
      { id: 'Planner#1', agent: 'Planner', text: 'Who buys the tea?' },
      { id: 'Planner#2', agent: 'Planner', text: 'Is it sold abroad?' }
    ])
  })
})

const ASKED: AskedQuestion[] = [
  { id: 'Planner#1', agent: 'Planner', text: 'Who buys the tea?' },
  { id: 'Critic#1', agent: 'Critic', text: 'Is it sold abroad?' },
  { id: 'Builder#1', agent: 'Builder', text: 'Who are the buyers?' }
]

describe('sortByAgentCount', () => {
  it('puts the question most agents asked first, and keeps the order of the others', () => {
    const one = { text: 'A?', sources: ['Planner#1'], askedBy: ['Planner'] }
    const three = { text: 'B?', sources: [], askedBy: ['Planner', 'Critic', 'Builder'] }
    const alsoOne = { text: 'C?', sources: ['Critic#2'], askedBy: ['Critic'] }
    const two = { text: 'D?', sources: [], askedBy: ['Critic', 'Builder'] }
    const given = [one, three, alsoOne, two]

    expect(sortByAgentCount(given)).toEqual([three, two, one, alsoOne])
    // The list given is left as it was.
    expect(given).toEqual([one, three, alsoOne, two])
  })
})

describe('checkMergedQuestions', () => {
  it('takes a list where every question is in exactly one item, and works out who asked', () => {
    const checked = checkMergedQuestions(ASKED, [
      { text: 'Is it sold abroad?', sources: ['Critic#1'] },
      { text: ' Who buys the tea? ', sources: ['Builder#1', 'Planner#1'] }
    ])

    expect(checked).toEqual({
      merged: [
        { text: 'Is it sold abroad?', sources: ['Critic#1'], askedBy: ['Critic'] },
        // In the order of the session, whatever the order of the sources.
        {
          text: 'Who buys the tea?',
          sources: ['Builder#1', 'Planner#1'],
          askedBy: ['Planner', 'Builder']
        }
      ]
    })
  })

  it('keeps the answers the secretary suggests, each once, and refuses too many or an empty one', () => {
    const taken = checkMergedQuestions(ASKED, [
      {
        text: 'Is it sold abroad?',
        sources: ['Critic#1'],
        suggestedAnswers: [' Yes. ', 'No.', 'Yes.']
      },
      { text: 'Who buys the tea?', sources: ['Builder#1', 'Planner#1'], suggestedAnswers: [] }
    ])
    expect(taken).toMatchObject({
      merged: [{ text: 'Is it sold abroad?', suggestedAnswers: ['Yes.', 'No.'] }, {}]
    })
    expect('merged' in taken && taken.merged[1]).not.toHaveProperty('suggestedAnswers')

    const refused = checkMergedQuestions(ASKED, [
      { text: 'Is it sold abroad?', sources: ['Critic#1'], suggestedAnswers: ['A', 'B', 'C', 'D'] },
      { text: 'Who buys the tea?', sources: ['Builder#1', 'Planner#1'], suggestedAnswers: [' '] }
    ])
    expect(refused).toEqual({
      problems: [
        'Item 1 has 4 suggested answers: give 3 at most.',
        'Item 2 has an empty suggested answer.'
      ]
    })
  })

  it('says which question was dropped', () => {
    const checked = checkMergedQuestions(ASKED, [
      { text: 'Who buys the tea?', sources: ['Planner#1', 'Builder#1'] }
    ])

    expect(checked).toEqual({ problems: ['These ids are in no item: Critic#1.'] })
  })

  it('says which question is there twice, and which nobody asked', () => {
    const checked = checkMergedQuestions(ASKED, [
      { text: 'Who buys the tea?', sources: ['Planner#1', 'Builder#1'] },
      { text: 'Is it sold abroad?', sources: ['Critic#1', 'Planner#1'] },
      { text: 'What does it cost?', sources: ['Grok#1'] }
    ])

    expect(checked).toEqual({
      problems: [
        'Item 3 names "Grok#1", which is not an id of the list.',
        'These ids are in more than one place: Planner#1.'
      ]
    })
  })

  it('refuses an item without text or without a source', () => {
    const checked = checkMergedQuestions(ASKED.slice(0, 1), [
      { text: '  ', sources: ['Planner#1'] },
      { text: 'What does it cost?', sources: [] }
    ])

    expect(checked).toEqual({
      problems: ['Item 1 has no text.', 'Item 2 names no source id.']
    })
  })

  it('gives each question alone when nobody merged them', () => {
    expect(unmergedQuestions(ASKED.slice(0, 2))).toEqual([
      { text: 'Who buys the tea?', sources: ['Planner#1'], askedBy: ['Planner'] },
      { text: 'Is it sold abroad?', sources: ['Critic#1'], askedBy: ['Critic'] }
    ])
  })
})
