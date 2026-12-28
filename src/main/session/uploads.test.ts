import { mkdir, mkdtemp, readdir, readFile, rm, stat, truncate, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  agentFolders,
  copyUploads,
  firstMessage,
  MAX_UPLOAD_BYTES,
  MAX_UPLOADS,
  safeName,
  uploadProblems
} from './uploads'

let folder: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'aivengers-uploads-'))
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

/** A file in the test's folder, with what it holds. */
async function file(path: string, text = 'x'): Promise<string> {
  const whole = join(folder, path)
  await mkdir(join(whole, '..'), { recursive: true })
  await writeFile(whole, text)
  return whole
}

describe('uploadProblems', () => {
  it('takes files that are there', async () => {
    expect(await uploadProblems([await file('a.png'), await file('spec.pdf')])).toEqual([])
  })

  it('says of each file why it cannot be given', async () => {
    const big = await file('big.zip')
    // A file with a hole in it: as large as that, without the disk it would take.
    await truncate(big, MAX_UPLOAD_BYTES + 1)
    await mkdir(join(folder, 'designs'))

    expect(await uploadProblems([join(folder, 'gone.md'), join(folder, 'designs'), big])).toEqual([
      `“gone.md” is not there any more: ${join(folder, 'gone.md')}`,
      '“designs” is a folder: attach files, not folders.',
      '“big.zip” is larger than 50 MB.'
    ])
  })

  it('takes so many files at most', async () => {
    const one = await file('a.txt')
    expect(await uploadProblems(Array<string>(MAX_UPLOADS + 1).fill(one))).toEqual([
      `Attach ${MAX_UPLOADS} files at most.`
    ])
  })
})

describe('safeName', () => {
  it('keeps letters of any language, digits, dots, dashes and underscores', () => {
    expect(safeName('/Users/ann/Bản vẽ (1).png')).toBe('Bản-vẽ-1-.png')
    expect(safeName('/x/report_v2.final.pdf')).toBe('report_v2.final.pdf')
  })

  it('never makes a hidden file or an empty name', () => {
    expect(safeName('/x/.env')).toBe('env')
    expect(safeName('/x/...')).toBe('file')
  })
})

describe('copyUploads', () => {
  it('copies each file, and gives a number to a name that is taken in any case', async () => {
    const paths = [
      await file('one/mockup.png', 'first'),
      await file('two/mockup.png', 'second'),
      await file('three/Mockup.png', 'third')
    ]
    const target = join(folder, 'session', 'uploads', 'shared')

    expect(await copyUploads(paths, target)).toEqual(['mockup.png', 'mockup-2.png', 'Mockup-3.png'])
    expect((await readdir(target)).sort()).toEqual(['Mockup-3.png', 'mockup-2.png', 'mockup.png'])
    expect(await readFile(join(target, 'mockup-2.png'), 'utf8')).toBe('second')
  })

  it('makes folders only the user can open', async () => {
    const target = join(folder, 'session', 'uploads', 'shared')
    await copyUploads([await file('a.txt')], target)

    for (const one of [join(folder, 'session'), join(folder, 'session', 'uploads'), target]) {
      expect((await stat(one)).mode & 0o777).toBe(0o700)
    }
  })
})

describe('agentFolders', () => {
  it('names the folder of each agent as it can type it, each name once', () => {
    expect(agentFolders(['Claude Code 1', 'Trợ lý Đức', 'claude code 1', 'Shared', '+++'])).toEqual(
      // "shared" is the folder of the files of every agent: no agent takes it.
      ['claude-code-1', 'tro-ly-duc', 'claude-code-1-2', 'shared-2', 'agent']
    )
  })
})

describe('firstMessage', () => {
  it('is the brief alone when the agent was given nothing more', () => {
    expect(firstMessage('You are Critic.', {})).toBe('You are Critic.')
    expect(firstMessage('You are Critic.', { context: '  ', own: [] })).toBe('You are Critic.')
  })

  it('gives the brief, then what is only for this agent', () => {
    expect(
      firstMessage('You are Critic.', {
        context: '  Look at the prices first.  ',
        own: ['/d/uploads/critic/costs.xlsx']
      })
    ).toBe(`You are Critic.

Only for you; the other agents do not see this:
Look at the prices first.

Files only you were given:
- /d/uploads/critic/costs.xlsx`)
  })

  it('gives what is for every agent before what is only for this one', () => {
    expect(
      firstMessage('You are Critic.', {
        sharedContext: '  We sell tea.  ',
        shared: ['/d/uploads/shared/mockup.png'],
        context: 'Look at the prices first.'
      })
    ).toBe(`You are Critic.

From the user, for every agent of the session:
We sell tea.

Files the user gave every agent. Read them with your own tools; they may be pictures or documents:
- /d/uploads/shared/mockup.png

Only for you; the other agents do not see this:
Look at the prices first.`)
  })
})
