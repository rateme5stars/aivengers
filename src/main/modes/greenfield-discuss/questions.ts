/** One question an agent asked the user, as it handed it in. */
export interface AskedQuestion {
  /** Names it among all the questions of the round: the agent, then its number, "Planner#2". */
  id: string
  /** The name of the agent that asked. */
  agent: string
  text: string
}

/** The questions an agent handed in, each with its id, in its order. */
export function numberQuestions(agent: string, questions: string[]): AskedQuestion[] {
  return questions.map((text, index) => ({ id: `${agent}#${index + 1}`, agent, text }))
}

/** One question for the user, after the questions that ask the same were merged. */
export interface MergedQuestion {
  text: string
  /** The answers the secretary suggests, for the user to pick one with a click; none when absent. */
  suggestedAnswers?: string[]
  /** The ids of the questions it stands for. */
  sources: string[]
  /** The agents that asked it, in the order of the session; the app works it out from `sources`. */
  askedBy: string[]
}

/** What the secretary hands in: each merged question with the ids it stands for. */
export interface MergedDraft {
  text: string
  sources: string[]
  suggestedAnswers?: string[]
}

/**
 * Checks what the secretary handed in against the questions the agents asked:
 * every question must be in exactly one item, and no item may be empty,
 * name a question nobody asked, or suggest more than `maxSuggested` answers. Gives the merged questions, or what is wrong,
 * in words the secretary can act on.
 */
export function checkMergedQuestions(
  asked: AskedQuestion[],
  drafts: MergedDraft[],
  maxSuggested = 3
): { merged: MergedQuestion[] } | { problems: string[] } {
  const known = new Map(asked.map((question) => [question.id, question]))
  const problems: string[] = []
  const uses = new Map<string, number>()
  drafts.forEach((draft, index) => {
    const item = `Item ${index + 1}`
    if (draft.text.trim() === '') problems.push(`${item} has no text.`)
    if (draft.sources.length === 0) problems.push(`${item} names no source id.`)
    const suggested = draft.suggestedAnswers ?? []
    if (suggested.length > maxSuggested) {
      problems.push(
        `${item} has ${suggested.length} suggested answers: give ${maxSuggested} at most.`
      )
    }
    if (suggested.some((answer) => answer.trim() === '')) {
      problems.push(`${item} has an empty suggested answer.`)
    }
    for (const id of draft.sources) {
      if (!known.has(id)) problems.push(`${item} names "${id}", which is not an id of the list.`)
      else uses.set(id, (uses.get(id) ?? 0) + 1)
    }
  })
  const missing = asked.filter((question) => !uses.has(question.id)).map((question) => question.id)
  if (missing.length > 0) problems.push(`These ids are in no item: ${missing.join(', ')}.`)
  const repeated = [...uses].filter(([, count]) => count > 1).map(([id]) => id)
  if (repeated.length > 0) {
    problems.push(`These ids are in more than one place: ${repeated.join(', ')}.`)
  }
  if (problems.length > 0) return { problems }

  const order = [...new Set(asked.map((question) => question.agent))]
  return {
    merged: drafts.map((draft) => {
      const agents = new Set(draft.sources.map((id) => known.get(id)!.agent))
      // The same suggestion twice is shown once.
      const suggested = [...new Set((draft.suggestedAnswers ?? []).map((answer) => answer.trim()))]
      return {
        text: draft.text.trim(),
        ...(suggested.length > 0 ? { suggestedAnswers: suggested } : {}),
        sources: [...draft.sources],
        askedBy: order.filter((agent) => agents.has(agent))
      }
    })
  }
}

/**
 * The questions in the order the user reads them: the one most agents asked
 * first. Those asked by as many agents keep the order they came in.
 */
export function sortByAgentCount(questions: MergedQuestion[]): MergedQuestion[] {
  // A sort keeps the order of what compares equal.
  return [...questions].sort((one, other) => other.askedBy.length - one.askedBy.length)
}

/** The questions as they are when nobody merged them: each alone, asked by its agent. */
export function unmergedQuestions(asked: AskedQuestion[]): MergedQuestion[] {
  return asked.map((question) => ({
    text: question.text,
    sources: [question.id],
    askedBy: [question.agent]
  }))
}
