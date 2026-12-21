import type { SiteStatus } from '@/features/sites/contract'
import { LOCALE } from '@/locale'

export const STATUS: Record<SiteStatus, { label: string; variant: 'success' | 'secondary' | 'destructive' | 'outline' }> = {
  connected: { label: 'Terhubung', variant: 'success' },
  pending: { label: 'Menunggu kode', variant: 'secondary' },
  error: { label: 'Bermasalah', variant: 'destructive' },
  paused: { label: 'Dijeda', variant: 'outline' },
}

const dateTime = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))
/** A moment as the clock of a time zone reads it, for a schedule's next run: "20 Des, 03.00". */
export const formatInZone = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso))

/** Where the connector zip is served (wordpress/jagawp-connector/build.ts). */
export const CONNECTOR_ZIP = '/connector/jagawp-connector.zip'

const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' })
/** How long ago, in words: "5 menit yang lalu". "belum pernah" for a site never synced. */
export function ago(iso: string | null, now = Date.now()) {
  if (!iso) return 'belum pernah'
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000)
  if (minutes > -1) return 'baru saja'
  if (minutes > -60) return relative.format(minutes, 'minute')
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), 'hour')
  return relative.format(Math.round(minutes / 60 / 24), 'day')
}

export const selectClass = 'h-9 rounded-md border border-input bg-background px-3 text-sm'

/** An activity entry's result as a badge colour: berhasil, tidak diketahui, or gagal. */
export const resultVariant = (result: string) => result === 'berhasil' ? 'success' : result === 'tidak diketahui' || result === 'dilewati' ? 'warning' : 'destructive'

const sizeNumber = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 })
/** A size in bytes, in the largest unit that keeps it at 1 or more: "512 B", "3,4 MB", "8,1 GB". */
export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  return `${sizeNumber.format(unit === 0 ? value : Math.round(value * 10) / 10)} ${units[unit]}`
}
