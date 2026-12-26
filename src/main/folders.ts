import { readdir, realpath } from 'fs/promises'
import { isSecret } from './fence/rules'
import { join, relative, resolve, sep } from 'path'
import { personalRoots, isInside } from './fence/rules'
import type { FolderEntry } from '../shared/api'

/**
 * The entries of a folder of the project: folders first, then files, each by
 * name. `path` is from the project folder, with "/" between the names; the
 * empty path is the project folder itself.
 */
export async function listFolder(project: string, path: string): Promise<FolderEntry[]> {
  const root = await realpath(project)
  const folder = await realpath(resolve(root, path))
  // Only inside the project: a ".." or a link must not lead the tree out of it.
  if (folder !== root && !folder.startsWith(root + sep)) {
    throw new Error('This folder is not in the project.')
  }
  const entries = await readdir(folder, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isDirectory() || entry.isFile() || entry.isSymbolicLink())
    .map((entry) => ({
      name: entry.name,
      path: relative(root, join(folder, entry.name)).split(sep).join('/'),
      dir: entry.isDirectory(),
      // The fence closes these to the agents by their name alone.
      ...(!entry.isDirectory() && isSecret(entry.name) ? { secret: true as const } : {})
    }))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
}

/** What a system puts in a folder by itself: a folder that holds nothing else is empty. */
const OF_THE_SYSTEM = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])

/**
 * What a folder holds, by name, hidden files and folders too: nothing when a
 * greenfield session can start in it.
 */
export async function folderContents(folder: string): Promise<string[]> {
  const names = await readdir(folder)
  return names.filter((name) => !OF_THE_SYSTEM.has(name)).sort((a, b) => a.localeCompare(b))
}

/** The folders of a home folder that hold a person's files, not one project. */
const OF_THE_USER = [
  'Desktop',
  'Documents',
  'Downloads',
  'Library',
  'Pictures',
  'Movies',
  'Music',
  'Videos',
  'Public',
  'Applications'
]

/**
 * Why the app never empties a folder, or nothing when it may: the home
 * folder, a folder above it, one that holds a person's files, the folder of
 * the app's own data, or a folder at the top of the disk. All are real paths.
 */
export function neverEmptied(
  folder: string,
  place: { platform: NodeJS.Platform; home: string; data: string }
): string | undefined {
  const { platform, home, data } = place
  const kept =
    isInside(folder, home) ||
    isInside(folder, data) ||
    personalRoots(platform, home).includes(folder) ||
    OF_THE_USER.some((name) => folder === join(home, name)) ||
    // "/" and the folders in it.
    folder.split(sep).filter(Boolean).length < 2
  return kept
    ? `The app does not empty this folder, which holds more than one project: ${folder}`
    : undefined
}

/**
 * Empties a folder: all it holds goes to the Trash of the system, from where
 * the user can take it back. Nothing is deleted for good. Returns what could
 * not go, each with why.
 */
export async function emptyFolder(
  folder: string,
  trash: (path: string) => Promise<void>
): Promise<string[]> {
  const problems: string[] = []
  for (const name of await folderContents(folder)) {
    try {
      await trash(join(folder, name))
    } catch (error) {
      problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return problems
}
