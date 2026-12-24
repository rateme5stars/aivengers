import type { Activity } from '@shared/api'

/** An entry with the number it keeps while the list grows. */
export interface Numbered {
  key: number
  entry: Activity
}

/**
 * One turn of an agent, as the chat shows it: what it was sent, the steps it
 * took, and what it gives back at the end.
 */
export interface Turn {
  /** What the user sent to start the turn. */
  sent: Numbered[]
  /** What the agent did on the way: tool calls, and what it wrote between them. */
  steps: Numbered[]
  /** What the user waits for: the agent's last words. */
  result: Numbered[]
  /** What ended the turn, and what went wrong in it. */
  closing: Numbered[]
  /** The turn has ended. */
  finished: boolean
}

function emptyTurn(): Turn {
  return { sent: [], steps: [], result: [], closing: [], finished: false }
}

function isEmptyTurn(turn: Turn): boolean {
  return turn.sent.length + turn.steps.length + turn.result.length + turn.closing.length === 0
}

/**
 * The words an agent ends a finished turn with are its answer. Words it writes
 * before a later tool call are a step, and so is everything in a turn that
 * still runs: nobody knows yet which words are the last.
 */
function withResultApart(turn: Turn): Turn {
  if (!turn.finished) return turn
  const last = turn.steps.at(-1)
  if (last?.entry.kind !== 'text') return turn
  return { ...turn, steps: turn.steps.slice(0, -1), result: [...turn.result, last] }
}

/** Splits an agent's activity into its turns. */
export function turnsOf(activity: Activity[]): Turn[] {
  const turns: Turn[] = []
  let turn = emptyTurn()
  const close = (): void => {
    if (!isEmptyTurn(turn)) turns.push(withResultApart(turn))
    turn = emptyTurn()
  }
  activity.forEach((entry, key) => {
    const numbered = { key, entry }
    switch (entry.kind) {
      case 'sent':
        turn.sent.push(numbered)
        break
      case 'error':
        turn.closing.push(numbered)
        break
      case 'turn_end':
        turn.closing.push(numbered)
        turn.finished = true
        close()
        break
      case 'tool_done':
        break
      default:
        turn.steps.push(numbered)
    }
  })
  close()
  return turns
}
