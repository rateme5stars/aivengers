import { describe, expect, it } from 'vitest'
import {
  checkMergedQuestions,
  readAgentQuestions,
  readEveryAgentQuestions,
  unmergedQuestions,
  type AskedQuestion
} from './questions'

describe('readAgentQuestions', () => {
  it('reads the numbered questions under the header, each with an id', () => {
    const reply = 'Questions for the user:\n1. Who buys the tea?\n2. Is it sold abroad?'

    expect(readAgentQuestions('Planner', reply)).toEqual([
      { id: 'Planner#1', agent: 'Planner', text: 'Who buys the tea?' },
      { id: 'Planner#2', agent: 'Planner', text: 'Is it sold abroad?' }
    ])
  })

  it('stops at the constraints, and numbers the questions itself', () => {
    const reply = [
      'Questions for the user:',
      '',
      '3) Who buys the tea?',
      '7) Is it sold abroad?',
      '',
      'Constraints from the user:',
      '1. Frontend in ReactJS'
    ].join('\n')

    expect(readAgentQuestions('Critic', reply).map((question) => question.id)).toEqual([
      'Critic#1',
      'Critic#2'
    ])
  })

  it('reads a header an agent dressed up, whatever came before it', () => {
    const reply = 'Here is what I need.\n\n**Questions for the user:**\n1. Who buys the tea?'

    expect(readAgentQuestions('Planner', reply)).toHaveLength(1)
    expect(readAgentQuestions('Planner', '## questions for the user\n1. Who?')).toHaveLength(1)
  })

  it('reads no question from an agent that asked none', () => {
    expect(readAgentQuestions('Planner', 'No questions.')).toEqual([])
    expect(readAgentQuestions('Planner', '')).toEqual([])
    // A list without the header is not a list of questions.
    expect(readAgentQuestions('Planner', '1. Who buys the tea?')).toEqual([])
    expect(
      readAgentQuestions('Planner', 'No questions.\nConstraints from the user:\n1. NextJS')
    ).toEqual([])
  })

  it('reads the questions of every agent, in the order of the agents', () => {
    const replies = new Map([
      ['Planner', 'Questions for the user:\n1. Who buys the tea?'],
      ['Critic', 'No questions.'],
      ['Builder', 'Questions for the user:\n1. Is it sold abroad?\n2. Who are the buyers?']
    ])

    expect(readEveryAgentQuestions(replies).map((question) => question.id)).toEqual([
      'Planner#1',
      'Builder#1',
      'Builder#2'
    ])
  })
})

const ASKED: AskedQuestion[] = [
  { id: 'Planner#1', agent: 'Planner', text: 'Who buys the tea?' },
  { id: 'Critic#1', agent: 'Critic', text: 'Is it sold abroad?' },
  { id: 'Builder#1', agent: 'Builder', text: 'Who are the buyers?' }
]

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
