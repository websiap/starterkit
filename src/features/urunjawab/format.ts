// How times and numbers read, on the server and in the browser.
const day = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' })
const full = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' })
export const nf = (value: number) => value.toLocaleString('id-ID')
export const dateOf = (iso: string) => day.format(new Date(iso))
export const timeOf = (iso: string) => full.format(new Date(iso))

/** "baru saja", "5 menit lalu", "kemarin"; a date after 30 days. */
export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'baru saja'
  if (minutes < 60) return `${minutes} menit lalu`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} jam lalu`
  const days = Math.floor(minutes / (24 * 60))
  return days === 1 ? 'kemarin' : days <= 30 ? `${days} hari lalu` : dateOf(iso)
}
export const initials = (name: string) => name.split(/[\s-]+/).filter(Boolean).map(word => [...word][0]!.toUpperCase()).slice(0, 2).join('')
