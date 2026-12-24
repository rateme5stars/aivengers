import { access, constants, readdir, stat } from 'fs/promises'
import { join, posix, win32 } from 'path'

/** Where the app looks: the system, the user's home folder and the environment. */
export interface Place {
  platform: NodeJS.Platform
  home: string
  env: NodeJS.ProcessEnv
}

/** The bin folders of the versions of Node.js that nvm installed: npm puts global commands there. */
async function nvmFolders(home: string): Promise<string[]> {
  const versions = posix.join(home, '.nvm', 'versions', 'node')
  try {
    const names = await readdir(versions)
    return names
      .sort()
      .reverse()
      .map((name) => posix.join(versions, name, 'bin'))
  } catch {
    return []
  }
}

/**
 * The folders the agent CLIs are installed in by their official installers,
 * by package managers and by the version managers of Node.js. The terminal's
 * PATH comes first; these find a CLI whose folder it lacks: Claude Code's
 * installer, for one, leaves the PATH to the user.
 */
export async function knownFolders({ platform, home, env }: Place): Promise<string[]> {
  if (platform === 'win32') {
    const { join } = win32
    const profile = env.USERPROFILE ?? home
    const local = env.LOCALAPPDATA ?? join(profile, 'AppData', 'Local')
    const roaming = env.APPDATA ?? join(profile, 'AppData', 'Roaming')
    return [
      join(profile, '.local', 'bin'), // Claude Code
      join(local, 'Programs', 'OpenAI', 'Codex', 'bin'), // Codex
      join(local, 'agy', 'bin'), // Antigravity
      join(profile, '.grok', 'bin'), // Grok Build
      join(roaming, 'npm'), // npm install -g
      join(local, 'Microsoft', 'WinGet', 'Links'), // WinGet
      join(profile, 'scoop', 'shims'), // Scoop
      join(env.ProgramData ?? 'C:\\ProgramData', 'chocolatey', 'bin'), // Chocolatey
      join(local, 'pnpm'), // pnpm
      join(local, 'Volta', 'bin'), // Volta
      join(profile, '.bun', 'bin') // Bun
    ]
  }
  const { join } = posix
  const mac = platform === 'darwin'
  return [
    join(home, '.local', 'bin'), // Claude Code, Codex, Antigravity
    join(home, '.grok', 'bin'), // Grok Build
    '/opt/homebrew/bin', // Homebrew on Apple silicon
    '/usr/local/bin', // Homebrew on Intel, and what is installed by hand
    '/home/linuxbrew/.linuxbrew/bin', // Homebrew on Linux
    join(home, '.linuxbrew', 'bin'),
    '/usr/bin', // the packages of a Linux system
    '/snap/bin',
    join(home, '.npm-global', 'bin'), // npm install -g, with the folder npm's guide gives
    ...(await nvmFolders(home)), // nvm
    join(home, '.volta', 'bin'), // Volta
    join(home, '.asdf', 'shims'), // asdf
    join(home, '.local', 'share', 'mise', 'shims'), // mise
    mac // fnm
      ? join(home, 'Library', 'Application Support', 'fnm', 'aliases', 'default', 'bin')
      : join(home, '.local', 'share', 'fnm', 'aliases', 'default', 'bin'),
    mac ? join(home, 'Library', 'pnpm') : join(home, '.local', 'share', 'pnpm'), // pnpm
    join(home, '.bun', 'bin') // Bun
  ]
}

/** The folders to look in: those of the PATH first, in its order, then the known ones; each once. */
export async function searchFolders(path: string, place: Place): Promise<string[]> {
  const separator = place.platform === 'win32' ? ';' : ':'
  const fromPath = path.split(separator).filter((folder) => folder !== '')
  return [...new Set([...fromPath, ...(await knownFolders(place))])]
}

/** The names a command can have: on Windows it ends with one of PATHEXT, such as codex.cmd. */
function commandFileNames(command: string, place: Place): string[] {
  if (place.platform !== 'win32') return [command]
  const extensions = (place.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';')
  return extensions.filter((ext) => ext !== '').map((ext) => command + ext.toLowerCase())
}

/** Whether a file is there and can run. A link counts by what it leads to. */
async function isRunnableFile(file: string, place: Place): Promise<boolean> {
  try {
    if (!(await stat(file)).isFile()) return false
    // Windows has no right to run: a file with the right ending runs.
    if (place.platform !== 'win32') await access(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** The file a command runs, from the first folder that has it, as a terminal finds it. */
export async function findCommand(
  command: string,
  folders: string[],
  place: Place
): Promise<string | undefined> {
  for (const folder of folders) {
    for (const name of commandFileNames(command, place)) {
      const file = join(folder, name)
      if (await isRunnableFile(file, place)) return file
    }
  }
  return undefined
}
