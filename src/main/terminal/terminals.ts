import type { TerminalEvent, TerminalInfo } from '../../shared/api'
import { Terminal, type PtyOpener } from './terminal'

/**
 * The terminals of one session: as many as the user opens, each a shell in
 * the project folder. They live as long as the session runs.
 */
export class Terminals {
  private readonly open = new Map<string, Terminal>()
  /**
   * The number in the title of the next terminal. One that was closed leaves
   * its own unused while others are open; with none open, the count starts again.
   */
  private nextNumber = 1
  /** The ids already given: an id is never used twice, whatever the titles are. */
  private given = 0

  constructor(
    private readonly cwd: string,
    private readonly openPty: PtyOpener,
    /** Called with what a terminal writes, and when its shell ends by itself. */
    private readonly onEvent: (id: string, event: TerminalEvent) => void
  ) {}

  /** Opens one more terminal, of the size the window shows. */
  openTerminal(cols: number, rows: number): TerminalInfo {
    if (this.open.size === 0) this.nextNumber = 1
    const number = this.nextNumber++
    const id = `t${++this.given}`
    const terminal = new Terminal({
      id,
      title: `Terminal ${number}`,
      cwd: this.cwd,
      cols,
      rows,
      openPty: this.openPty,
      onEvent: (event) => {
        // A shell that ended by itself, as after "exit", is a terminal no more.
        if (event.kind === 'exit') this.open.delete(id)
        this.onEvent(id, event)
      }
    })
    this.open.set(id, terminal)
    return { id, title: terminal.title }
  }

  /** The terminals that are open, the oldest first. */
  listTerminals(): TerminalInfo[] {
    return [...this.open.values()].map(({ id, title }) => ({ id, title }))
  }

  /** A terminal that is open, by its id. Throws when there is none. */
  findTerminal(id: string): Terminal {
    const terminal = this.open.get(id)
    if (terminal === undefined) throw new Error('This terminal is not open any more.')
    return terminal
  }

  /** Closes a terminal: its shell ends. One that is closed already is left alone. */
  closeTerminal(id: string): void {
    this.open.get(id)?.closeTerminal()
    this.open.delete(id)
  }

  /** Closes every terminal, as when the session ends. */
  closeAllTerminals(): void {
    for (const id of [...this.open.keys()]) this.closeTerminal(id)
  }
}
