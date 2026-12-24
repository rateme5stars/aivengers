import { describe, expect, it } from 'vitest'
import { buildFence, insideFence, NEEDS, sandboxTool, secretsIn, type Machine } from './machine'
import type { ModeFence } from './rules'

const READ_ONLY: ModeFence = { projectAccess: 'read-only' }

/** A Mac with a few links and folders, as the tests need it. */
function mac(files: Record<string, string> = {}): Machine {
  const links: Record<string, string> = {
    '/Users/ann/.local/bin/claude': '/Users/ann/.local/share/claude/versions/2.1.0',
    '/Users/ann/shop/link-to-keys': '/Users/ann/shop/keys'
  }
  const folders = ['/Users/ann/shop/keys', '/Users/ann/shop/app']
  return {
    platform: 'darwin',
    home: '/Users/ann',
    realPath: (path) => links[path] ?? path,
    isFolder: (path) => (folders.includes(path) ? true : path.endsWith('.env') ? false : undefined),
    readText: (file) => files[file]
  }
}

const env = {
  PATH: '/opt/homebrew/bin:/Users/ann/.local/bin:/Users/ann/go/bin:/usr/bin',
  SSH_AUTH_SOCK: '/private/tmp/com.apple.launchd.x/Listeners',
  TMPDIR: '/var/folders/x/y/T/'
}

describe('the fence of an agent on this machine', () => {
  it('opens what Claude Code needs, and its program where it really is', () => {
    const fence = buildFence(
      '/Users/ann/shop',
      [],
      NEEDS.claude,
      ['/Users/ann/.local/bin/claude'],
      env,
      READ_ONLY,
      mac()
    )
    expect(fence.project).toBe('/Users/ann/shop')
    expect(fence.roots).toEqual(['/Users', '/Volumes'])
    expect(fence.keychain).toBe(true)
    expect(fence.open).toEqual([
      { path: '/Users/ann/.claude', write: true },
      // The program that Chrome starts: read, never written.
      { path: '/Users/ann/.claude/chrome', write: false },
      { path: '/Users/ann/.claude.json', write: true, prefix: true },
      { path: '/Users/ann/.config/anthropic', write: false },
      { path: '/Users/ann/.gitconfig', write: false },
      { path: '/Users/ann/.config/git', write: false },
      // The keychain reads its files.
      { path: '/Users/ann/Library/Keychains', write: false },
      { path: '/Users/ann/.local/share/claude/versions', write: false },
      { path: '/Users/ann/.local/bin', write: false },
      { path: '/Users/ann/go', write: false }
    ])
    expect(fence.sockets).toEqual([
      { path: '/private/tmp/com.apple.launchd.x/Listeners', dir: false },
      // Docker and Podman, through which a container would see the whole disk.
      { path: '/var/run/docker.sock', dir: false },
      { path: '/run/podman/podman.sock', dir: false }
    ])
  })

  it('keeps the project read-only, and writes only in the temporary folders besides', () => {
    const machine: Machine = {
      ...mac(),
      realPath: (path) => (path === '/var/folders/x/y/T/' ? '/private/var/folders/x/y/T' : path)
    }
    const fence = buildFence('/Users/ann/shop', [], NEEDS.grok, [], env, READ_ONLY, machine)
    expect(fence.readonly).toBe(true)
    // The user's own, and its caches beside it on macOS.
    expect(fence.temp).toEqual([
      '/private/tmp',
      '/private/var/tmp',
      '/private/var/folders/x/y/T',
      '/private/var/folders/x/y/C'
    ])
    // Grok's programs lie in the folder it writes: they are only read.
    expect(fence.open).toContainEqual({ path: '/Users/ann/.grok/downloads', write: false })
  })

  it('closes the files of the project that hold secrets by their name', () => {
    const tree: Record<string, { name: string; dir: boolean }[]> = {
      '/Users/ann/shop': [
        { name: '.env', dir: false },
        { name: '.env.example', dir: false },
        { name: 'app', dir: true },
        { name: 'node_modules', dir: true },
        { name: 'keys', dir: true }
      ],
      '/Users/ann/shop/app': [
        { name: 'server.key', dir: false },
        { name: 'main.ts', dir: false }
      ],
      '/Users/ann/shop/node_modules': [{ name: 'test.pem', dir: false }],
      '/Users/ann/shop/keys': [{ name: 'k.pem', dir: false }]
    }
    const machine: Machine = { ...mac(), listEntries: (folder) => tree[folder] ?? [] }
    expect(secretsIn('/Users/ann/shop', machine).sort()).toEqual([
      '/Users/ann/shop/.env',
      '/Users/ann/shop/app/server.key',
      '/Users/ann/shop/keys/k.pem'
    ])
    // A folder the user closed holds them already.
    const fence = buildFence(
      '/Users/ann/shop',
      [{ path: 'keys' }],
      NEEDS.grok,
      [],
      env,
      READ_ONLY,
      machine
    )
    expect(fence.closed.map((one) => one.path).sort()).toEqual([
      '/Users/ann/shop/.env',
      '/Users/ann/shop/app/server.key',
      '/Users/ann/shop/keys'
    ])
    // It stops searching past a limit.
    expect(secretsIn('/Users/ann/shop', machine, 2)).toEqual(['/Users/ann/shop/.env'])
  })

  it('never opens the folder of another CLI, even when the PATH leads there', () => {
    const path = { ...env, PATH: `/Users/ann/.grok/bin:/Users/ann/.config/tool/bin:${env.PATH}` }
    const claude = buildFence('/Users/ann/shop', [], NEEDS.claude, [], path, READ_ONLY, mac())
    const opened = claude.open.map((one) => one.path)
    // Grok's login lies in ~/.grok: Claude Code never reads it.
    expect(opened.filter((one) => one.startsWith('/Users/ann/.grok'))).toEqual([])
    // ~/.config holds the logins of many programs: only the tool's own folder opens.
    expect(opened).toContain('/Users/ann/.config/tool')
    expect(opened).not.toContain('/Users/ann/.config')
    // Grok's own agent has its folder, to write.
    const grok = buildFence('/Users/ann/shop', [], NEEDS.grok, [], path, READ_ONLY, mac())
    expect(grok.open).toContainEqual({ path: '/Users/ann/.grok', write: true })
    // A folder another CLI was moved to stays closed too.
    const moved = {
      ...path,
      CODEX_HOME: '/Users/ann/tools/codex',
      PATH: '/Users/ann/tools/codex/bin'
    }
    expect(
      buildFence('/Users/ann/shop', [], NEEDS.claude, [], moved, READ_ONLY, mac()).open
    ).not.toContainEqual(expect.objectContaining({ path: '/Users/ann/tools/codex' }))
  })

  it('closes the socket that DOCKER_HOST names', () => {
    const docker = { ...env, DOCKER_HOST: 'unix:///opt/engine/docker.sock' }
    expect(
      buildFence('/Users/ann/shop', [], NEEDS.grok, [], docker, READ_ONLY, mac()).sockets
    ).toContainEqual({
      path: '/opt/engine/docker.sock',
      dir: false
    })
  })

  it('keeps the keychain closed to a CLI that keeps its login in a file', () => {
    const codex = buildFence('/Users/ann/shop', [], NEEDS.codex, [], env, READ_ONLY, mac())
    expect(codex.keychain).toBe(false)
    expect(codex.open.map((one) => one.path)).not.toContain('/Users/ann/Library/Keychains')
    // Unless its settings say so.
    const keyring = mac({
      '/Users/ann/.codex/config.toml': 'cli_auth_credentials_store = "keyring"\n'
    })
    expect(
      buildFence('/Users/ann/shop', [], NEEDS.codex, [], env, READ_ONLY, keyring).keychain
    ).toBe(true)
    expect(buildFence('/Users/ann/shop', [], NEEDS.grok, [], env, READ_ONLY, mac()).keychain).toBe(
      false
    )
    expect(buildFence('/Users/ann/shop', [], NEEDS.agy, [], env, READ_ONLY, mac()).keychain).toBe(
      true
    )
  })

  it('opens the folder a CLI was moved to', () => {
    const moved = buildFence(
      '/Users/ann/shop',
      [],
      NEEDS.codex,
      [],
      { ...env, CODEX_HOME: '/Users/ann/work/codex' },
      READ_ONLY,
      mac()
    )
    expect(moved.open).toContainEqual({ path: '/Users/ann/work/codex', write: true })
  })

  it('closes the paths the user ticked, by their real place in the project', () => {
    const fence = buildFence(
      '/Users/ann/shop',
      [
        { path: '.env', why: 'keys' },
        { path: 'link-to-keys' },
        { path: 'later.pem' },
        { path: '../x' }
      ],
      NEEDS.grok,
      [],
      env,
      READ_ONLY,
      mac()
    )
    expect(fence.closed).toEqual([
      { path: '/Users/ann/shop/.env', dir: false },
      { path: '/Users/ann/shop/keys', dir: true },
      // Not there yet: closed as a file.
      { path: '/Users/ann/shop/later.pem', dir: false }
    ])
  })

  it('never opens the home folder, nor a path inside the project', () => {
    const fence = buildFence(
      '/Users/ann/shop',
      [],
      NEEDS.grok,
      ['/Users/ann/shop/bin/tool'],
      { PATH: '/Users/ann/bin/..:/Users/ann/shop/bin' },
      READ_ONLY,
      mac()
    )
    const paths = fence.open.map((one) => one.path)
    expect(paths).not.toContain('/Users/ann')
    expect(paths.some((path) => path.includes('..'))).toBe(false)
    expect(paths.some((path) => path.startsWith('/Users/ann/shop'))).toBe(false)
  })

  it('hides the sockets of the session on Linux, unless the login is in the Secret Service', () => {
    const linux: Machine = { ...mac(), platform: 'linux', home: '/home/ann' }
    const linuxEnv = { PATH: '/usr/bin', XDG_RUNTIME_DIR: '/run/user/1000' }
    const grok = buildFence('/home/ann/shop', [], NEEDS.grok, [], linuxEnv, READ_ONLY, linux)
    expect(grok.roots).toContain('/home')
    // Docker's socket in the closed folder needs nothing more.
    expect(grok.sockets).toEqual([
      { path: '/run/user/1000', dir: true },
      { path: '/var/run/docker.sock', dir: false },
      { path: '/run/podman/podman.sock', dir: false }
    ])
    const agy = buildFence('/home/ann/shop', [], NEEDS.agy, [], linuxEnv, READ_ONLY, linux)
    // The folder stays open for the Secret Service: Docker and Podman of the user close one by one.
    expect(agy.sockets).toEqual([
      { path: '/var/run/docker.sock', dir: false },
      { path: '/run/podman/podman.sock', dir: false },
      { path: '/run/user/1000/docker.sock', dir: false },
      { path: '/run/user/1000/podman/podman.sock', dir: false }
    ])
    // Claude Code keeps its login in its own folder on Linux.
    expect(
      buildFence('/home/ann/shop', [], NEEDS.claude, [], linuxEnv, READ_ONLY, linux).keychain
    ).toBe(false)
  })

  it('lets the agents change the project only when the mode chose it', () => {
    const fence = (mode: ModeFence): ReturnType<typeof buildFence> =>
      buildFence('/Users/ann/shop', [{ path: 'keys' }], NEEDS.grok, [], env, mode, mac())
    const reads = fence({ projectAccess: 'read-only' })
    const writes = fence({ projectAccess: 'read-write' })

    expect(reads.readonly).toBe(true)
    expect(writes.readonly).toBe(false)
    // All the rest is the same, whatever the mode chose.
    expect({ ...writes, readonly: true }).toEqual(reads)
  })

  it('starts the program as it is where the system has no sandbox', () => {
    expect(sandboxTool('win32')).toBeUndefined()
    const fence = buildFence('/Users/ann/shop', [], NEEDS.grok, [], env, READ_ONLY, mac())
    expect(insideFence(fence, 'grok', ['agent'], 'win32')).toEqual({
      file: 'grok',
      args: ['agent']
    })
    expect(insideFence(undefined, 'grok', ['agent'])).toEqual({ file: 'grok', args: ['agent'] })
  })

  it.runIf(process.platform === 'darwin')('starts the program in sandbox-exec on macOS', () => {
    const fence = buildFence('/Users/ann/shop', [], NEEDS.grok, [], env, READ_ONLY, mac())
    const wrapped = insideFence(fence, '/bin/echo', ['hi'], 'darwin')
    expect(wrapped.file).toBe('/usr/bin/sandbox-exec')
    expect(wrapped.args.slice(-2)).toEqual(['/bin/echo', 'hi'])
  })
})
