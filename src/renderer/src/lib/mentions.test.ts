import { describe, expect, it } from 'vitest'
import { findMentionBefore, findOpenMention, splitByMentions } from './mentions'

const NAMES = ['Claude Code 1', 'Codex 1', 'Codex 10']

describe('splitByMentions', () => {
  it('leaves out of "@all" an agent that is not of everyone, unless it is named', () => {
    const names = ['A', 'B', 'C']
    expect(splitByMentions('@all go', names, ['A', 'B'])).toEqual([{ to: ['A', 'B'], text: 'go' }])
    expect(splitByMentions('@all @C go', names, ['A', 'B'])).toEqual([
      { to: ['A', 'B', 'C'], text: 'go' }
    ])
    expect(splitByMentions('@C come back', names, ['A', 'B'])).toEqual([
      { to: ['C'], text: 'come back' }
    ])
  })

  it('gives no part when the message names nobody', () => {
    expect(splitByMentions('Fix the test', NAMES)).toEqual([])
    expect(splitByMentions('@Nobody fix it', NAMES)).toEqual([])
    // An "@" inside a word is no name: an address is left alone.
    expect(splitByMentions('mail me@Codex 1 now', NAMES)).toEqual([])
  })

  it('reads a name with its spaces, whatever its case, and takes the longest that fits', () => {
    expect(splitByMentions('@codex 1 fix the test', NAMES)).toEqual([
      { to: ['Codex 1'], text: 'fix the test' }
    ])
    expect(splitByMentions('@Codex 10 run it', NAMES)).toEqual([
      { to: ['Codex 10'], text: 'run it' }
    ])
    expect(splitByMentions('@Codex 1x run it', NAMES)).toEqual([])
  })

  it('gives each agent what follows its name, up to the next name', () => {
    expect(splitByMentions('@Codex 1 do A @Claude Code 1: do B', NAMES)).toEqual([
      { to: ['Claude Code 1'], text: 'do B' },
      { to: ['Codex 1'], text: 'do A' }
    ])
  })

  it('gives names side by side the same words, as one part', () => {
    expect(splitByMentions(' @Codex 1, @Claude Code 1: fix the test', NAMES)).toEqual([
      { to: ['Claude Code 1', 'Codex 1'], text: 'fix the test' }
    ])
  })

  it('puts what stands before the first name ahead of the part of each agent', () => {
    expect(
      splitByMentions('Clean the login. @Codex 1 the server @Codex 10 the page', NAMES)
    ).toEqual([
      { to: ['Codex 1'], text: 'Clean the login.\n\nthe server' },
      { to: ['Codex 10'], text: 'Clean the login.\n\nthe page' }
    ])
  })

  it('joins the parts of an agent named twice', () => {
    expect(splitByMentions('@Codex 1 do A @Codex 10 do B @Codex 1 then C', NAMES)).toEqual([
      { to: ['Codex 1'], text: 'do A\n\nthen C' },
      { to: ['Codex 10'], text: 'do B' }
    ])
  })

  it('gives every agent what follows "@all", and each named agent its own part after it', () => {
    expect(splitByMentions('@all run the tests', NAMES)).toEqual([
      { to: ['Claude Code 1', 'Codex 1', 'Codex 10'], text: 'run the tests' }
    ])
    expect(splitByMentions('@All do A @Codex 1 do B', NAMES)).toEqual([
      { to: ['Claude Code 1', 'Codex 10'], text: 'do A' },
      { to: ['Codex 1'], text: 'do A\n\ndo B' }
    ])
    // Named beside "@all", an agent still gets the words once.
    expect(splitByMentions('@all @Codex 1 do A', NAMES)).toEqual([
      { to: ['Claude Code 1', 'Codex 1', 'Codex 10'], text: 'do A' }
    ])
    expect(() => splitByMentions('@Codex 1 do A @all', NAMES)).toThrow(
      'Write what every agent should do after the name.'
    )
    expect(splitByMentions('@allow it', NAMES)).toEqual([])
  })

  it('refuses a name with nothing after it', () => {
    expect(() => splitByMentions('@Codex 1', NAMES)).toThrow(
      'Write what Codex 1 should do after the name.'
    )
    expect(() => splitByMentions('@Codex 1 do A @Codex 10 @Claude Code 1 ', NAMES)).toThrow(
      'Write what Codex 10, Claude Code 1 should do after the name.'
    )
  })
})

describe('findOpenMention', () => {
  it('offers every name after a bare "@" that starts a word', () => {
    expect(findOpenMention('@', 1, NAMES)).toEqual({ at: 0, query: '', names: NAMES })
    expect(findOpenMention('@Codex 1 do A @', 15, NAMES)).toEqual({
      at: 14,
      query: '',
      names: NAMES
    })
  })

  it('offers the names that start with what is written, whatever its case', () => {
    expect(findOpenMention('@co', 3, NAMES)).toEqual({
      at: 0,
      query: 'co',
      names: ['Codex 1', 'Codex 10']
    })
    // Up to the caret only.
    expect(findOpenMention('@claude', 3, NAMES)?.names).toEqual(['Claude Code 1'])
  })

  it('offers nothing when no name fits, or the "@" is inside a word', () => {
    expect(findOpenMention('@x', 2, NAMES)).toBeUndefined()
    expect(findOpenMention('me@co', 5, NAMES)).toBeUndefined()
    expect(findOpenMention('no name here', 5, NAMES)).toBeUndefined()
    expect(findOpenMention('@Codex 1 fix the test', 21, NAMES)).toBeUndefined()
  })
})

describe('findMentionBefore', () => {
  it('finds the name that ends at the caret, with or without the space after it', () => {
    expect(findMentionBefore('@Codex 1', 8, NAMES)).toBe(0)
    expect(findMentionBefore('@Codex 1 ', 9, NAMES)).toBe(0)
    expect(findMentionBefore('do A @Codex 10 then', 15, NAMES)).toBe(5)
  })

  it('finds none when the caret is elsewhere, or what is written is no name', () => {
    expect(findMentionBefore('@Codex 1 do', 11, NAMES)).toBeUndefined()
    expect(findMentionBefore('@Codex 1  ', 10, NAMES)).toBeUndefined()
    expect(findMentionBefore('@Code', 5, NAMES)).toBeUndefined()
    expect(findMentionBefore('plain', 5, NAMES)).toBeUndefined()
  })
})
