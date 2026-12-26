import { useEffect, useRef, useState } from 'react'
import type { AgentCatalog, Session, SessionSnapshot } from '@shared/api'

/**
 * What the CLI of each agent offers, asked again after each turn that ends:
 * a turn uses some of the plan.
 */
export function useCatalogs(
  first: Record<string, AgentCatalog>,
  session: Session,
  snapshot: SessionSnapshot
): Record<string, AgentCatalog> {
  const [catalogs, setCatalogs] = useState(first)
  // The turns each CLI has ended, as "claude:2 agy:0": it changes when one more ends.
  const all = [...session.agents, ...(session.secretary === undefined ? [] : [session.secretary])]
  const ended = [...new Set(all.map((agent) => agent.brand))]
    .map((brand) => {
      const turns = all
        .filter((agent) => agent.brand === brand)
        .flatMap((agent) => snapshot.agents[agent.name]?.activity ?? [])
        .filter((entry) => entry.kind === 'turn_end').length
      return `${brand}:${turns}`
    })
    .join(' ')
  /**
   * What `ended` was when the CLIs were last asked. A CLI the form did not
   * read, as when a kept session opens again, is asked at once.
   */
  const asked = useRef(
    ended
      .split(' ')
      .map((pair) => (pair.split(':')[0] in first ? pair : `${pair.split(':')[0]}:unread`))
      .join(' ')
  )
  useEffect(() => {
    const before = new Map(
      asked.current.split(' ').map((pair) => pair.split(':') as [string, string])
    )
    asked.current = ended
    for (const [brand, turns] of ended.split(' ').map((pair) => pair.split(':'))) {
      if (before.get(brand) === turns) continue
      window.api
        .readCatalog(brand)
        .then((catalog) => setCatalogs((now) => ({ ...now, [brand]: catalog })))
        // The plan limits are an extra: without new ones the old ones stay.
        .catch(() => undefined)
    }
  }, [ended])
  return catalogs
}
