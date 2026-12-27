import type { TerminalEvent } from '../../shared/api'

/** The most characters a terminal keeps of what it wrote, for a window that shows it later. */
export const MAX_KEPT_OUTPUT = 200_000

/** A shell on a pseudo-terminal, as the terminal drives it. */
export interface Pty {
  write(text: string): void
  resize(cols: number, rows: number): void
  kill(): void
  onData(listener: (text: string) => void): void
  onExit(listener: () => void): void
}

/** What a shell is started with. */
export interface PtyOptions {
  cwd: string
  cols: number
  rows: number
}

/** Starts a shell on a pseudo-terminal. */
export type PtyOpener = (options: PtyOptions) => Pty

export interface TerminalOptions extends PtyOptions {
  id: string
  /** What the window calls it: "Terminal 1". */
  title: string
  openPty: PtyOpener
  /** Called with what the shell writes, and when it ends. */
  onEvent: (event: TerminalEvent) => void
}

/**
 * One terminal of the user: a shell that runs in a folder. It is the user's
 * own, as in any terminal app: no fence holds it, and no agent reaches it.
 * It keeps the end of what the shell wrote, so that a window that shows it
 * later starts from there.
 */
export class Terminal {
  readonly id: string
  readonly title: string
  private readonly pty: Pty
  private output = ''
  private ended = false

  constructor(options: TerminalOptions) {
    this.id = options.id
    this.title = options.title
    this.pty = options.openPty({ cwd: options.cwd, cols: options.cols, rows: options.rows })
    this.pty.onData((text) => {
      // Only the end is kept: a shell that writes for hours does not fill the memory.
      this.output = (this.output + text).slice(-MAX_KEPT_OUTPUT)
      options.onEvent({ kind: 'data', text })
    })
    this.pty.onExit(() => {
      if (this.ended) return
      this.ended = true
      options.onEvent({ kind: 'exit' })
    })
  }

  /** Sends what the user typed to the shell. Nothing goes to a shell that ended. */
  writeInput(text: string): void {
    if (!this.ended) this.pty.write(text)
  }

  /** Tells the shell how many columns and rows the window shows. */
  resizeTerminal(cols: number, rows: number): void {
    if (this.ended || cols < 1 || rows < 1) return
    this.pty.resize(Math.floor(cols), Math.floor(rows))
  }

  /** The end of what the shell wrote so far. */
  readOutput(): string {
    return this.output
  }

  /** Whether the shell ended, by itself or because the terminal was closed. */
  hasEnded(): boolean {
    return this.ended
  }

  /** Ends the shell. Its end is not told as an event: whoever closes it knows. */
  closeTerminal(): void {
    if (this.ended) return
    this.ended = true
    this.pty.kill()
  }
}
