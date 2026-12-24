import { posix } from 'path'

// What an agent can reach on this machine, held by the operating system and
// not by the agent. The app starts each CLI inside the fence; every program
// that the CLI starts inherits it, and no program inside can loosen it.
//
// Inside the project an agent reads everything, except the paths that the
// user closed and the files that hold secrets by their name; while the app
// only writes plans, it changes nothing there. Outside it, the folders of
// people are closed, except what its CLI needs to run. The folders of the
// system stay readable: programs and libraries are there, and no personal
// data. Nothing is written outside the project, the CLI's own files and the
// temporary folders, so that no program changes to run later outside the
// fence. Nothing here touches the disk: the paths arrive real and absolute.

/** A path that the user closed to the agents. */
export interface Closed {
  /** The real, absolute path. */
  path: string
  /** A folder is closed with all it holds. */
  dir: boolean
}

/** A path outside the project that a CLI needs, or that holds files the user gave the agent. */
export interface Opening {
  /** The real, absolute path. */
  path: string
  /** The CLI writes there; else it only reads. */
  write: boolean
  /**
   * Every name that begins with the path is open too: a CLI that saves
   * ".claude.json" writes ".claude.json.lock" and a temporary copy beside it.
   */
  prefix?: boolean
  /** It holds files the user gave the agent, not something its CLI needs. */
  given?: boolean
}

/**
 * What a mode chooses of the fence. All the rest is the same for every mode,
 * and no mode opens it: personal data outside the project, the files of
 * secrets, the paths the user closed, the sockets that sign in or start
 * containers.
 */
export interface ModeFence {
  /** Whether the agents only read the files of the project, or change them too. */
  projectAccess: 'read-only' | 'read-write'
}

export interface Fence {
  /** The real path of the project folder. */
  project: string
  /** The agents change no file of the project: the mode chose `read-only`. */
  readonly: boolean
  closed: Closed[]
  /** What the CLI needs outside the project: its own files, its program, the tools. */
  open: Opening[]
  /** Where personal data lives on this machine: closed, except the project and `open`. */
  roots: string[]
  /** The temporary folders, outside `roots`: the only ones written besides the project and `open`. */
  temp: string[]
  /**
   * Sockets that sign in for the user, such as the one of ssh-agent, or a
   * folder of them: closed to every program inside.
   */
  sockets: Closed[]
  /**
   * The CLI keeps its login in the keychain of the system. On Linux the
   * sockets of the user's session, the Secret Service among them, then stay
   * open. On macOS the files of the keychain are what holds its items: they
   * are open only to such a CLI (see machine.ts), and its services stay open
   * to all, for a program checks a secure connection through them.
   */
  keychain: boolean
}

/** The names of the files that hold secrets: environments, keys and logins. */
const SECRET = String.raw`\.env(\.[^/]+)?|[^/]+\.(pem|key|p12|pfx|jks|keystore)|id_(rsa|dsa|ecdsa|ed25519)|\.(npmrc|pypirc|netrc|git-credentials)`

/** The examples of an environment, which hold none: they stay open. */
const EXAMPLE = String.raw`\.env\.(example|sample|template|dist)`

/** Whether the name of a file says it holds a secret. */
export function isSecret(name: string): boolean {
  return new RegExp(`^(${SECRET})$`).test(name) && !new RegExp(`^${EXAMPLE}$`).test(name)
}

/** A path, as a regular expression that matches it alone. */
function exactPathPattern(path: string): string {
  return path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** The folders that hold the data of people, by platform. The home folder is always one. */
export function personalRoots(platform: NodeJS.Platform, home: string): string[] {
  const roots =
    platform === 'darwin'
      ? ['/Users', '/Volumes']
      : ['/home', '/root', '/mnt', '/media', '/run/media', '/srv']
  return roots.some((root) => isInside(root, home)) ? roots : [...roots, home]
}

/** Whether `path` is `folder` or inside it. */
export function isInside(folder: string, path: string): boolean {
  return path === folder || path.startsWith(folder.endsWith('/') ? folder : folder + '/')
}

/** The folders above a path, the nearest first, without the root of the disk. */
function foldersAbove(path: string): string[] {
  const folders: string[] = []
  for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) {
    folders.push(path.slice(0, at))
  }
  return folders
}

function quotedPath(path: string): string {
  return `"${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function subpathRules(paths: string[]): string {
  return paths.map((path) => `(subpath ${quotedPath(path)})`).join(' ')
}

function openingRules(open: Opening[]): string {
  return open
    .map((one) => `(${one.prefix ? 'prefix' : 'subpath'} ${quotedPath(one.path)})`)
    .join(' ')
}

/** The services through which a program asks macOS to start another, outside the fence. */
const LAUNCHERS =
  '(global-name "com.apple.coreservices.launchservicesd") (global-name-prefix "com.apple.lsd.") (global-name "com.apple.coreservices.appleevents")'

/** Where launchd keeps the sockets that it opens for the user, as the one of ssh-agent. */
const LAUNCHD_SOCKETS =
  '(regex #"^/private/(var/run|tmp)/com\\.apple\\.launchd\\.[^/]+/Listeners$")'

/** The helper through which git reads its logins in the keychain, without asking the user. */
const GIT_KEYCHAIN = '(regex #"/git-credential-osxkeychain$")'

/**
 * The profile for sandbox-exec, the sandbox of macOS. A later rule wins over
 * an earlier one.
 */
export function macProfile(fence: Fence): string {
  const project = quotedPath(fence.project)
  const writable = fence.open.filter((one) => one.write)
  // What the CLI only reads inside a folder it writes: its programs, which no command changes.
  const locked = fence.open.filter(
    (one) =>
      !one.write && writable.some((open) => open.path !== one.path && isInside(open.path, one.path))
  )
  const written = [...(fence.readonly ? [] : [`(subpath ${project})`]), openingRules(writable)]
  const lines = [
    '(version 1)',
    '(allow default)',
    // Nothing is written but where the rules below say: no program of the machine, a CLI or a
    // tool of Homebrew, changes to run later outside the fence.
    '(deny file-write* (subpath "/"))',
    `(allow file-write* (subpath "/dev") ${subpathRules(fence.temp)})`,
    `(deny file-read* file-write* ${subpathRules(fence.roots)})`,
    // The name and the size of a file stay visible, not its content, and a folder cannot be
    // listed. Without this a CLI cannot follow its own links or check a secure connection.
    `(allow file-read-metadata ${subpathRules(fence.roots)})`,
    `(allow file-read* (subpath ${project}) ${openingRules(fence.open)})`
  ]
  if (written.join('') !== '') lines.push(`(allow file-write* ${written.join(' ').trim()})`)
  // The project may lie in a temporary folder.
  if (fence.readonly) lines.push(`(deny file-write* (subpath ${project}))`)
  if (locked.length > 0) lines.push(`(deny file-write* ${openingRules(locked)})`)
  // A folder that holds a closed path keeps its name: renamed, it would take the path out of its
  // rule. What it holds still changes. The project and the folders above it keep theirs too.
  const kept = new Set([fence.project, ...foldersAbove(fence.project)])
  for (const one of fence.closed) {
    for (const folder of foldersAbove(one.path))
      if (isInside(fence.project, folder)) kept.add(folder)
  }
  const literals = [...kept].sort().map((path) => `(literal ${quotedPath(path)})`)
  lines.push(`(deny file-write* ${literals.join(' ')})`)
  // The files that hold secrets by their name, wherever they are in the project, the day they
  // are made too; their examples stay open.
  const inside = `^${exactPathPattern(fence.project)}/(.*/)?`
  lines.push(`(deny file-read* file-write* (regex #"${inside}(${SECRET})$"))`)
  lines.push(
    `(allow file-read*${fence.readonly ? '' : ' file-write*'} (regex #"${inside}${EXAMPLE}$"))`
  )
  if (fence.closed.length > 0) {
    const closed = fence.closed
      .map((one) => `(${one.dir ? 'subpath' : 'literal'} ${quotedPath(one.path)})`)
      .join(' ')
    lines.push(`(deny file-read* file-write* ${closed})`)
  }
  // A socket in a closed folder is closed too: only the CLI's own stay open.
  const sockets = [
    subpathRules([...fence.roots, ...fence.sockets.map((one) => one.path)]),
    LAUNCHD_SOCKETS
  ].join(' ')
  lines.push(`(deny network-outbound ${sockets})`)
  if (writable.length > 0) lines.push(`(allow network-outbound ${openingRules(writable)})`)
  lines.push(`(deny mach-lookup ${LAUNCHERS})`, '(deny appleevent-send)')
  // The keychain stays open to a CLI that keeps its login there, and with it every item that
  // trusts a helper: git's logins would come out without the user being asked.
  lines.push(`(deny process-exec ${GIT_KEYCHAIN})`)
  return lines.join('\n') + '\n'
}

/**
 * The arguments for bwrap, the sandbox of Linux, up to the program to run. A
 * later mount lies over an earlier one. `exists` says which paths are there:
 * bwrap cannot mount over a path that is not.
 */
export function linuxArguments(fence: Fence, exists: (path: string) => boolean): string[] {
  // The system can be read, not written; the devices are a new set of the harmless ones.
  const args = ['--ro-bind', '/', '/', '--dev', '/dev']
  // An empty folder lies over each folder of people.
  for (const root of fence.roots) if (exists(root)) args.push('--tmpfs', root)
  // A folder comes before what it holds, or it would lie over it.
  const open = [...fence.open].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  for (const one of open) {
    if (!exists(one.path) || isInside(fence.project, one.path)) continue
    args.push(one.write ? '--bind' : '--ro-bind', one.path, one.path)
  }
  for (const one of fence.temp) {
    if (exists(one) && !isInside(fence.project, one)) args.push('--bind', one, one)
  }
  // After the temporary folders: the project may lie in one.
  args.push(fence.readonly ? '--ro-bind' : '--bind', fence.project, fence.project)
  // A mount cannot be renamed, and it moves with its folder: what is closed stays closed. An
  // empty folder that cannot change lies over a closed one, so that writing there fails too.
  for (const one of fence.closed) {
    if (!exists(one.path)) continue
    if (one.dir) args.push('--tmpfs', one.path, '--remount-ro', one.path)
    else args.push('--ro-bind', '/dev/null', one.path)
  }
  for (const socket of fence.sockets) {
    if (!exists(socket.path)) continue
    if (socket.dir) args.push('--tmpfs', socket.path)
    else args.push('--ro-bind', '/dev/null', socket.path)
  }
  // The programs outside are not seen: through /proc a program reaches the files they see.
  args.push('--unshare-pid', '--proc', '/proc', '--die-with-parent', '--')
  return args
}

/** The program and its arguments, inside the fence. Undefined on a platform without a sandbox. */
export function fencedCommand(
  platform: NodeJS.Platform,
  fence: Fence,
  command: string,
  args: string[],
  exists: (path: string) => boolean
): { command: string; args: string[] } | undefined {
  if (platform === 'darwin') {
    return { command: '/usr/bin/sandbox-exec', args: ['-p', macProfile(fence), command, ...args] }
  }
  if (platform === 'linux') {
    return { command: 'bwrap', args: [...linuxArguments(fence, exists), command, ...args] }
  }
  return undefined
}

/**
 * The folders of the tools on the PATH that are inside a personal folder: a
 * language or a build tool that the user installed for themselves. A folder
 * named "bin" opens the installation it belongs to. `others` are the folders
 * of the other CLIs, with their logins: nothing in them opens, nor what holds
 * them, even when the PATH leads there.
 */
export function toolFolders(
  path: string,
  home: string,
  roots: string[],
  others: string[] = []
): string[] {
  const folders = new Set<string>()
  // Folders where many programs keep their data, logins among them: only their "bin" opens.
  const shared = [home, `${home}/.local`, `${home}/.config`, `${home}/Library`]
  for (const entry of path.split(':')) {
    if (entry === '' || !entry.startsWith('/')) continue
    if (!roots.some((root) => isInside(root, entry))) continue
    const trimmed = posix.normalize(entry).replace(/(.)\/+$/, '$1')
    const parent = trimmed.replace(/\/bin$/, '')
    const folder = shared.includes(parent) || !isInside(home, parent) ? trimmed : parent
    if (others.some((one) => isInside(one, folder) || isInside(folder, one))) continue
    folders.add(folder)
  }
  folders.delete(home)
  return [...folders]
}
