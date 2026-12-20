import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, describe, expect, it } from 'vitest'
import { fenced, linuxArguments, macProfile, personalRoots, toolFolders, type Fence } from './rules'

const fence: Fence = {
  project: '/Users/ann/shop',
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
    expect(lines.slice(0, 6)).toEqual([
      '(version 1)',
      '(allow default)',
      '(deny file-read* file-write* (subpath "/Users") (subpath "/Volumes"))',
      // Names and sizes stay visible, contents do not.
      '(allow file-read-metadata (subpath "/Users") (subpath "/Volumes"))',
      '(allow file-read* (subpath "/Users/ann/shop") (subpath "/Users/ann/.claude") (prefix "/Users/ann/.claude.json") (subpath "/Users/ann/.nvm"))',
      // What the CLI only reads, it cannot change.
      '(allow file-write* (subpath "/Users/ann/shop") (subpath "/Users/ann/.claude") (prefix "/Users/ann/.claude.json"))'
    ])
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
      sockets: [
        { path: '/run/user/1000', dir: true },
        { path: '/tmp/ssh-x/agent.1', dir: false }
      ],
      keychain: false
    }
    const there = (path: string): boolean =>
      !['/mnt', '/home/ann/.missing', '/home/ann/shop/later.pem'].includes(path)
    expect(linuxArguments(linux, there)).toEqual([
      '--dev-bind',
      '/',
      '/',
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
  })

  it('wraps the program for the system, and not where there is no sandbox', () => {
    expect(fenced('darwin', fence, '/bin/agy', ['acp'], () => true)).toEqual({
      command: '/usr/bin/sandbox-exec',
      args: ['-p', macProfile(fence), '/bin/agy', 'acp']
    })
    expect(fenced('linux', fence, '/bin/agy', ['acp'], () => true)?.command).toBe('bwrap')
    expect(fenced('win32', fence, 'agy', ['acp'], () => true)).toBeUndefined()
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
  })
})

// The profile, run by the sandbox of this Mac on folders made for the test.
describe.runIf(process.platform === 'darwin')('the fence on macOS', () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'aiv-fence-')))
  const people = join(base, 'people')
  const home = join(people, 'ann')
  const shop = join(home, 'shop')
  for (const dir of [join(shop, 'app', 'keys'), join(home, '.cli'), join(home, 'tools')]) {
    mkdirSync(dir, { recursive: true })
  }
  const files: Record<string, string> = {
    [join(shop, 'a.txt')]: 'inside',
    [join(shop, '.env')]: 'secret',
    [join(shop, 'app', 'keys', 'k.pem')]: 'key',
    [join(home, 'notes.txt')]: 'personal',
    [join(home, 'tools', 'tool.txt')]: 'tool',
    [join(home, '.cli.json')]: '{}'
  }
  for (const [file, words] of Object.entries(files)) writeFileSync(file, words)
  const profile = macProfile({
    project: shop,
    closed: [
      { path: join(shop, '.env'), dir: false },
      { path: join(shop, 'app', 'keys'), dir: true }
    ],
    open: [
      { path: join(home, '.cli'), write: true },
      { path: join(home, '.cli.json'), write: true, prefix: true },
      { path: join(home, 'tools'), write: false }
    ],
    roots: [people],
    sockets: [],
    keychain: false
  })
  afterAll(() => rmSync(base, { recursive: true, force: true }))

  /** Whether the shell command ran inside the fence. */
  const runs = (command: string): boolean => {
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
})
