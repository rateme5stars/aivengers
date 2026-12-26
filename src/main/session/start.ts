import { randomUUID } from 'crypto'
import { stat } from 'fs/promises'
import { folderContents } from '../folders'
import {
  MIN_AGENTS,
  MIN_AGENTS_FREE,
  SECRETARY_NAME,
  type QuestionLimits,
  type Session,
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
  /** What a folder holds, by name. */
  contents?: (path: string) => Promise<string[]>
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
    contents = folderContents,
    now = () => new Date(),
    newId = randomUUID
  }: StartPlace
): Promise<StartResult> {
  const problems: string[] = []
  const goal = request.goal.trim()
  // A free session has no workflow: no goal to start from, no secretary, no rounds of questions.
  const free = request.mode === 'free'
  if (!free && goal === '') problems.push('Write what you want before you start.')
  if (free && request.agents.length < MIN_AGENTS_FREE) problems.push('Add an agent or more.')
  if (!free && request.agents.length < MIN_AGENTS) {
    problems.push(`Add ${MIN_AGENTS} agents or more.`)
  }

  const { path } = request.project
  if (!(await isOpened(path))) problems.push(`The project is not in the list of the app: ${path}`)
  else if (!(await isFolder(path))) problems.push(`The folder of the project is not there: ${path}`)
  // A greenfield session starts from an empty folder: the form asked, and the folder may have changed since.
  else if (request.mode === 'greenfield' && (await contents(path)).length > 0) {
    problems.push(`The folder of the project is not empty: ${path}`)
  }

  // The names tell the agents apart in the discussion.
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

  // What comes over from the window is checked as it is, whatever its type says.
  const secretary = free ? undefined : request.secretary
  if (!free && secretary === undefined) problems.push('Choose the CLI of the secretary.')
  if (!free && seen.has(SECRETARY_NAME.toLowerCase())) {
    problems.push(`No agent can be called “${SECRETARY_NAME}”: it is the name of the secretary.`)
  }

  const limits: QuestionLimits = {}
  for (const [key, what] of [
    ['maxQuestions', 'The most questions of an agent in a round'],
    ['maxRounds', 'The number of rounds of questions']
  ] as const) {
    const value = free ? undefined : request.limits?.[key]
    if (value === undefined) continue
    if (!Number.isInteger(value) || value < 1) problems.push(`${what} is a whole number from 1.`)
    else limits[key] = value
  }

  // The files are copied when it starts: each must still be there.
  problems.push(...(await uploadProblems(request.files ?? [])))
  for (const [index, setting] of request.agents.entries()) {
    const said = await uploadProblems(setting.files ?? [])
    problems.push(...said.map((problem) => `${names[index] || 'An agent'}: ${problem}`))
  }

  // Each CLI once, however many agents run on it.
  const located = await locate()
  const brands = [
    ...new Set([
      ...request.agents.map((setting) => setting.brand),
      ...(secretary === undefined ? [] : [secretary.brand])
    ])
  ]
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
      mode: request.mode,
      goal,
      agents,
      ...(secretary === undefined
        ? {}
        : {
            secretary: {
              brand: secretary.brand,
              name: SECRETARY_NAME,
              model: secretary.model,
              effort: secretary.effort,
              mode: secretary.mode,
              title: AGENTS.find((one) => one.name === secretary.brand)!.title
            }
          }),
      ...(Object.keys(limits).length === 0 ? {} : { limits }),
      startedAt: now().toISOString()
    }
  }
}
