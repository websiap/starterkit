import type { Server } from '@/features/servers/contract'

const dateTime = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const formatDateTime = (value: string | number) => dateTime.format(new Date(value))

/** "Online", "Offline sejak …", or "Belum terpasang". */
export function statusLabel(server: Server) {
  if (!server.enrolled) return 'Belum terpasang'
  if (server.online) return 'Online'
  return server.last_seen ? `Offline sejak ${formatDateTime(server.last_seen)}` : 'Offline'
}

const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })

/** Bytes as "3,4 GB" (powers of 1024, the way `free` and `df -h` count). */
export function formatBytes(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  return `${number.format(value)} ${units[unit]}`
}

/** Share of `total` as a whole percentage; 0 when total is 0. */
export const percent = (used: number, total: number) => (total > 0 ? Math.round((used / total) * 100) : 0)

/** Seconds of uptime as "3 hari 4 jam" or "25 menit". */
export function formatUptime(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  if (days) return hours % 24 ? `${days} hari ${hours % 24} jam` : `${days} hari`
  if (hours) return minutes % 60 ? `${hours} jam ${minutes % 60} menit` : `${hours} jam`
  return `${minutes} menit`
}

export const formatNumber = (value: number) => number.format(value)
