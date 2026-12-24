/** Under this much left, in percent, a window is shown as nearly used up. */
export const LOW_LEFT = 10

const HOUR = 60
const DAY = 24 * HOUR

/** How long until a time, in its two largest units: "in 2 d 3 h", "in 1 h 56 min", "in 4 min". */
export function timeUntilText(time: string, now = Date.now()): string | undefined {
  const at = new Date(time).getTime()
  if (Number.isNaN(at)) return undefined
  const minutes = Math.max(0, Math.round((at - now) / 60_000))
  if (minutes === 0) return 'now'
  const days = Math.floor(minutes / DAY)
  const hours = Math.floor((minutes % DAY) / HOUR)
  const rest = minutes % HOUR
  if (days > 0) return hours > 0 ? `in ${days} d ${hours} h` : `in ${days} d`
  if (hours > 0) return rest > 0 ? `in ${hours} h ${rest} min` : `in ${hours} h`
  return `in ${rest} min`
}

/** How much is left, as the interface writes it: whole percent, and never "0%" while some is left. */
export function percentLeftText(left: number): string {
  const whole = left > 0 && left < 1 ? 1 : Math.round(left)
  return `${whole}% left`
}

/** A name as a title: its first letter in upper case. */
export function capitalized(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1)
}
