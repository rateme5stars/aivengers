/**
 * The values a flag takes, as the help of a CLI lists them. Every library
 * that writes help writes them its own way:
 *
 * - `(choices: "a", "b")`, as Claude Code's does;
 * - `[possible values: a, b]`, or a list of `- a: …` lines, as Rust CLIs do;
 * - `(a, b, c)` or `(a|b|c)` at the end of the text, as Antigravity's does.
 *
 * Empty when the help has no such flag, or names no values for it.
 */
export function flagValues(help: string, flag: string): string[] {
  const lines = help.split('\n')
  const named = new RegExp(`(^|[\\s,])${flag.replace(/[-]/g, '\\-')}([\\s=<\\[,]|$)`)
  const at = lines.findIndex((line) => /^\s+-/.test(line) && named.test(line))
  if (at < 0) return []
  // The flag's own text: its line, and those after it up to the next flag or the next title.
  const own = [lines[at]]
  for (const line of lines.slice(at + 1)) {
    if (/^\s*-{1,2}[A-Za-z0-9]/.test(line) || /^\S/.test(line)) break
    own.push(line)
  }
  const text = own.join(' ')

  const choices = /\(choices:\s*([^)]*)\)/.exec(text)
  if (choices) return [...choices[1].matchAll(/"([^"]+)"/g)].map((match) => match[1])

  const possible = /\[possible values:\s*([^\]]*)\]/.exec(text)
  if (possible) return singleWordValues(possible[1].split(','))

  const listed = own.flatMap((line) => /^\s*-\s+([^\s:]+)\s*:/.exec(line)?.[1] ?? [])
  if (listed.length > 0) return listed

  // A list in brackets: of the brackets that hold more than one value, the last.
  const lists = [...text.matchAll(/\(([^()]*[,|][^()]*)\)/g)].map((match) => match[1])
  return lists.length === 0 ? [] : singleWordValues(lists[lists.length - 1].split(/[,|]/))
}

/** The values alone, each a single word. */
function singleWordValues(values: string[]): string[] {
  const words = values.map((value) => value.trim())
  return words.every((word) => /^[\w.:-]+$/.test(word)) ? words : []
}
