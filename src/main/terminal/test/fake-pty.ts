import type { Pty, PtyOpener, PtyOptions } from '../terminal'

/** A shell the test plays: it notes what it is sent, and writes or ends when the test says. */
export interface FakePty extends Pty {
  options: PtyOptions
  written: string[]
  sizes: [cols: number, rows: number][]
  killed: boolean
  /** The shell writes this. */
  say(text: string): void
  /** The shell ends by itself. */
  end(): void
}

/** An opener of fake shells, with those it opened, in order. */
export function fakePtyOpener(): { openPty: PtyOpener; opened: FakePty[] } {
  const opened: FakePty[] = []
  const openPty: PtyOpener = (options) => {
    let onData: (text: string) => void = () => {}
    let onExit: () => void = () => {}
    const pty: FakePty = {
      options,
      written: [],
      sizes: [],
      killed: false,
      write: (text) => void pty.written.push(text),
      resize: (cols, rows) => void pty.sizes.push([cols, rows]),
      kill: () => void (pty.killed = true),
      onData: (listener) => void (onData = listener),
      onExit: (listener) => void (onExit = listener),
      say: (text) => onData(text),
      end: () => onExit()
    }
    opened.push(pty)
    return pty
  }
  return { openPty, opened }
}
