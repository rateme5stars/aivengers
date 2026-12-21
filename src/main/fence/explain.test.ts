import { describe, expect, it } from 'vitest'
import { fenceNote, fenceRules, pathRule, pathRuleText } from './explain'
import type { Fence } from './rules'

const fence: Fence = {
  project: '/Users/ann/shop',
  readonly: true,
  closed: [
    { path: '/Users/ann/shop/keys', dir: true },
    { path: '/Users/ann/shop/notes.txt', dir: false },
    { path: '/Users/ann/shop/config/.env.local', dir: false }
  ],
  open: [
    { path: '/Users/ann/.grok', write: true },
    { path: '/Users/ann/.grok/bin', write: false },
    { path: '/Users/ann/.claude.json', write: true, prefix: true },
    { path: '/Users/ann/go/bin', write: false }
  ],
  roots: ['/Users', '/Volumes'],
  temp: ['/private/tmp'],
  sockets: [],
  keychain: false
}

describe('the fence, in words for the agent', () => {
  it('says what the agent can do with a path, as the sandbox decides it', () => {
    const rule = (path: string, platform: NodeJS.Platform = 'darwin'): string => {
      const { read, write } = pathRule(fence, path, platform)
      return write ? 'write' : read ? 'read' : 'closed'
    }
    expect(rule('src/app.ts')).toBe('read')
    expect(rule('/Users/ann/shop/src/app.ts')).toBe('read')
    expect(rule('keys/k.pem')).toBe('closed')
    expect(rule('notes.txt')).toBe('closed')
    expect(rule('config/.env.local')).toBe('closed')
    expect(rule('.env.example')).toBe('read')
    // On macOS a secret is closed by its name, the day it is made too; on Linux only when found.
    expect(rule('later/server.key')).toBe('closed')
    expect(rule('later/server.key', 'linux')).toBe('read')
    expect(rule('/Users/ann/.grok/sessions/1.json')).toBe('write')
    expect(rule('/Users/ann/.grok/bin/grok')).toBe('read')
    expect(rule('/Users/ann/.claude.json.tmp')).toBe('write')
    expect(rule('/Users/ann/go/bin/tool')).toBe('read')
    expect(rule('/private/tmp/x')).toBe('write')
    expect(rule('/Users/ann/Documents/cv.pdf')).toBe('closed')
    expect(rule('/opt/homebrew/bin/node')).toBe('read')
    expect(rule('/dev/null')).toBe('write')
    expect(pathRule({ ...fence, readonly: false }, 'src/app.ts').write).toBe(true)
  })

  it('says why, for one path', () => {
    expect(pathRuleText(fence, 'config/.env.local', 'darwin')).toBe(
      '/Users/ann/shop/config/.env.local: you can neither read nor write it. Closed: it holds secrets by its name.'
    )
    expect(pathRuleText(fence, 'keys/k.pem', 'darwin')).toContain('Closed: the user closed it.')
    expect(pathRuleText(fence, 'src/app.ts', 'darwin')).toBe(
      '/Users/ann/shop/src/app.ts: you can read, not write it. In the project, which is read-only for now: the app writes the plan.'
    )
  })

  it('gives the rules, with the paths the user closed and not the secrets found', () => {
    const rules = fenceRules(fence)
    expect(rules).toContain('The project, /Users/ann/shop: you can read it')
    expect(rules).toContain('nothing in it can be made or changed for now')
    expect(rules).toContain('The user closed these paths: keys/, notes.txt.')
    expect(rules).not.toContain('config/.env.local')
    expect(fenceRules({ ...fence, closed: [] })).not.toContain('The user closed')
    expect(fenceRules({ ...fence, readonly: false })).toContain('you can read and change it')
    expect(rules).not.toContain('The files the user gave you')
  })

  it('names where the files the user gave the agent are', () => {
    const given = { path: '/Users/ann/.aivengers/p/s/uploads/shared', write: false, given: true }
    expect(fenceRules({ ...fence, open: [...fence.open, given] })).toContain(
      '- The files the user gave you, in /Users/ann/.aivengers/p/s/uploads/shared: you can read them, not change them.'
    )
  })

  it('names the tool in the note of the first message', () => {
    expect(fenceNote(fence)).toContain('The tool "rules" of the server "aivengers"')
    expect(fenceNote(fence)).toContain('The project is read-only for now')
    expect(fenceNote({ ...fence, readonly: false })).not.toContain('read-only')
  })
})
