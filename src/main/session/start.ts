import { randomUUID } from 'crypto'
import { stat } from 'fs/promises'
import {
  MIN_AGENTS,
  type AgentSetting,
  type Session,
  type SessionAgent,
  type StartRequest,
  type StartResult
} from '../../shared/api'
import { AGENTS, locateAgents, type Located } from '../agents/agents'
import { uploadProblems } from './uploads'

/** What a start needs from the computer; the tests give their own. */
export interface StartPlace {
  /** Whether the project is one the user opened in the app. */
  isOpened: (path: string) => Promise<boolean>
  /** Where the CLI of each brand is now. */
  locate?: () => Promise<Map<string, Located | undefined>>
  /** Whether a folder is there. */
  isFolder?: (path: string) => Promise<boolean>
  now?: () => Date
  /** A new id for the session. */
  newId?: () => string
}

const folderThere = (path: string): Promise<boolean> =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false
  )

/**
 * Checks an agent the user adds to a session that runs, as a start checks
 * each of its agents: `taken` are the names used in the session, which no
 * agent can have again. Gives the agent as the session lists it, or every
 * reason it cannot come.
 */
export async function checkNewAgent(
  setting: AgentSetting,
  taken: string[],
  locate: () => Promise<Map<string, Located | undefined>> = () => locateAgents()
): Promise<{ agent: SessionAgent } | { problems: string[] }> {
  const problems: string[] = []
  const name = setting.name.trim()
  if (name === '') problems.push('The agent has no name.')
  else if (taken.some((one) => one.trim().toLowerCase() === name.toLowerCase())) {
    problems.push(`The name “${name}” was used in this session: give the agent another.`)
  }
  problems.push(...(await uploadProblems(setting.files ?? [])))
  const cli = AGENTS.find((one) => one.name === setting.brand)
  if (cli === undefined) problems.push(`The app does not know the CLI "${setting.brand}".`)
  else if ((await locate()).get(setting.brand) === undefined) {
    problems.push(`${cli.title}: the “${cli.binary}” command is not installed.`)
  }
  if (problems.length > 0 || cli === undefined) return { problems }
  const { context, files, ...rest } = setting
  return {
    agent: {
      ...rest,
      name,
      ...(context?.trim() ? { context: context.trim() } : {}),
      ...(files?.length ? { files } : {}),
      title: cli.title
    }
  }
}

/**
 * Starts a session: checks again what the form saw, since the computer may
 * have changed while the user typed. Every reason it cannot start is given,
 * not only the first.
 */
export async function startSession(
  request: StartRequest,
  {
    isOpened,
    locate = () => locateAgents(),
    isFolder = folderThere,
    now = () => new Date(),
    newId = randomUUID
  }: StartPlace
): Promise<StartResult> {
  const problems: string[] = []
  if (request.agents.length < MIN_AGENTS) problems.push('Add an agent or more.')

  const { path } = request.project
  if (!(await isOpened(path))) problems.push(`The project is not in the list of the app: ${path}`)
  else if (!(await isFolder(path))) problems.push(`The folder of the project is not there: ${path}`)

  // The names tell the agents apart in the room.
  const names = request.agents.map((setting) => setting.name.trim())
  if (names.includes('')) problems.push('An agent has no name.')
  const seen = new Set<string>()
  const reported = new Set<string>()
  for (const name of names.filter((one) => one !== '')) {
    const key = name.toLowerCase()
    if (seen.has(key) && !reported.has(key)) {
      problems.push(`More than one agent has the name “${name}”.`)
      reported.add(key)
    }
    seen.add(key)
  }

  // The files are copied when it starts: each must still be there.
  for (const [index, setting] of request.agents.entries()) {
    const said = await uploadProblems(setting.files ?? [])
    problems.push(...said.map((problem) => `${names[index] || 'An agent'}: ${problem}`))
  }

  problems.push(...(await uploadProblems(request.files ?? [])))

  // Each CLI once, however many agents run on it.
  const located = await locate()
  const brands = [...new Set(request.agents.map((setting) => setting.brand))]
  for (const brand of brands) {
    const cli = AGENTS.find((one) => one.name === brand)
    if (cli === undefined) problems.push(`The app does not know the CLI "${brand}".`)
    else if (located.get(brand) === undefined) {
      problems.push(`${cli.title}: the “${cli.binary}” command is not installed.`)
    }
  }

  if (problems.length > 0) return { problems }
  const agents: Session['agents'] = request.agents.map(({ context, files, ...setting }, index) => ({
    ...setting,
    name: names[index],
    // What only it is told and given, when there is something.
    ...(context?.trim() ? { context: context.trim() } : {}),
    ...(files?.length ? { files } : {}),
    title: AGENTS.find((one) => one.name === setting.brand)!.title
  }))
  return {
    session: {
      id: newId(),
      project: request.project,
      mode: 'free',
      agents,
      ...(request.unfenced === true ? { unfenced: true as const } : {}),
      // What every agent is told and given, when there is something.
      ...(request.context?.trim() ? { context: request.context.trim() } : {}),
      ...(request.files?.length ? { files: request.files } : {}),
      startedAt: now().toISOString()
    }
  }
}
