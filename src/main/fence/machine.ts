import { execFileSync } from 'child_process'
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'fs'
import { homedir } from 'os'
import { basename, delimiter, dirname, isAbsolute, join } from 'path'
import type { ClosedPath } from '../../shared/api'
import {
  fencedCommand,
  isSecret,
  personalRoots,
  toolFolders,
  isInside,
  type Closed,
  type Fence,
  type ModeFence,
  type Opening
} from './rules'

// The fence of rules.ts, with the facts of this machine: where the home
// folder is, where a CLI keeps its files, and which sandbox the system has.

/**
 * A file or a folder that a CLI keeps in the home folder. A folder it only
 * reads inside one it writes holds its programs: no command changes them, to
 * run later outside the fence.
 */
interface Own {
  /** From the home folder. */
  path: string
  write: boolean
  prefix?: boolean
}

/** What a CLI needs outside the project, besides its program and the tools on the PATH. */
export interface Needs {
  own: Own[]
  /** A variable of the environment that moves its folder elsewhere: that folder opens too. */
  moved?: string
  /** Whether it keeps its login in the keychain of the system: the one of macOS, the Secret Service of Linux. */
  keychain: (machine: Machine) => boolean
}

/**
 * Codex keeps its login in a file, unless its settings say the keychain.
 * https://learn.chatgpt.com/docs/auth
 */
function codexKeyring({ readText: read, home }: Machine): boolean {
  const settings = read(join(home, '.codex', 'config.toml')) ?? ''
  return /^\s*cli_auth_credentials_store\s*=\s*"(keyring|auto)"/m.test(settings)
}

/** What each CLI needs, from its own documentation and from trying it. */
export const NEEDS: Record<string, Needs> = {
  // https://code.claude.com/docs/en/claude-directory: its settings, conversations and account.
  // The login is in the keychain on macOS, in ~/.claude on Linux.
  claude: {
    own: [
      { path: '.claude', write: true },
      // The program that Chrome starts for Claude in Chrome.
      { path: '.claude/chrome', write: false },
      { path: '.claude.json', write: true, prefix: true },
      { path: '.config/anthropic', write: false }
    ],
    moved: 'CLAUDE_CONFIG_DIR',
    keychain: ({ platform }) => platform === 'darwin'
  },
  // https://learn.chatgpt.com/docs/config-file/environment-variables: all of it in ~/.codex.
  codex: {
    own: [
      { path: '.codex', write: true },
      // The programs of its app server.
      { path: '.codex/packages', write: false },
      { path: '.agents', write: false }
    ],
    moved: 'CODEX_HOME',
    keychain: codexKeyring
  },
  // https://antigravity.google/docs/settings: its settings in ~/.gemini; its login only in the keychain.
  agy: {
    own: [
      { path: '.gemini', write: true },
      { path: '.gemini/antigravity/bin', write: false },
      { path: '.gemini/antigravity-cli/bin', write: false }
    ],
    keychain: () => true
  },
  // Its settings, login, runtime and conversations, all in ~/.grok.
  grok: {
    own: [
      { path: '.grok', write: true },
      // Its programs, its updates and the Node of its daemon.
      { path: '.grok/bin', write: false },
      { path: '.grok/downloads', write: false },
      { path: '.grok/runtime', write: false }
    ],
    keychain: () => false
  }
}

/** The facts of the machine that a fence needs; the tests give their own. */
export interface Machine {
  platform: NodeJS.Platform
  home: string
  /** The path as the system sees it, behind every link. A path that is not there stays as it is. */
  realPath: (path: string) => string
  /** Whether a path is a folder; undefined when it is not there. */
  isFolder: (path: string) => boolean | undefined
  /** The words of a file; undefined when it cannot be read. */
  readText: (file: string) => string | undefined
  /** What a folder holds; empty when it cannot be read. */
  listEntries?: (folder: string) => { name: string; dir: boolean }[]
}

function realPathOf(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

function isFolderAt(path: string): boolean | undefined {
  try {
    return statSync(path).isDirectory()
  } catch {
    return undefined
  }
}

function readTextOf(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

function listEntriesOf(folder: string): { name: string; dir: boolean }[] {
  try {
    return readdirSync(folder, { withFileTypes: true }).map((one) => ({
      name: one.name,
      dir: one.isDirectory()
    }))
  } catch {
    return []
  }
}

/** This machine. */
export const thisMachine = (): Machine => ({
  platform: process.platform,
  home: realPathOf(homedir()),
  realPath: realPathOf,
  isFolder: isFolderAt,
  readText: readTextOf,
  listEntries: listEntriesOf
})

/** Folders that hold no secret of the user's own, and too much to search. */
const NOT_SEARCHED = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  '.venv',
  'venv',
  '__pycache__',
  '.dart_tool',
  '.gradle',
  '.next',
  'Pods',
  'build',
  'dist',
  'target'
])

/**
 * The files of the project that hold secrets by their name, found when the
 * agent starts, up to `limit` entries searched. On macOS the fence closes them
 * by their name, the day they are made too; on Linux, and to Codex's own
 * sandbox, only the files found are closed.
 */
export function secretsIn(project: string, machine: Machine, limit = 20_000): string[] {
  if (machine.listEntries === undefined) return []
  const found: string[] = []
  const folders = [project]
  let seen = 0
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    for (const one of machine.listEntries(folder)) {
      if (++seen > limit) return found
      const path = join(folder, one.name)
      if (one.dir) {
        if (!NOT_SEARCHED.has(one.name)) folders.push(path)
      } else if (isSecret(one.name)) found.push(path)
    }
  }
  return found
}

/**
 * The fence of one agent of a CLI in its project. `programs` are what the app
 * starts; `env` is the environment it gives them, with the PATH they use.
 * `mode` is the part the mode of the session chooses; the rest is the same
 * for every mode.
 */
export function buildFence(
  project: string,
  closedPaths: ClosedPath[],
  needs: Needs,
  programs: string[],
  env: NodeJS.ProcessEnv,
  mode: ModeFence,
  machine: Machine = thisMachine()
): Fence {
  const { platform, home } = machine
  const roots = personalRoots(platform, home)
  const root = machine.realPath(project)
  const open = new Map<string, Opening>()
  const add = (path: string, write: boolean, prefix?: boolean): void => {
    const full = machine.realPath(path)
    const before = open.get(full)
    open.set(full, {
      path: full,
      write: write || before?.write === true,
      ...(prefix || before?.prefix ? { prefix: true } : {})
    })
  }
  for (const own of needs.own) add(join(home, own.path), own.write, own.prefix)
  const moved = needs.moved === undefined ? undefined : env[needs.moved]
  if (moved !== undefined && isAbsolute(moved)) add(moved, true)
  // Git reads who the user is.
  for (const path of ['.gitconfig', '.config/git']) add(join(home, path), false)
  const keychain = needs.keychain(machine)
  // The keychain of macOS reads its files: it writes through them too, so they stay read-only and
  // a CLI that cannot write its login there keeps it in its own folder.
  if (keychain && platform === 'darwin') add(join(home, 'Library/Keychains'), false)
  for (const program of programs) {
    const found = machine.realPath(program)
    // The folder of the program: what it loads lies beside it.
    if (roots.some((one) => isInside(one, found))) add(dirname(found), false)
  }
  // The folders of the other CLIs stay closed: one CLI never reads the login of another.
  const others = Object.values(NEEDS)
    .filter((one) => one !== needs)
    .flatMap((one) => [
      ...one.own.map((own) => machine.realPath(join(home, own.path))),
      ...(one.moved !== undefined && isAbsolute(env[one.moved] ?? '')
        ? [machine.realPath(env[one.moved] as string)]
        : [])
    ])
  for (const folder of toolFolders(env.PATH ?? '', home, roots, others)) add(folder, false)
  open.delete(home)

  const closed: Closed[] = closedPaths
    .map((one) => {
      const full = machine.realPath(join(root, one.path))
      // Not there yet: closed as a file, for the day it is.
      return { path: full, dir: machine.isFolder(full) === true }
    })
    // A closed path that lies outside the project is no path of the project.
    .filter((one) => isInside(root, one.path) && one.path !== root)
  // The files that hold secrets by their name, closed without the user ticking them.
  for (const path of secretsIn(root, machine)) {
    if (!closed.some((one) => isInside(one.path, path))) closed.push({ path, dir: false })
  }

  const sockets: Closed[] = []
  const agent = env.SSH_AUTH_SOCK
  if (agent !== undefined && isAbsolute(agent))
    sockets.push({ path: machine.realPath(agent), dir: false })
  // On Linux the Secret Service and the other sockets of the user are in the folder of its session.
  const runtime = env.XDG_RUNTIME_DIR
  if (platform === 'linux' && !keychain && runtime !== undefined && isAbsolute(runtime)) {
    sockets.push({ path: machine.realPath(runtime), dir: true })
  }
  // The sockets of Docker and Podman: through them a program starts a container that sees the
  // whole disk, outside the fence. On macOS they lie in the home folder, which is closed already.
  const host = env.DOCKER_HOST
  const engines = [
    '/var/run/docker.sock',
    '/run/podman/podman.sock',
    ...(runtime !== undefined && isAbsolute(runtime)
      ? [join(runtime, 'docker.sock'), join(runtime, 'podman', 'podman.sock')]
      : []),
    ...(host?.startsWith('unix:///') ? [host.slice('unix://'.length)] : [])
  ]
  for (const engine of engines) {
    const path = machine.realPath(engine)
    if (sockets.some((one) => isInside(one.path, path))) continue
    sockets.push({ path, dir: false })
  }

  // The temporary folders: the system's, and the user's own, with its caches beside on macOS.
  const temp = new Set(
    platform === 'darwin' ? ['/private/tmp', '/private/var/tmp'] : ['/tmp', '/var/tmp']
  )
  const tmpdir = env.TMPDIR
  if (tmpdir !== undefined && isAbsolute(tmpdir)) {
    const own = machine.realPath(tmpdir)
    temp.add(own)
    if (platform === 'darwin' && basename(own) === 'T') temp.add(join(dirname(own), 'C'))
  }

  return {
    project: root,
    readonly: mode.projectAccess === 'read-only',
    closed,
    open: [...open.values()].filter((one) => !isInside(root, one.path)),
    roots,
    temp: [...temp],
    sockets,
    keychain
  }
}

/** Where a program on the PATH is. Undefined when it is not installed. */
function findOnPath(binary: string, path: string): string | undefined {
  for (const dir of path.split(delimiter)) {
    if (dir !== '' && existsSync(join(dir, binary))) return join(dir, binary)
  }
  return undefined
}

let linuxTool: { found: string | undefined } | undefined

/**
 * The sandbox of this system: the program that starts another inside a
 * fence. Undefined where there is none, or where the system forbids what it
 * needs: then nothing holds the agents to the fence.
 */
export function sandboxTool(platform = process.platform): string | undefined {
  if (platform === 'darwin') {
    return existsSync('/usr/bin/sandbox-exec') ? '/usr/bin/sandbox-exec' : undefined
  }
  if (platform !== 'linux') return undefined
  if (linuxTool === undefined) {
    const found = findOnPath(
      'bwrap',
      `${process.env.PATH ?? ''}${delimiter}/usr/bin${delimiter}/bin`
    )
    let works = false
    if (found !== undefined) {
      try {
        // Some systems have bwrap and forbid the namespaces it needs.
        execFileSync(
          found,
          ['--dev-bind', '/', '/', '--unshare-pid', '--proc', '/proc', '--', 'true'],
          { stdio: 'ignore', timeout: 5000 }
        )
        works = true
      } catch {
        works = false
      }
    }
    linuxTool = { found: works ? found : undefined }
  }
  return linuxTool.found
}

/**
 * The program to start, inside the fence. Without a fence, or on a system
 * without a sandbox, the program as it is.
 */
export function insideFence(
  fence: Fence | undefined,
  file: string,
  args: string[],
  platform = process.platform
): { file: string; args: string[] } {
  const tool = sandboxTool(platform)
  if (fence === undefined || tool === undefined) return { file, args }
  // The sandbox starts the program by its real path: a link may lead through a closed folder.
  const wrapped = fencedCommand(platform, fence, realPathOf(file), args, existsSync)
  return wrapped === undefined ? { file, args } : { file: tool, args: wrapped.args }
}
