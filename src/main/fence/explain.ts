// What the fence means, in words for the agent it holds: the note of its
// first message, and the rules its tool gives. Each is made from the fence
// itself, so that what the agent is told is what the system does.
import { basename, posix } from 'path'
import { isSecret, isInside, type Fence } from './rules'

/** What the fence lets an agent do with a path, and why. */
export interface PathRule {
  read: boolean
  write: boolean
  why: string
}

/** The tool of the app that gives the rules, as the note and the rules name it. */
export const RULES_TOOL = { server: 'aivengers', name: 'rules' }

const REFUSED =
  'What the sandbox refuses fails with "Operation not permitted", "Permission denied" or "Read-only file system": there is no way around it, so do not spend your turns on it.'

/** Whether the path is closed, and the words for why. */
function whyPathIsClosed(
  fence: Fence,
  path: string,
  platform: NodeJS.Platform
): string | undefined {
  for (const one of fence.closed) {
    if (!(one.dir ? isInside(one.path, path) : one.path === path)) continue
    return !one.dir && isSecret(basename(one.path))
      ? 'it holds secrets by its name'
      : 'the user closed it'
  }
  // On macOS a file that holds secrets by its name is closed the day it is made too.
  if (platform === 'darwin' && isInside(fence.project, path) && isSecret(basename(path))) {
    return 'it holds secrets by its name'
  }
  return undefined
}

/**
 * What the fence lets an agent do with `path`, absolute or from the project,
 * as the rules of the sandbox decide it.
 */
export function pathRule(
  fence: Fence,
  given: string,
  platform: NodeJS.Platform = process.platform
): PathRule {
  const path = posix.resolve(fence.project, given)
  const closed = whyPathIsClosed(fence, path, platform)
  if (closed !== undefined) return { read: false, write: false, why: `Closed: ${closed}.` }
  if (isInside(fence.project, path)) {
    return { read: true, write: true, why: 'In the project.' }
  }
  // The deepest opening decides: a CLI's programs are only read, in the folder it writes.
  const open = fence.open
    .filter((one) => (one.prefix ? path.startsWith(one.path) : isInside(one.path, path)))
    .sort((a, b) => b.path.length - a.path.length)[0]
  if (open?.given) {
    return { read: true, write: false, why: 'Files the user gave you: they are read, not changed.' }
  }
  if (open !== undefined) {
    return open.write
      ? { read: true, write: true, why: 'Opened for your CLI: its own files.' }
      : { read: true, write: false, why: 'Opened for your CLI to read: it needs it.' }
  }
  if (fence.temp.some((one) => isInside(one, path))) {
    return { read: true, write: true, why: 'A temporary folder.' }
  }
  if (fence.roots.some((one) => isInside(one, path))) {
    return {
      read: false,
      write: false,
      why: 'Closed: the personal folders of the machine are, except what your CLI needs.'
    }
  }
  if (isInside('/dev', path)) return { read: true, write: true, why: 'A device.' }
  return { read: true, write: false, why: 'The system: it is read, not written.' }
}

/** The answer of the rules tool for one path. */
export function pathRuleText(
  fence: Fence,
  given: string,
  platform: NodeJS.Platform = process.platform
): string {
  const rule = pathRule(fence, given, platform)
  const can = rule.write
    ? 'read and write'
    : rule.read
      ? 'read, not write'
      : 'neither read nor write'
  return `${posix.resolve(fence.project, given)}: you can ${can} it. ${rule.why}`
}

/** The rules of the fence, as the rules tool gives them. */
export function fenceRules(fence: Fence): string {
  // The secrets were found by their names; the rest the user closed.
  const closed = fence.closed
    .filter((one) => one.dir || !isSecret(basename(one.path)))
    .map((one) => posix.relative(fence.project, one.path) + (one.dir ? '/' : ''))
  return [
    '# The rules of AIvengers',
    '',
    `AIvengers, the app you work in, runs you and every command you start in a sandbox of the system. ${REFUSED}`,
    '',
    `- The project, ${fence.project}: you can read and change it.`,
    '- Files that hold secrets by their name cannot be read, anywhere in the project: .env and .env.*, keys such as *.pem, *.key and id_rsa, .npmrc, .netrc, .git-credentials. Their examples, such as .env.example, stay open.',
    ...(closed.length > 0 ? [`- The user closed these paths: ${closed.join(', ')}.`] : []),
    ...fence.open
      .filter((one) => one.given)
      .map(
        (one) =>
          `- The files the user gave you, in ${one.path}: you can read them, not change them.`
      ),
    '- Outside the project you can write only your own files and temporary folders. The personal folders of the machine are closed, except what your CLI needs; the rest of the system is read, not written.',
    '',
    'Give this tool a path to learn what you can do with it, and why.'
  ].join('\n')
}

/** The paths the user closed, as the agent reads them; a folder ends with "/" only when the user wrote it so. */
function listClosedPaths(closed: string[]): string {
  return closed.length === 0 ? 'none' : closed.join(', ')
}

/**
 * The rules as the rules tool gives them where no fence holds the agent: the
 * user chose it, or this system has no sandbox. Nothing is refused by the
 * app, and the paths the user closed are only asked of the agent.
 */
export function writeNoFenceRules(project: string, closed: string[]): string {
  return [
    '# The rules of AIvengers',
    '',
    'AIvengers, the app you work in, runs you without a sandbox in this session: you and every command you start can read and write what the account of the user can, as in a terminal. The app refuses nothing; what is refused comes from your own CLI or from the system.',
    '',
    `- The project is ${project}. Keep your work inside it unless the user tells you otherwise.`,
    `- The user closed these paths of the project to the agents: ${listClosedPaths(closed)}. Nothing stops you from reading them, and the user asks that you do not: leave them alone, and files that hold secrets such as .env files and keys, unless the user tells you to open one.`,
    '',
    'A path given to this tool gets the same answer: no sandbox holds it.'
  ].join('\n')
}

/** What an agent no fence holds is told with its first message. */
export function writeNoFenceNote(closed: string[]): string {
  return [
    'A note from AIvengers, the app you work in:',
    '- No sandbox of the app holds you in this session: you run as in a terminal.',
    `- The user closed these paths of the project to the agents, and asks that you leave them alone: ${listClosedPaths(closed)}.`,
    `- The tool "${RULES_TOOL.name}" of the server "${RULES_TOOL.server}" says this again.`
  ].join('\n')
}

/**
 * What an agent inside the fence is told with its first message: a write
 * that fails then makes sense to it, and it knows where to look.
 */
export function fenceNote(): string {
  return [
    'A note from AIvengers, the app you work in:',
    '- Files that hold secrets, such as .env files and keys, and the paths the user closed cannot be read.',
    '- Outside the project, only your own files and temporary folders can be written.',
    `- The tool "${RULES_TOOL.name}" of the server "${RULES_TOOL.server}" says what you can read and write, and why something is refused.`,
    'This is the sandbox of the app, not a fault: there is no way around it, so do not spend your turns on it.'
  ].join('\n')
}
