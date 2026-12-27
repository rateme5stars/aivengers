import { copyFile, mkdir, stat } from 'fs/promises'
import { basename, extname, join } from 'path'

// Files the user gives the agents when the session starts, every agent or one
// alone: a mock-up, a spec, a data sample. At the start the app copies them into the folder of the session,
// out of the project, and the fence of each agent opens that folder to read.
// The agents read them with their own tools, so a picture or a PDF is read by
// a CLI the way that CLI reads any file. They go with the session.

/** The folder of the files every agent of a session was given, in its uploads. */
export const SHARED = 'shared'

/** The largest file the app takes. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024
/** The most files given at once: to every agent, or to one alone. */
export const MAX_UPLOADS = 30

/** What the user can read of a size limit. */
const LIMIT = `${MAX_UPLOAD_BYTES / 1024 / 1024} MB`

/** Every reason these files cannot be given, in words for the user; none when they can. */
export async function uploadProblems(paths: string[]): Promise<string[]> {
  const problems: string[] = []
  if (paths.length > MAX_UPLOADS) problems.push(`Attach ${MAX_UPLOADS} files at most.`)
  for (const path of paths) {
    const name = basename(path)
    const info = await stat(path).catch(() => undefined)
    if (info === undefined) problems.push(`“${name}” is not there any more: ${path}`)
    else if (info.isDirectory()) problems.push(`“${name}” is a folder: attach files, not folders.`)
    else if (!info.isFile()) problems.push(`“${name}” is not a file.`)
    else if (info.size > MAX_UPLOAD_BYTES) problems.push(`“${name}” is larger than ${LIMIT}.`)
  }
  return problems
}

/** A file name that is safe on any system, and that an agent can type. */
export function safeName(path: string): string {
  const name = basename(path)
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^[-.]+/, '')
  return name === '' ? 'file' : name
}

/**
 * Copies files into `folder`, and returns the name each one has there. A
 * name that is taken gets a number: "a.png", then "a-2.png".
 */
export async function copyUploads(paths: string[], folder: string): Promise<string[]> {
  // Only the user can open the app's data.
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const taken = new Set<string>()
  const names: string[] = []
  for (const path of paths) {
    const wanted = safeName(path)
    const extension = extname(wanted)
    const stem = wanted.slice(0, wanted.length - extension.length)
    let name = wanted
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem}-${n}${extension}`
    // A system that does not tell "A.png" from "a.png" takes them as one name.
    taken.add(name.toLowerCase())
    await copyFile(path, join(folder, name))
    names.push(name)
  }
  return names
}

/**
 * The folder of each agent's own files, by its name: in small letters of
 * English, digits and "-", as an agent can type it. "Claude Code 1" is
 * "claude-code-1". A name that is taken, "shared" too, gets a number.
 */
export function agentFolders(names: string[]): string[] {
  const taken = new Set([SHARED])
  return names.map((name) => {
    const base =
      name
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/đ/gi, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'agent'
    let folder = base
    for (let n = 2; taken.has(folder); n++) folder = `${base}-${n}`
    taken.add(folder)
    return folder
  })
}

/** What one agent gets with its first message: each part only when there is one. */
export interface Given {
  /** What every agent is told. */
  sharedContext?: string
  /** The files every agent was given, each by its whole path. */
  shared?: string[]
  /** What only this agent is told. */
  context?: string
  /** The files only this agent was given, each by its whole path. */
  own?: string[]
}

const bulletList = (files: string[]): string => files.map((file) => `- ${file}`).join('\n')

/**
 * The first message of an agent: the brief, what the user gave every agent
 * with it, then what this agent alone was given.
 */
export function firstMessage(
  brief: string,
  { sharedContext = '', shared = [], context = '', own = [] }: Given
): string {
  const parts = [brief]
  if (sharedContext.trim() !== '') {
    parts.push(`From the user, for every agent of the session:\n${sharedContext.trim()}`)
  }
  if (shared.length > 0) {
    parts.push(
      `Files the user gave every agent. Read them with your own tools; they may be pictures or documents:\n${bulletList(shared)}`
    )
  }
  if (context.trim() !== '') {
    parts.push(`Only for you; the other agents do not see this:\n${context.trim()}`)
  }
  if (own.length > 0) parts.push(`Files only you were given:\n${bulletList(own)}`)
  return parts.join('\n\n')
}
