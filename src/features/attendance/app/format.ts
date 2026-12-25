/** Formats for the attendance pages. Times are shown in the app timezone, not the device's. */
export const clock = (timeZone: string) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const clockWithSeconds = (timeZone: string) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
/** `Kam 21:47`, for a shift that runs past midnight. */
export function weekdayClock(timeZone: string) {
  const day = new Intl.DateTimeFormat('id-ID', { timeZone, weekday: 'short' })
  const time = clock(timeZone)
  return { format: (date: Date) => `${day.format(date)} ${time.format(date)}` }
}
export const longDate = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
export const shortDate = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
export const monthTitle = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' })

/** A local `YYYY-MM-DD` as a Date at noon, so no timezone shifts the day. */
export const dayOf = (date: string) => new Date(`${date}T12:00:00`)

export function duration(from: string, to: string | number): string {
  const minutes = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000))
  return `${Math.floor(minutes / 60)} j ${String(minutes % 60).padStart(2, '0')} m`
}
