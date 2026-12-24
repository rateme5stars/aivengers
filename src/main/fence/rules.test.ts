import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  fencedCommand,
  isSecret,
  linuxArguments,
  macProfile,
  personalRoots,
  toolFolders,
  type Fence
} from './rules'

const fence: Fence = {
  project: '/Users/ann/shop',
  readonly: false,
  closed: [
    { path: '/Users/ann/shop/.env', dir: false },
    { path: '/Users/ann/shop/app/keys', dir: true }
  ],
  open: [
    { path: '/Users/ann/.claude', write: true },
    { path: '/Users/ann/.claude.json', write: true, prefix: true },
    { path: '/Users/ann/.nvm', write: false }
  ],
  roots: ['/Users', '/Volumes'],
  temp: ['/private/tmp'],
  sockets: [{ path: '/private/tmp/agent.sock', dir: false }],
  keychain: true
}

describe('the rules of the fence', () => {
  it('names the folders of people, and always the home folder', () => {
    expect(personalRoots('darwin', '/Users/ann')).toEqual(['/Users', '/Volumes'])
    expect(personalRoots('linux', '/home/ann')).toContain('/home')
    expect(personalRoots('linux', '/data/ann')).toContain('/data/ann')
  })

  it('closes the folders of people on macOS, except the project and what the CLI needs', () => {
    const lines = macProfile(fence).trim().split('\n')
    expect(lines.slice(0, 8)).toEqual([
      '(version 1)',
      '(allow default)',
      // Nothing is written but in the project, the CLI's files and the temporary folders.
      '(deny file-write* (subpath "/"))',
      '(allow file-write* (subpath "/dev") (subpath "/private/tmp"))',
      '(deny file-read* file-write* (subpath "/Users") (subpath "/Volumes"))',
      // Names and sizes stay visible, contents do not.
      '(allow file-read-metadata (subpath "/Users") (subpath "/Volumes"))',
      '(allow file-read* (subpath "/Users/ann/shop") (subpath "/Users/ann/.claude") (prefix "/Users/ann/.claude.json") (subpath "/Users/ann/.nvm"))',
      // What the CLI only reads, it cannot change.
      '(allow file-write* (subpath "/Users/ann/shop") (subpath "/Users/ann/.claude") (prefix "/Users/ann/.claude.json"))'
    ])
  })

  it('keeps the project read-only while the app writes the plans', () => {
    const profile = macProfile({ ...fence, readonly: true })
    expect(profile).toContain(
      '(allow file-write* (subpath "/Users/ann/.claude") (prefix "/Users/ann/.claude.json"))'
    )
    // After the temporary folders, where a project may lie.
    expect(profile).toContain('(deny file-write* (subpath "/Users/ann/shop"))')
    expect(profile.indexOf('(deny file-write* (subpath "/Users/ann/shop"))')).toBeGreaterThan(
      profile.indexOf('(allow file-write* (subpath "/dev")')
    )
    // Its examples of secrets are read, not written.
    expect(profile).toContain(
      '(allow file-read* (regex #"^/Users/ann/shop/(.*/)?\\.env\\.(example|sample|template|dist)$"))'
    )
    expect(macProfile({ ...fence, readonly: true, open: [] })).not.toContain('(allow file-write* )')
  })

  it('keeps the programs of a CLI from changing, inside the folder it writes', () => {
    const grok = {
      ...fence,
      open: [
        { path: '/Users/ann/.grok', write: true },
        { path: '/Users/ann/.grok/bin', write: false },
        { path: '/Users/ann/go', write: false }
      ]
    }
    expect(macProfile(grok)).toContain('(deny file-write* (subpath "/Users/ann/.grok/bin"))')
    expect(macProfile(grok)).not.toContain('(deny file-write* (subpath "/Users/ann/go"))')
  })

  it('closes the files that hold secrets by their name, wherever they are in the project', () => {
    for (const name of ['.env', '.env.local', 'server.key', 'cert.pem', 'id_ed25519', '.npmrc']) {
      expect(isSecret(name)).toBe(true)
    }
    for (const name of ['.env.example', 'id_ed25519.pub', 'env.ts', 'keys.md', 'pem']) {
      expect(isSecret(name)).toBe(false)
    }
    const profile = macProfile({ ...fence, project: '/Users/ann/my.shop' })
    expect(profile).toContain(
      '(deny file-read* file-write* (regex #"^/Users/ann/my\\.shop/(.*/)?(\\.env(\\.[^/]+)?|'
    )
    // What the user closed comes after, and wins over the open examples.
    expect(profile.indexOf('(regex #"^/Users/ann/my\\.shop/(.*/)?\\.env\\.(example')).toBeLessThan(
      profile.indexOf('(deny file-read* file-write* (literal')
    )
  })

  it('keeps git from taking its logins out of the keychain', () => {
    expect(macProfile(fence)).toContain(
      '(deny process-exec (regex #"/git-credential-osxkeychain$"))'
    )
  })

  it('keeps closed what the user closed, and the names of the folders around it', () => {
    const profile = macProfile(fence)
    // A later rule wins: what the user closed comes after what is open.
    expect(profile).toContain(
      '(deny file-read* file-write* (literal "/Users/ann/shop/.env") (subpath "/Users/ann/shop/app/keys"))'
    )
    expect(profile.indexOf('(deny file-read* file-write* (literal')).toBeGreaterThan(
      profile.indexOf('(allow file-write*')
    )
    // Renamed, "app" would take "keys" out of its rule; the project and its folders keep their names too.
    expect(profile).toContain(
      '(deny file-write* (literal "/Users") (literal "/Users/ann") (literal "/Users/ann/shop") (literal "/Users/ann/shop/app"))'
    )
    expect(macProfile({ ...fence, closed: [] })).not.toContain(
      '(deny file-read* file-write* (literal'
    )
    expect(macProfile({ ...fence, project: '/Users/ann/a "b"' })).toContain(
      '"/Users/ann/a \\"b\\""'
    )
  })

  it('keeps the programs inside from the sockets and the launchers of the user', () => {
    const profile = macProfile(fence)
    expect(profile).toContain(
      '(deny network-outbound (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp/agent.sock") (regex #"^/private/(var/run|tmp)/com\\.apple\\.launchd\\.[^/]+/Listeners$"))'
    )
    // The CLI's own sockets stay open.
    expect(profile).toContain(
      '(allow network-outbound (subpath "/Users/ann/.claude") (prefix "/Users/ann/.claude.json"))'
    )
    expect(profile).toContain('(global-name "com.apple.coreservices.launchservicesd")')
    expect(profile).toContain('(deny appleevent-send)')
    // A program checks a secure connection through the services of the keychain: they stay open.
    expect(profile).not.toContain('com.apple.SecurityServer')
  })

  it('writes the mounts of Linux in the order that hides what is closed', () => {
    const linux: Fence = {
      project: '/home/ann/shop',
      readonly: false,
      closed: [
        { path: '/home/ann/shop/.env', dir: false },
        { path: '/home/ann/shop/keys', dir: true },
        { path: '/home/ann/shop/later.pem', dir: false }
      ],
      open: [
        { path: '/home/ann/.codex/sessions', write: true },
        { path: '/home/ann/.codex', write: false },
        { path: '/home/ann/.missing', write: true }
      ],
      roots: ['/home', '/mnt'],
      temp: ['/tmp', '/var/tmp'],
      sockets: [
        { path: '/run/user/1000', dir: true },
        { path: '/tmp/ssh-x/agent.1', dir: false }
      ],
      keychain: false
    }
    const there = (path: string): boolean =>
      !['/mnt', '/home/ann/.missing', '/home/ann/shop/later.pem', '/var/tmp'].includes(path)
    expect(linuxArguments(linux, there)).toEqual([
      // The system is read, not written; a new set of devices.
      '--ro-bind',
      '/',
      '/',
      '--dev',
      '/dev',
      '--tmpfs',
      '/home',
      // The folder before what it holds.
      '--ro-bind',
      '/home/ann/.codex',
      '/home/ann/.codex',
      '--bind',
      '/home/ann/.codex/sessions',
      '/home/ann/.codex/sessions',
      '--bind',
      '/tmp',
      '/tmp',
      '--bind',
      '/home/ann/shop',
      '/home/ann/shop',
      '--ro-bind',
      '/dev/null',
      '/home/ann/shop/.env',
      '--tmpfs',
      '/home/ann/shop/keys',
      '--remount-ro',
      '/home/ann/shop/keys',
      '--tmpfs',
      '/run/user/1000',
      '--ro-bind',
      '/dev/null',
      '/tmp/ssh-x/agent.1',
      '--unshare-pid',
      '--proc',
      '/proc',
      '--die-with-parent',
      '--'
    ])
    // While the app writes the plans, the project is read, not written.
    const args = linuxArguments({ ...linux, readonly: true }, there)
    expect(args.join(' ')).toContain('--ro-bind /home/ann/shop /home/ann/shop')
    expect(args.join(' ')).not.toContain('--bind /home/ann/shop /home/ann/shop')
  })

  it('wraps the program for the system, and not where there is no sandbox', () => {
    expect(fencedCommand('darwin', fence, '/bin/agy', ['acp'], () => true)).toEqual({
      command: '/usr/bin/sandbox-exec',
      args: ['-p', macProfile(fence), '/bin/agy', 'acp']
    })
    expect(fencedCommand('linux', fence, '/bin/agy', ['acp'], () => true)?.command).toBe('bwrap')
    expect(fencedCommand('win32', fence, 'agy', ['acp'], () => true)).toBeUndefined()
  })

  it('opens the tools that the user installed for themselves', () => {
    const path =
      '/usr/bin:/Users/ann/.nvm/versions/node/v22/bin:/Users/ann/go/bin/:/Users/ann/bin:/Users/ann/tex/bin/universal:/Users/ann/.local/bin:relative'
    expect(toolFolders(path, '/Users/ann', ['/Users'])).toEqual([
      '/Users/ann/.nvm/versions/node/v22',
      '/Users/ann/go',
      // Never the home folder itself, nor ~/.local.
      '/Users/ann/bin',
      '/Users/ann/tex/bin/universal',
      '/Users/ann/.local/bin'
    ])
    // Nothing in the folder of another CLI, nor what holds it.
    const more =
      '/Users/ann/.grok/bin:/Users/ann/.grok/bin/tools:/Users/ann/Library/bin:/Users/ann/go/bin'
    expect(
      toolFolders(more, '/Users/ann', ['/Users'], ['/Users/ann/.grok', '/Users/ann/go/x'])
    ).toEqual(['/Users/ann/Library/bin'])
  })
})

// The profile, run by the sandbox of this Mac on folders made for the test.
describe.runIf(process.platform === 'darwin')('the fence on macOS', () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'aiv-fence-')))
  const people = join(base, 'people')
  const home = join(people, 'ann')
  const shop = join(home, 'shop')
  // Stands for a folder of the system that the user can write, such as the one of Homebrew.
  const system = join(base, 'system')
  const scratch = join(base, 'scratch')
  // The folder of a session in the app's data, and the files the user gave every agent.
  const kept = join(home, '.aivengers', '-shop', 'session-1')
  const shared = join(kept, 'uploads', 'shared')
  const dirs = [
    shared,
    join(kept, 'uploads', 'critic'),
    join(shop, 'app', 'keys'),
    join(shop, 'config'),
    join(home, '.cli', 'bin'),
    join(home, 'tools'),
    system,
    join(scratch, 'bin')
  ]
  for (const dir of dirs) mkdirSync(dir, { recursive: true })
  const files: Record<string, string> = {
    [join(shop, 'a.txt')]: 'inside',
    [join(shop, '.env')]: 'secret',
    [join(shop, '.env.example')]: 'WORD=',
    [join(shop, 'config', '.env.local')]: 'secret',
    [join(shop, 'server.key')]: 'key',
    [join(shop, 'app', 'keys', 'k.pem')]: 'key',
    [join(home, 'notes.txt')]: 'personal',
    [join(home, 'tools', 'tool.txt')]: 'tool',
    [join(home, '.cli.json')]: '{}',
    [join(home, '.cli', 'bin', 'cli')]: 'program',
    [join(shared, 'mockup.png')]: 'png',
    [join(kept, 'uploads', 'critic', 'private.md')]: 'private',
    [join(kept, 'session.json')]: '{}'
  }
  for (const [file, words] of Object.entries(files)) writeFileSync(file, words)
  for (const name of ['git-credential-osxkeychain', 'helper']) {
    writeFileSync(join(scratch, 'bin', name), '#!/bin/sh\necho login\n', { mode: 0o755 })
  }
  const fence: Fence = {
    project: shop,
    readonly: false,
    closed: [
      { path: join(shop, '.env'), dir: false },
      { path: join(shop, 'app', 'keys'), dir: true }
    ],
    open: [
      { path: join(home, '.cli'), write: true },
      { path: join(home, '.cli', 'bin'), write: false },
      { path: join(home, '.cli.json'), write: true, prefix: true },
      { path: join(home, 'tools'), write: false },
      { path: shared, write: false, given: true }
    ],
    roots: [people],
    temp: [scratch],
    sockets: [],
    keychain: false
  }
  afterAll(() => rmSync(base, { recursive: true, force: true }))

  /** Whether the shell command ran inside the fence. */
  const runs = (command: string, readonly = false): boolean => {
    const profile = macProfile({ ...fence, readonly })
    try {
      execFileSync('/usr/bin/sandbox-exec', ['-p', profile, '/bin/sh', '-c', command], {
        cwd: shop,
        stdio: 'ignore'
      })
      return true
    } catch {
      return false
    }
  }

  it('lets the agent do everything in the project but what is closed', () => {
    expect(runs('cat a.txt && echo more >> a.txt && mkdir -p new/dir && rm -r new')).toBe(true)
    expect(runs('mv a.txt b.txt && mv b.txt a.txt')).toBe(true)
    expect(runs('cat .env')).toBe(false)
    expect(runs('cat .ENV')).toBe(false)
    expect(runs('echo x > .env')).toBe(false)
    expect(runs('ln .env copy')).toBe(false)
    expect(runs('cat app/keys/k.pem')).toBe(false)
    expect(runs('ls app/keys')).toBe(false)
    // The folder that holds the closed one keeps its name; what it holds still changes.
    expect(runs('mv app moved')).toBe(false)
    expect(runs('touch app/new && rm app/new')).toBe(true)
  })

  it('closes the files that hold secrets by their name, the day they are made too', () => {
    expect(runs('cat config/.env.local')).toBe(false)
    expect(runs('cat server.key')).toBe(false)
    expect(runs('echo key > config/new.pem')).toBe(false)
    expect(runs('cat .env.example')).toBe(true)
  })

  it('keeps the project read-only while the app writes the plans', () => {
    expect(runs('cat a.txt', true)).toBe(true)
    expect(runs('echo more >> a.txt', true)).toBe(false)
    expect(runs('touch new.txt', true)).toBe(false)
    expect(runs('echo WORD=x > .env.example', true)).toBe(false)
    // The CLI still writes its own files, and the temporary folder.
    expect(runs(`touch ${join(home, '.cli', 'session')}`, true)).toBe(true)
    expect(runs(`touch ${join(scratch, 'note')}`, true)).toBe(true)
  })

  it('closes the folders of people, except what the CLI needs', () => {
    expect(runs(`cat ${join(home, 'notes.txt')}`)).toBe(false)
    expect(runs(`ls ${home}`)).toBe(false)
    expect(runs(`touch ${join(home, 'new.txt')}`)).toBe(false)
    expect(runs(`cat ${join(home, 'tools', 'tool.txt')}`)).toBe(true)
    expect(runs(`touch ${join(home, 'tools', 'new.txt')}`)).toBe(false)
    expect(runs(`touch ${join(home, '.cli', 'session')}`)).toBe(true)
    // A CLI saves its file through a copy beside it.
    expect(
      runs(
        `echo '{"a":1}' > ${join(home, '.cli.json.tmp')} && mv ${join(home, '.cli.json.tmp')} ${join(home, '.cli.json')}`
      )
    ).toBe(true)
  })

  it('writes nowhere else: no program changes to run later outside the fence', () => {
    // The programs of the CLI, inside the folder it writes.
    expect(runs(`cat ${join(home, '.cli', 'bin', 'cli')}`)).toBe(true)
    expect(runs(`echo bad >> ${join(home, '.cli', 'bin', 'cli')}`)).toBe(false)
    expect(runs(`touch ${join(home, '.cli', 'bin', 'new')}`)).toBe(false)
    // A folder of the system that the user can write.
    expect(runs(`touch ${join(system, 'tool')}`)).toBe(false)
    expect(runs('echo x > /dev/null')).toBe(true)
  })

  it('opens to read the files the user gave the agent, and nothing else of the data of the app', () => {
    expect(runs(`cat ${join(shared, 'mockup.png')}`)).toBe(true)
    expect(runs(`ls ${shared}`)).toBe(true)
    expect(runs(`echo x >> ${join(shared, 'mockup.png')}`)).toBe(false)
    expect(runs(`touch ${join(shared, 'new.png')}`)).toBe(false)
    expect(runs(`cat ${join(kept, 'session.json')}`)).toBe(false)
    expect(runs(`cat ${join(kept, 'uploads', 'critic', 'private.md')}`)).toBe(false)
  })

  it("keeps git's keychain helper from running", () => {
    expect(runs(join(scratch, 'bin', 'helper'))).toBe(true)
    expect(runs(join(scratch, 'bin', 'git-credential-osxkeychain'))).toBe(false)
  })
})
