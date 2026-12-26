import { describe, expect, it, vi } from 'vitest'
import { Whiteboard, whiteboardTool } from './whiteboard'

describe('Whiteboard', () => {
  it('says that nobody has written a note yet', () => {
    expect(new Whiteboard().readAsText()).toBe(
      ['# Whiteboard', '', '## Notes', '', 'Nobody has written a note yet.'].join('\n')
    )
  })

  it('keeps the notes of the user and of the agents, each with a number of its own', () => {
    const onChange = vi.fn()
    const board = new Whiteboard(onChange)

    expect(board.writeNote('You', ' Use pnpm. ')).toEqual({
      number: 1,
      by: 'You',
      text: 'Use pnpm.'
    })
    board.writeNote('Builder', 'I own src/api.')
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(board.readNotes()).toEqual([
      { number: 1, by: 'You', text: 'Use pnpm.' },
      { number: 2, by: 'Builder', text: 'I own src/api.' }
    ])
    expect(board.readAsText()).toBe(
      [
        '# Whiteboard',
        '',
        '## Notes',
        '',
        'N1. By You: Use pnpm.',
        '',
        'N2. By Builder: I own src/api.'
      ].join('\n')
    )

    // A number is never used twice.
    board.removeNote(2)
    expect(onChange).toHaveBeenCalledTimes(3)
    expect(board.writeNote('Checker', 'Tests pass.').number).toBe(2)
    board.removeNote(1)
    expect(board.writeNote('You', 'Ship it.').number).toBe(3)
  })

  it('refuses a note that is empty or too long, and a note that is not there', () => {
    const onChange = vi.fn()
    const board = new Whiteboard(onChange)

    expect(() => board.writeNote('You', '  ')).toThrow('The note is empty')
    expect(() => board.writeNote('You', 'x'.repeat(2001))).toThrow('2000 characters at most')
    expect(() => board.removeNote(4)).toThrow('This note is not on the whiteboard.')
    expect(onChange).not.toHaveBeenCalled()
    expect(board.readNotes()).toEqual([])
  })

  it('starts with the notes kept before, and takes no change from outside', () => {
    const kept = [{ number: 4, by: 'You', text: 'Use pnpm.' }]
    const board = new Whiteboard(undefined, kept)

    kept[0].text = 'changed outside'
    board.readNotes()[0].text = 'changed outside'

    expect(board.readNotes()).toEqual([{ number: 4, by: 'You', text: 'Use pnpm.' }])
    expect(board.writeNote('Builder', 'Done.').number).toBe(5)
  })

  it('is read by an agent with a tool', async () => {
    const board = new Whiteboard()
    board.writeNote('You', 'Use pnpm.')
    const tool = whiteboardTool(board)

    expect(tool.name).toBe('read_whiteboard')
    expect(await tool.call({})).toEqual({ text: board.readAsText() })
  })
})
