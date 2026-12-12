// Worship phases (docs/mizwala/SPEC.md, "Worship phases"): what the TV shows at a given second of the mosque's day.
// Pure: from today's times (minutes after midnight), the second of the day, whether it is Friday, and the settings.
// For each obligatory prayer: menjelang adzan → adzan → menjelang iqomah (skipped when 0) → sholat. Friday Dzuhur:
// adzan → khutbah → sholat. After Terbit: syuruq. Phases never cross midnight (Isya ends long before it in Indonesia).
import { OBLIGATORY, type DayTimes, type Obligatory } from './prayer'

export type PhaseId = 'normal' | 'menjelang' | 'adzan' | 'iqomah' | 'sholat' | 'khutbah' | 'syuruq'
export type PhaseSettings = {
  on: boolean
  beforeAdzanMin: number
  adzanMin: number
  iqomahMin: Record<Obligatory, number>
  sholatMin: number
  khutbahMin: number
  syuruqMin: number
  /** Adzan length in seconds per prayer, from its audio file (lib/audio.ts); `adzanMin` for the others. */
  adzanSec?: Partial<Record<Obligatory, number>>
}
/** `endsIn`: seconds left in the phase (the countdown shown for menjelang adzan and iqomah). */
export type PhaseState = { id: PhaseId; prayer: Obligatory | null; endsIn: number }

export const DEFAULT_PHASES: PhaseSettings = {
  on: true, beforeAdzanMin: 5, adzanMin: 4, iqomahMin: { subuh: 10, dzuhur: 8, ashar: 8, maghrib: 5, isya: 8 }, sholatMin: 10, khutbahMin: 30, syuruqMin: 15,
}

export const PHASE_LABELS: Record<PhaseId, string> = {
  normal: 'Normal', menjelang: 'Menjelang adzan', adzan: 'Adzan', iqomah: 'Menjelang iqomah', sholat: 'Sholat', khutbah: 'Khutbah Jumat', syuruq: 'Syuruq',
}

const NORMAL: PhaseState = { id: 'normal', prayer: null, endsIn: 0 }

/** The phases of one prayer as [id, start, end) in seconds of the day, in order. */
export function prayerPhases(times: DayTimes, prayer: Obligatory, friday: boolean, s: PhaseSettings): [PhaseId, number, number][] {
  const at = times[prayer] * 60
  const phases: [PhaseId, number, number][] = []
  if (s.beforeAdzanMin > 0) phases.push(['menjelang', at - s.beforeAdzanMin * 60, at])
  let t = at + (s.adzanSec?.[prayer] ?? s.adzanMin * 60)
  phases.push(['adzan', at, t])
  if (friday && prayer === 'dzuhur') {
    phases.push(['khutbah', t, t + s.khutbahMin * 60]); t += s.khutbahMin * 60
  } else if (s.iqomahMin[prayer] > 0) {
    phases.push(['iqomah', t, t + s.iqomahMin[prayer] * 60]); t += s.iqomahMin[prayer] * 60
  }
  phases.push(['sholat', t, t + s.sholatMin * 60])
  return phases
}

export function phaseAt(times: DayTimes, seconds: number, friday: boolean, s: PhaseSettings): PhaseState {
  if (!s.on) return NORMAL
  for (const prayer of OBLIGATORY) {
    for (const [id, start, end] of prayerPhases(times, prayer, friday, s)) {
      if (seconds >= start && seconds < end) return { id, prayer, endsIn: end - seconds }
    }
  }
  const sunrise = times.terbit * 60
  if (s.syuruqMin > 0 && seconds >= sunrise && seconds < sunrise + s.syuruqMin * 60) return { id: 'syuruq', prayer: null, endsIn: sunrise + s.syuruqMin * 60 - seconds }
  return NORMAL
}
