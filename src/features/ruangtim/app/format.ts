// Dates and times in Indonesian, in the company's time zone.
export const dateFormat = (timeZone: string) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone })
export const dateTimeFormat = (timeZone: string) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone })

const relative = new Intl.RelativeTimeFormat('id-ID', { numeric: 'auto' })

/** "3 menit yang lalu", "kemarin", "dalam 5 hari". */
export function relativeTime(at: number, now = Date.now()) {
  const seconds = Math.round((at - now) / 1000)
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]]
  for (const [unit, size] of units) if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
  return 'baru saja'
}

/** "Selamat pagi" … by the hour in the company's time zone. */
export function greeting(timeZone: string, now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now))
  return hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 18 ? 'Selamat sore' : 'Selamat malam'
}
