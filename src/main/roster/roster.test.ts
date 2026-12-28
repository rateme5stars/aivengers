import { describe, expect, it, vi } from 'vitest'
import { MAX_MISSED_LINES, Roster } from './roster'

describe('Roster', () => {
  it('starts with every agent there, and lists them as they stand', () => {
    const roster = new Roster(['A', 'B', 'C'])
    roster.changeMember('B', { presence: 'break' })
    roster.changeMember('C', { presence: 'left' })
    roster.addMember('D', { presence: 'joining' })

    expect(roster.listNames()).toEqual(['A', 'B', 'C', 'D'])
    expect(roster.listInSession()).toEqual(['A', 'B'])
    expect(roster.listPresent()).toEqual(['A'])
    expect(roster.readPresence('D')).toBe('joining')
    expect(roster.readPresence('Nobody')).toBeUndefined()
  })

  it('never takes a name twice, also the name of an agent that left', () => {
    const roster = new Roster(['A'])
    roster.changeMember('A', { presence: 'left' })

    expect(() => roster.addMember('A', { presence: 'present' })).toThrow('was used')
  })

  it('drops a field that is set to undefined', () => {
    const roster = new Roster(['A'])
    roster.changeMember('A', { presence: 'away', error: 'It died.', since: 't' })
    roster.changeMember('A', { presence: 'present', error: undefined, since: undefined })

    expect(roster.readMember('A')).toEqual({ presence: 'present' })
  })

  it('keeps what an agent missed, and lets the oldest go when there is too much', () => {
    const roster = new Roster(['A'])
    for (let line = 0; line < MAX_MISSED_LINES + 2; line += 1) roster.addMissedLine('A', `l${line}`)

    const { missed, missedCut } = roster.readMember('A')
    expect(missed).toHaveLength(MAX_MISSED_LINES)
    expect(missed![0]).toBe('l2')
    expect(missedCut).toBe(true)
  })

  it('owes a handover until it is marked as received', () => {
    const roster = new Roster(['A', 'B'])
    const first = roster.addHandover({ from: 'A', to: 'B', reason: 'left', body: 'work' })
    const second = roster.addHandover({ from: 'A', to: 'B', reason: 'away', body: 'more' })

    expect([first.id, second.id]).toEqual([1, 2])
    expect(roster.listOwedHandovers('B').map((one) => one.body)).toEqual(['work', 'more'])
    roster.markHandoverReceived(1)
    expect(roster.listOwedHandovers('B').map((one) => one.body)).toEqual(['more'])
    expect(roster.listOwedHandovers('A')).toEqual([])
  })

  it('finds the way out of an agent by the one that leaves and by the one that comes', () => {
    const roster = new Roster(['A', 'B'])
    roster.startLeave({ agent: 'A', swap: 'B', asked: true })

    expect(roster.findLeave('A')?.swap).toBe('B')
    expect(roster.findLeave('B')?.agent).toBe('A')
    roster.changeLeave('A', { asked: false, body: 'note' })
    expect(roster.findLeave('A')).toMatchObject({ asked: false, body: 'note' })
    roster.endLeave('A')
    expect(roster.listLeaves()).toEqual([])
  })

  it('says when it changed, and comes back as it was kept', () => {
    const onChange = vi.fn()
    const roster = new Roster(['A', 'B'], onChange)
    roster.changeMember('A', { presence: 'break', since: 't' })
    roster.addMissedLine('A', 'a line')
    roster.addHandover({ from: 'A', to: 'B', reason: 'away', body: 'work' })
    roster.startLeave({ agent: 'B', asked: true, to: 'A' })
    expect(onChange).toHaveBeenCalledTimes(4)

    const again = new Roster(['A', 'B', 'C'], () => {}, roster.keepRoster())

    expect(again.readMember('A')).toEqual({ presence: 'break', since: 't', missed: ['a line'] })
    // An agent the kept roster does not know is there.
    expect(again.readMember('C')).toEqual({ presence: 'present' })
    expect(again.listOwedHandovers('B')).toHaveLength(1)
    expect(again.findLeave('B')?.to).toBe('A')
  })
})
