import { describe, expect, it } from 'vitest'
import { flagValues } from './help-values'

describe('flagValues', () => {
  it('reads the choices Claude Code lists, over several lines', () => {
    const help = [
      '  --model <model>                       Model for the current session.',
      '  --permission-mode <mode>              Permission mode to use for the session',
      '                                        (choices: "acceptEdits", "auto",',
      '                                        "bypassPermissions", "manual",',
      '                                        "dontAsk", "plan")',
      '  --plugin-dir <path>                   Load plugins from a directory'
    ].join('\n')

    expect(flagValues(help, '--permission-mode')).toEqual([
      'acceptEdits',
      'auto',
      'bypassPermissions',
      'manual',
      'dontAsk',
      'plan'
    ])
  })

  it('reads the possible values a Rust CLI lists', () => {
    const help = [
      '      --permission-mode <MODE>',
      '          Permission mode [possible values: default, acceptEdits, auto, plan]',
      '      --prompt-file <PATH>',
      '          Single-turn prompt from a file'
    ].join('\n')

    expect(flagValues(help, '--permission-mode')).toEqual([
      'default',
      'acceptEdits',
      'auto',
      'plan'
    ])
  })

  it('reads a list of values, one a line, as the long help of a Rust CLI writes them', () => {
    const help = [
      '  -a, --ask-for-approval <APPROVAL_POLICY>',
      '          Configure when the model requires human approval',
      '',
      '          Possible values:',
      '          - on-request: The model decides when to ask the user for approval',
      '          - never:      Never ask for user approval',
      '',
      '      --search',
      '          Enable live web search'
    ].join('\n')

    expect(flagValues(help, '--ask-for-approval')).toEqual(['on-request', 'never'])
  })

  it('reads the values in brackets at the end of the text, and tells --mode from --model', () => {
    const help = [
      'Usage of agy:',
      '  --mode                          Set the agent execution mode for this session (accept-edits, auto, plan)',
      '  --model                         Model for the current CLI session',
      '  --effort                        Reasoning effort (none|low|medium|high)',
      '  --print-timeout                 Optional time limit (default 0s)'
    ].join('\n')

    expect(flagValues(help, '--mode')).toEqual(['accept-edits', 'auto', 'plan'])
    expect(flagValues(help, '--model')).toEqual([])
    expect(flagValues(help, '--effort')).toEqual(['none', 'low', 'medium', 'high'])
    expect(flagValues(help, '--print-timeout')).toEqual([])
  })

  it('gives nothing for a flag the help does not have', () => {
    expect(flagValues('  --model <model>   Model (a, b)', '--permission-mode')).toEqual([])
  })
})
