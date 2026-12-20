import { describe, expect, it } from 'vitest'
import { buildFence, insideFence, NEEDS, sandboxTool, type Machine } from './machine'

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
    real: (path) => links[path] ?? path,
    isFolder: (path) => (folders.includes(path) ? true : path.endsWith('.env') ? false : undefined),
    read: (file) => files[file]
  }
}

const env = {
  PATH: '/opt/homebrew/bin:/Users/ann/.local/bin:/Users/ann/go/bin:/usr/bin',
  SSH_AUTH_SOCK: '/private/tmp/com.apple.launchd.x/Listeners'
}

describe('the fence of an agent on this machine', () => {
  it('opens what Claude Code needs, and its program where it really is', () => {
    const fence = buildFence(
      '/Users/ann/shop',
      [],
      NEEDS.claude,
      ['/Users/ann/.local/bin/claude'],
      env,
      mac()
    )
    expect(fence.project).toBe('/Users/ann/shop')
    expect(fence.roots).toEqual(['/Users', '/Volumes'])
    expect(fence.keychain).toBe(true)
    expect(fence.open).toEqual([
      { path: '/Users/ann/.claude', write: true },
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
      { path: '/private/tmp/com.apple.launchd.x/Listeners', dir: false }
    ])
  })

  it('keeps the keychain closed to a CLI that keeps its login in a file', () => {
    const codex = buildFence('/Users/ann/shop', [], NEEDS.codex, [], env, mac())
    expect(codex.keychain).toBe(false)
    expect(codex.open.map((one) => one.path)).not.toContain('/Users/ann/Library/Keychains')
    // Unless its settings say so.
    const keyring = mac({
      '/Users/ann/.codex/config.toml': 'cli_auth_credentials_store = "keyring"\n'
    })
    expect(buildFence('/Users/ann/shop', [], NEEDS.codex, [], env, keyring).keychain).toBe(true)
    expect(buildFence('/Users/ann/shop', [], NEEDS.grok, [], env, mac()).keychain).toBe(false)
    expect(buildFence('/Users/ann/shop', [], NEEDS.agy, [], env, mac()).keychain).toBe(true)
  })

  it('opens the folder a CLI was moved to', () => {
    const moved = buildFence(
      '/Users/ann/shop',
      [],
      NEEDS.codex,
      [],
      { ...env, CODEX_HOME: '/Users/ann/work/codex' },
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
    const grok = buildFence('/home/ann/shop', [], NEEDS.grok, [], linuxEnv, linux)
    expect(grok.roots).toContain('/home')
    expect(grok.sockets).toEqual([{ path: '/run/user/1000', dir: true }])
    const agy = buildFence('/home/ann/shop', [], NEEDS.agy, [], linuxEnv, linux)
    expect(agy.sockets).toEqual([])
    // Claude Code keeps its login in its own folder on Linux.
    expect(buildFence('/home/ann/shop', [], NEEDS.claude, [], linuxEnv, linux).keychain).toBe(false)
  })

  it('starts the program as it is where the system has no sandbox', () => {
    expect(sandboxTool('win32')).toBeUndefined()
    const fence = buildFence('/Users/ann/shop', [], NEEDS.grok, [], env, mac())
    expect(insideFence(fence, 'grok', ['agent'], 'win32')).toEqual({
      file: 'grok',
      args: ['agent']
    })
    expect(insideFence(undefined, 'grok', ['agent'])).toEqual({ file: 'grok', args: ['agent'] })
  })

  it.runIf(process.platform === 'darwin')('starts the program in sandbox-exec on macOS', () => {
    const fence = buildFence('/Users/ann/shop', [], NEEDS.grok, [], env, mac())
    const wrapped = insideFence(fence, '/bin/echo', ['hi'], 'darwin')
    expect(wrapped.file).toBe('/usr/bin/sandbox-exec')
    expect(wrapped.args.slice(-2)).toEqual(['/bin/echo', 'hi'])
  })
})
