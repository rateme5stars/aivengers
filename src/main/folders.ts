import { readdir, realpath } from 'fs/promises'
import { join, relative, resolve, sep } from 'path'
import { isSecret } from './fence/rules'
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
