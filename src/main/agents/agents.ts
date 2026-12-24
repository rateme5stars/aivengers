import { homedir } from 'os'
import type { AgentRef } from '../../shared/api'
import { findCommand, searchFolders, type Place } from './find'
import { readRegistryPath } from './registry-path'
import { readShellPath } from './shell-path'

// The agent CLIs the app knows. To support another one, add it here.
export const AGENTS: Omit<AgentRef, 'available'>[] = [
  { name: 'claude', title: 'Claude Code', binary: 'claude' },
  { name: 'agy', title: 'Antigravity', binary: 'agy' },
  { name: 'codex', title: 'Codex', binary: 'codex' },
  { name: 'grok', title: 'Grok', binary: 'grok' }
]

/** How the app learns the PATH a new terminal of the user gets. */
export type ReadPath = (place: Place) => Promise<string | undefined>

const readUserPath: ReadPath = (place) =>
  place.platform === 'win32' ? readRegistryPath(place.env) : readShellPath()

const thisComputer = (): Place => ({
  platform: process.platform,
  home: homedir(),
  env: process.env
})

/** An installed CLI: its file, and the environment to run it in. */
export interface Located {
  file: string
  /** The app's environment, with every folder it looked in as PATH: what the CLI starts, it finds too. */
  env: NodeJS.ProcessEnv
}

/** Each agent with its CLI, or undefined where it is not installed. Asked anew each time. */
export async function locateAgents(
  place: Place = thisComputer(),
  readPath: ReadPath = readUserPath
): Promise<Map<string, Located | undefined>> {
  const separator = place.platform === 'win32' ? ';' : ':'
  // The terminal's PATH, then the app's own: the app may have been started from a terminal.
  const path = [await readPath(place), place.env.PATH].filter(Boolean).join(separator)
  const folders = await searchFolders(path, place)
  const env = { ...place.env, PATH: folders.join(separator) }
  const found = await Promise.all(
    AGENTS.map(async ({ name, binary }) => {
      const file = await findCommand(binary, folders, place)
      return [name, file === undefined ? undefined : { file, env }] as const
    })
  )
  return new Map(found)
}

/** The agents, and whether the CLI of each one is installed. */
export async function listAgents(
  place: Place = thisComputer(),
  readPath: ReadPath = readUserPath
): Promise<AgentRef[]> {
  const located = await locateAgents(place, readPath)
  return AGENTS.map((agent) => ({ ...agent, available: located.get(agent.name) !== undefined }))
}
