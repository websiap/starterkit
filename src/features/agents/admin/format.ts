import { LOCALE } from '@/locale'
import type { JsonNumber, SystemStatus } from '@/features/agents/contract'

const dateTimeFormatter = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const numberFormatter = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 })
const integerFormatter = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 })

export function formatDateTime(value: string | number | null): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return dateTimeFormatter.format(date)
}

export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '-'
  return `${numberFormatter.format(value)}%`
}

export function formatRate(bytesPerSec: number | null): string {
  if (bytesPerSec === null || !Number.isFinite(bytesPerSec)) return '-'
  const units = ['B/d', 'KB/d', 'MB/d', 'GB/d']
  let value = Math.max(0, bytesPerSec)
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const fmt = unit === 0 ? integerFormatter : numberFormatter
  return `${fmt.format(value)} ${units[unit]}`
}

export function formatUptime(raw: JsonNumber | null): string {
  if (raw === null) return '-'
  const seconds = typeof raw === 'string' ? Number(raw) : raw
  if (!Number.isFinite(seconds) || seconds < 0) return '-'
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  if (days > 0) return hours % 24 ? `${days} hari ${hours % 24} jam` : `${days} hari`
  if (hours > 0) return minutes % 60 ? `${hours} jam ${minutes % 60} menit` : `${hours} jam`
  return `${minutes} menit`
}

export function statusMeta(status: SystemStatus): { label: string; variant: 'warning' | 'success' | 'destructive' } {
  if (status === 'up') return { label: 'Aktif', variant: 'success' }
  if (status === 'down') return { label: 'Mati', variant: 'destructive' }
  return { label: 'Menunggu agent', variant: 'warning' }
}
