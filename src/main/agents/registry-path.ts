import { execFile } from 'child_process'
import { join } from 'path'

// On Windows an app gets its PATH from Explorer, as it was when Explorer
// started: a folder an installer added since then may be missing. The
// registry holds the PATH every new terminal gets: the machine's part, then
// the user's, where the installers of the agent CLIs add their folders.

const KEYS = [
  'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
  'HKCU\\Environment'
]

/** Takes the value of Path out of what `reg query` printed. */
export function parseRegPath(output: string): string | undefined {
  const found = /^\s+Path\s+REG_(?:EXPAND_)?SZ[ \t]*(.*)$/im.exec(output)
  const value = found?.[1].trim()
  return value === undefined || value === '' ? undefined : value
}

/** Puts in the values of the variables a Path names, such as %USERPROFILE%. */
export function expandVars(value: string, env: NodeJS.ProcessEnv): string {
  return value.replace(/%([^%]+)%/g, (whole, name: string) => {
    // The names of variables on Windows do not tell upper case from lower.
    const key = Object.keys(env).find((one) => one.toLowerCase() === name.toLowerCase())
    return key !== undefined && env[key] !== undefined ? env[key] : whole
  })
}

function queryRegistry(reg: string, key: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(reg, ['query', key, '/v', 'Path'], { timeout: 5_000 }, (error, stdout) =>
      resolve(error ? undefined : parseRegPath(stdout))
    )
  })
}

/** The PATH of a new terminal, or undefined when the registry cannot be read. */
export async function readRegistryPath(
  env: NodeJS.ProcessEnv = process.env
): Promise<string | undefined> {
  const reg = join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe')
  const parts = await Promise.all(KEYS.map((key) => queryRegistry(reg, key)))
  const found = parts.filter((part): part is string => part !== undefined)
  return found.length === 0 ? undefined : expandVars(found.join(';'), env)
}
