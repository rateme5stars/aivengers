import { describe, expect, it } from 'vitest'
import { expandVars, parseRegPath } from './registry-path'

describe('parseRegPath', () => {
  it('reads a Path that names variables', () => {
    const output = [
      '',
      'HKEY_CURRENT_USER\\Environment',
      '    Path    REG_EXPAND_SZ    %USERPROFILE%\\.local\\bin;C:\\Tools',
      ''
    ].join('\r\n')

    expect(parseRegPath(output)).toBe('%USERPROFILE%\\.local\\bin;C:\\Tools')
  })

  it('reads a plain Path', () => {
    expect(parseRegPath('\r\n    Path    REG_SZ    C:\\Windows\r\n')).toBe('C:\\Windows')
  })

  it('finds nothing in an empty Path or without one', () => {
    expect(parseRegPath('    Path    REG_SZ    \r\n')).toBeUndefined()
    expect(parseRegPath('ERROR: The system was unable to find the value.')).toBeUndefined()
  })
})

describe('expandVars', () => {
  it('puts in the values of variables, whatever their case', () => {
    const env = { USERPROFILE: 'C:\\Users\\a', LocalAppData: 'C:\\Users\\a\\AppData\\Local' }

    expect(expandVars('%UserProfile%\\.local\\bin;%LOCALAPPDATA%\\agy\\bin', env)).toBe(
      'C:\\Users\\a\\.local\\bin;C:\\Users\\a\\AppData\\Local\\agy\\bin'
    )
  })

  it('leaves a variable it does not know as it is', () => {
    expect(expandVars('%NOPE%\\bin', {})).toBe('%NOPE%\\bin')
  })
})
