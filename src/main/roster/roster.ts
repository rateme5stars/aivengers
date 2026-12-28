import type { Presence } from '../../shared/api'

/** The most lines kept for an agent that is not there: the oldest go first. */
export const MAX_MISSED_LINES = 200

/** What the roster keeps of one agent. */
export interface Member {
  presence: Presence
  /** Since when it is on a break or away, as an ISO time. */
  since?: string
  /** Why its last turn failed, while it is away. */
  error?: string
  /** What it missed while it was not there, a line for each thing, the oldest first. */
  missed?: string[]
  /** Lines were left out of `missed`: there were too many. */
  missedCut?: boolean
  /** It came after the start and no turn told it of the session yet. */
  owesIntro?: boolean
  /** The agent its work was handed over to, while it is away. */
  handedTo?: string
}

/** The work of one agent, given to another to go on with. */
export interface Handover {
  id: number
  from: string
  to: string
  /** Why `from` cannot go on: it left for good, or it is away after a turn that failed. */
  reason: 'left' | 'away'
  /** What `to` is given: what `from` wrote for it, or what the app kept of its work. */
  body: string
  /** A turn of `to` that carried it has ended without failing. */
  received: boolean
}

/** An agent on its way out: the user took it out, and something still has to happen first. */
export interface Leave {
  agent: string
  /** The agent that goes on with its work, when one does. */
  to?: string
  /** The agent that takes its place, when it is swapped: it is `joining` meanwhile. */
  swap?: string
  /** The agent was asked to write the handover, and its turn has not ended. */
  asked: boolean
  /** What the new agent is given, once the old one wrote it or the app put it together. */
  body?: string
  /** The agent was told it leaves: when it stays after all, it is told that too. */
  told?: boolean
}

/** The roster as it is kept with the session. */
export interface KeptRoster {
  members: Record<string, Member>
  handovers: Handover[]
  leaves: Leave[]
}

/**
 * The roster of a session: who is in it and where each stands. It holds what
 * an agent that is not there missed, the work handed from one agent to
 * another, and the agents on their way out. It says nothing to any agent and
 * touches no CLI: the mode reads it and writes it. It keeps nothing on disk
 * itself: it says when it changed, and the app keeps it with the session.
 */
export class Roster {
  private readonly members = new Map<string, Member>()
  private handovers: Handover[]
  private leaves: Leave[]

  /**
   * @param names Every agent that is or was in the session, in the order they came.
   * @param onChange Called after each change.
   * @param kept The roster as it was when a kept session was closed.
   */
  constructor(
    names: string[],
    private readonly onChange: () => void = () => {},
    kept?: KeptRoster
  ) {
    for (const name of names) {
      const member = kept?.members[name]
      this.members.set(
        name,
        member === undefined ? { presence: 'present' } : structuredClone(member)
      )
    }
    this.handovers = structuredClone(kept?.handovers ?? [])
    this.leaves = structuredClone(kept?.leaves ?? [])
  }

  /** The roster, for the app to keep. */
  keepRoster(): KeptRoster {
    return structuredClone({
      members: Object.fromEntries(this.members),
      handovers: this.handovers,
      leaves: this.leaves
    })
  }

  /** Every agent that is or was in the session, in the order they came. */
  listNames(): string[] {
    return [...this.members.keys()]
  }

  /** The agents in the session now: there, on a break or away. Not one that left, nor one still joining. */
  listInSession(): string[] {
    return this.listNames().filter((name) =>
      ['present', 'break', 'away'].includes(this.members.get(name)!.presence)
    )
  }

  /** The agents that take messages now. */
  listPresent(): string[] {
    return this.listNames().filter((name) => this.members.get(name)!.presence === 'present')
  }

  private findMember(name: string): Member {
    const member = this.members.get(name)
    if (member === undefined) throw new Error(`No agent of the session is called ${name}.`)
    return member
  }

  /** What the roster keeps of an agent. Throws when no agent has the name. */
  readMember(name: string): Member {
    return structuredClone(this.findMember(name))
  }

  /** Where an agent stands; undefined when no agent has the name. */
  readPresence(name: string): Presence | undefined {
    return this.members.get(name)?.presence
  }

  /** Adds an agent that comes after the start. Throws when the name was used in the session. */
  addMember(name: string, member: Member): void {
    if (this.members.has(name)) throw new Error(`The name ${name} was used in this session.`)
    this.members.set(name, structuredClone(member))
    this.onChange()
  }

  /** Changes what the roster keeps of an agent: the fields given, the others stay. */
  changeMember(name: string, change: Partial<Member>): void {
    const member = this.findMember(name)
    Object.assign(member, structuredClone(change))
    // A field set to undefined is a field that is gone.
    for (const key of Object.keys(member) as (keyof Member)[]) {
      if (member[key] === undefined) delete member[key]
    }
    this.onChange()
  }

  /** Adds a line to what an agent missed; the oldest goes when there are too many. */
  addMissedLine(name: string, line: string): void {
    const member = this.findMember(name)
    const missed = [...(member.missed ?? []), line]
    if (missed.length > MAX_MISSED_LINES) {
      missed.shift()
      member.missedCut = true
    }
    member.missed = missed
    this.onChange()
  }

  /** Hands work over: kept until a turn of `to` that carried it ends without failing. */
  addHandover(handover: Omit<Handover, 'id' | 'received'>): Handover {
    const id = Math.max(0, ...this.handovers.map((one) => one.id)) + 1
    const added: Handover = { ...handover, id, received: false }
    this.handovers.push(added)
    this.onChange()
    return { ...added }
  }

  /** The work handed to an agent that no turn of it has taken yet, the oldest first. */
  listOwedHandovers(to: string): Handover[] {
    return this.handovers.filter((one) => one.to === to && !one.received).map((one) => ({ ...one }))
  }

  /** A handover by its id; undefined when there is none. */
  readHandover(id: number): Handover | undefined {
    const found = this.handovers.find((one) => one.id === id)
    return found === undefined ? undefined : { ...found }
  }

  markHandoverReceived(id: number): void {
    const found = this.handovers.find((one) => one.id === id)
    if (found === undefined || found.received) return
    found.received = true
    this.onChange()
  }

  /** Notes that an agent is on its way out; one way out at a time for an agent. */
  startLeave(leave: Leave): void {
    this.leaves = [...this.leaves.filter((one) => one.agent !== leave.agent), { ...leave }]
    this.onChange()
  }

  /** The way out of an agent that leaves, or the one of the agent a newcomer replaces. */
  findLeave(name: string): Leave | undefined {
    const found = this.leaves.find((one) => one.agent === name || one.swap === name)
    return found === undefined ? undefined : { ...found }
  }

  listLeaves(): Leave[] {
    return this.leaves.map((one) => ({ ...one }))
  }

  changeLeave(agent: string, change: Partial<Leave>): void {
    const found = this.leaves.find((one) => one.agent === agent)
    if (found === undefined) return
    Object.assign(found, change)
    this.onChange()
  }

  endLeave(agent: string): void {
    this.leaves = this.leaves.filter((one) => one.agent !== agent)
    this.onChange()
  }
}
