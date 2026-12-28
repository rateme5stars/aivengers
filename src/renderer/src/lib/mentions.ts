/** The name that stands for every agent of the session: "@all". */
export const ALL_NAME = 'all'

/** A part of a message, with the agents it is for. */
export interface MessagePart {
  /** The agents it is for, in the order of the session. */
  to: string[]
  text: string
}

/** A name written in a message as "@Codex 1", with where it is. */
export interface Mention {
  name: string
  /** Where its "@" is. */
  at: number
  /** Where it ends: the place after its last letter. */
  end: number
}

const startsWord = (message: string, at: number): boolean => at === 0 || /\s/.test(message[at - 1])

/** The name written at an "@", if one is: the longest that fits, whatever its case. */
function nameAt(message: string, at: number, names: string[]): string | undefined {
  const after = message.slice(at + 1).toLowerCase()
  // The longest first: "Codex 10" is not taken for "Codex 1".
  return [...names]
    .sort((a, b) => b.length - a.length)
    .find((name) => {
      if (!after.startsWith(name.toLowerCase())) return false
      // The name ends there: "@Codex 1x" names nobody.
      const next = after[name.length]
      return next === undefined || /[\s,.:;!?]/.test(next)
    })
}

/** Every name written in a message, in the order they come. An "@" inside a word names nobody. */
export function findMentions(message: string, names: string[]): Mention[] {
  const found: Mention[] = []
  for (let at = message.indexOf('@'); at >= 0; at = message.indexOf('@', at + 1)) {
    if (!startsWord(message, at)) continue
    const name = nameAt(message, at, names)
    if (name !== undefined) found.push({ name, at, end: at + 1 + name.length })
  }
  return found
}

/**
 * Splits a message by the agents it names: what follows a name, up to the
 * next name, is for that agent, and names side by side share what follows
 * them. "@Codex 1 do A @Grok 1 do B" is "do A" for Codex 1 and "do B" for
 * Grok 1. "@all" names every agent: "@all do A @Grok 1 do B" is "do A" for
 * each, and "do B" after it for Grok 1. What stands before the first name is
 * for each of them, ahead of its own part. Agents with the same words share
 * one part.
 *
 * No part when the message names nobody. Throws when a name has nothing after it.
 */
export function splitByMentions(
  message: string,
  names: string[],
  everyone: string[] = names
): MessagePart[] {
  const mentions = findMentions(message, [...names, ALL_NAME])
  if (mentions.length === 0) return []
  const lead = message.slice(0, mentions[0].at).trim()
  const own = new Map<string, string[]>()
  let group: string[] = []
  mentions.forEach((mention, index) => {
    group.push(mention.name)
    const next = mentions[index + 1]
    const text = message
      .slice(mention.end, next?.at)
      .replace(/^[\s,:;]+/, '')
      .trim()
    // Names with nothing between them are named together.
    if (text === '' && next !== undefined) return
    if (text === '') {
      const who = group.map((name) => (name === ALL_NAME ? 'every agent' : name)).join(', ')
      throw new Error(`Write what ${who} should do after the name.`)
    }
    // Each agent gets the words once, also when it is named beside "@all".
    // "@all" is `everyone`: an agent on a break is not of it, and gets the words when it is named.
    const named = names.filter(
      (name) => group.includes(name) || (group.includes(ALL_NAME) && everyone.includes(name))
    )
    for (const name of named) own.set(name, [...(own.get(name) ?? []), text])
    group = []
  })
  const parts: MessagePart[] = []
  for (const name of names) {
    const texts = own.get(name)
    if (texts === undefined) continue
    const text = [lead, ...texts].filter((one) => one !== '').join('\n\n')
    const same = parts.find((part) => part.text === text)
    if (same === undefined) parts.push({ to: [name], text })
    else same.to.push(name)
  }
  return parts
}

/** A name the user is writing after "@", at the caret. */
export interface OpenMention {
  /** Where its "@" is in the message. */
  at: number
  /** What is written of the name so far, after the "@". */
  query: string
  /** The names that fit it, in the order of `names`. */
  names: string[]
}

/**
 * The name the user is writing at the caret, when there is one: an "@" that
 * starts a word, with the start of a name after it. None when no name fits.
 */
export function findOpenMention(
  message: string,
  caret: number,
  names: string[]
): OpenMention | undefined {
  const before = message.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at < 0 || !startsWord(message, at)) return undefined
  const query = before.slice(at + 1)
  if (query.includes('\n')) return undefined
  const wanted = query.toLowerCase()
  const fitting = names.filter((name) => name.toLowerCase().startsWith(wanted))
  // A name written whole, with what follows it, is not open any more.
  if (fitting.length === 0) return undefined
  return { at, query, names: fitting }
}

/**
 * Where the name that ends at the caret starts, when one does: "@Codex 1" or
 * "@Codex 1 " with the caret right after it. Backspace there removes the
 * whole name. Undefined when no name ends at the caret.
 */
export function findMentionBefore(
  message: string,
  caret: number,
  names: string[]
): number | undefined {
  const mention = findMentions(message.slice(0, caret), names).at(-1)
  if (mention === undefined) return undefined
  const after = message.slice(mention.end, caret)
  return after === '' || after === ' ' ? mention.at : undefined
}
