import type { Note } from '../../shared/api'
import type { AgentTool } from '../tools/server'

/** The tool an agent reads the whiteboard with. */
export const READ_WHITEBOARD_TOOL = 'read_whiteboard'

/** The most characters of one note: a note is a line or a few, not a document. */
export const MAX_NOTE_LENGTH = 2000

/**
 * The whiteboard of a session: what every agent can look at. It holds the
 * notes the user and the agents left for everyone; an agent reads it with a
 * tool. It keeps nothing on disk itself: it says when it changed, and the app
 * keeps it with the session.
 */
export class Whiteboard {
  private readonly notes: Note[]

  /**
   * @param onChange Called after each thing written on it.
   * @param kept The notes written before, when a kept session opens again.
   */
  constructor(
    private readonly onChange: () => void = () => {},
    kept: Note[] = []
  ) {
    this.notes = kept.map((note) => ({ ...note }))
  }

  /**
   * Writes a note for everyone to read; `by` is who writes it. Returns the
   * note. Throws when it is empty or too long.
   */
  writeNote(by: string, text: string): Note {
    const said = text.trim()
    if (said === '') throw new Error('The note is empty: write what the others should read.')
    if (said.length > MAX_NOTE_LENGTH) {
      throw new Error(`The note is too long: write ${MAX_NOTE_LENGTH} characters at most.`)
    }
    // A number is never used twice: a note that was removed leaves its own unused.
    const number = Math.max(0, ...this.notes.map((note) => note.number)) + 1
    const note: Note = { number, by, text: said }
    this.notes.push(note)
    this.onChange()
    return { ...note }
  }

  /** Removes a note, by its number. Throws when there is no such note. */
  removeNote(number: number): void {
    const at = this.notes.findIndex((note) => note.number === number)
    if (at < 0) throw new Error('This note is not on the whiteboard.')
    this.notes.splice(at, 1)
    this.onChange()
  }

  /** The notes, the oldest first. */
  readNotes(): Note[] {
    return this.notes.map((note) => ({ ...note }))
  }

  /** The whole whiteboard as text, as an agent reads it. */
  readAsText(): string {
    const lines = ['# Whiteboard', '', '## Notes']
    if (this.notes.length === 0) lines.push('', 'Nobody has written a note yet.')
    for (const note of this.notes) lines.push('', `N${note.number}. By ${note.by}: ${note.text}`)
    return lines.join('\n')
  }
}

/** The tool that reads a whiteboard, for an agent. */
export function whiteboardTool(board: Whiteboard): AgentTool {
  return {
    name: READ_WHITEBOARD_TOOL,
    title: 'Read the whiteboard',
    description:
      'The whiteboard of the session, which the user and every agent see: the notes they left for everyone. Call it when the user tells you to look at it, and whenever you need the whole picture of what was noted or decided.',
    inputSchema: { type: 'object', properties: {} },
    call: () => ({ text: board.readAsText() })
  }
}
