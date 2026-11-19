// Laporan Kinerja's period presets: whole days in the company's time zone, weeks from Monday. Pure.
import { addDays, weekday } from '../format'

export const PRESETS = ['minggu-ini', 'minggu-lalu', 'bulan-ini', 'bulan-lalu', '30-hari', 'pilih'] as const
export type Preset = (typeof PRESETS)[number]
export const PRESET_LABELS: Record<Preset, string> = {
  'minggu-ini': 'Minggu ini', 'minggu-lalu': 'Minggu lalu', 'bulan-ini': 'Bulan ini', 'bulan-lalu': 'Bulan lalu', '30-hari': '30 hari terakhir', 'pilih': 'Pilih tanggal',
}

const monthStart = (key: string) => `${key.slice(0, 7)}-01`
const monthEnd = (key: string) => {
  const [y, m] = key.split('-').map(Number)
  return addDays(new Date(Date.UTC(y!, m!, 1)).toISOString().slice(0, 10), -1)
}

/** The days (`from`, `to`, both included) of a preset, `today` being the company's day. `pilih` answers this week. */
export function presetRange(preset: Preset, today: string): { from: string; to: string } {
  const monday = addDays(today, -weekday(today))
  switch (preset) {
    case 'minggu-lalu': return { from: addDays(monday, -7), to: addDays(monday, -1) }
    case 'bulan-ini': return { from: monthStart(today), to: monthEnd(today) }
    case 'bulan-lalu': { const last = addDays(monthStart(today), -1); return { from: monthStart(last), to: last } }
    case '30-hari': return { from: addDays(today, -29), to: today }
    default: return { from: monday, to: addDays(monday, 6) }
  }
}
