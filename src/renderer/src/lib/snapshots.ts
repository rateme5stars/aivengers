import type { Session, SessionSnapshot } from '@shared/api'

/** Before the first news of the main process: every agent waits, with what was chosen for it. */
export function initialSnapshot(session: Session): SessionSnapshot {
  return {
    session: session.id,
    version: 0,
    agents: Object.fromEntries(
      session.agents.map(({ name, model, effort, mode }) => [
        name,
        { status: 'waiting', activity: [], setting: { model, effort, mode } }
      ])
    )
  }
}

/**
 * Of two snapshots, the newer: they may come out of order. A snapshot of
 * another session that runs at the same time is not this one's.
 */
export const newerSnapshot = (
  now: SessionSnapshot,
  next: SessionSnapshot | null
): SessionSnapshot =>
  next !== null && next.session === now.session && next.version >= now.version ? next : now
