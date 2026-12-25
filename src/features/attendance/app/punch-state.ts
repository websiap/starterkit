// Pure helpers for the employee punch screens (Absen and Lembur): which step comes next, why it cannot be taken yet,
// and what a check-out now would record. No React, so they are unit tested in tests/punch-state.test.ts.
import { utcToLocalInput } from '@/features/common/time'
import type { OvertimeRecord } from '@/features/overtime/contract'
import { distanceMeters, MAX_ACCURACY_M, type Position, type TodayStatus, type WorkLocation } from '../contract'
import { minutesSince, workHours } from '../hours'

export type Fix = { position: Position | null; error: string | null }

/** The one thing the home screen asks the employee to do next. `leave`: approved leave covers today and nothing was punched. */
export type Step = 'check-in' | 'check-out' | 'done' | 'leave'

export function stepOf(today: Pick<TodayStatus, 'record' | 'leave'>): Step {
  if (today.record?.check_out_at) return 'done'
  if (today.record) return 'check-out'
  return today.leave ? 'leave' : 'check-in'
}

/** The overtime line of the day card. `offer`: the shift is over and nothing was started; before that it is only mentioned (`later`). */
export function overtimeStepOf(step: Step, overtime: Pick<OvertimeRecord, 'end_at'> | null): 'running' | 'done' | 'offer' | 'later' {
  if (overtime) return overtime.end_at ? 'done' : 'running'
  return step === 'done' ? 'offer' : 'later'
}

export type BlockerKind = 'no-shift' | 'no-location' | 'face' | 'gps-error' | 'gps-wait' | 'gps-weak'
export type Blocker = { kind: BlockerKind; message: string }

/**
 * Why the punch button cannot be pressed yet, or null when it can. Mirrors what the server refuses (no shift, no location,
 * no enrolled face while it is required, a fix worse than MAX_ACCURACY_M), so the employee learns it before taking a selfie.
 * Being outside the radius is deliberately not a blocker: GPS can be off by more than a small radius, so the employee may
 * still try, and the server decides (see `outsideWarning`).
 */
export function blockerOf(input: { needShift: boolean; hasShift: boolean; locations: number; needsFace: boolean; fix: Fix }): Blocker | null {
  const { fix } = input
  if (input.needShift && !input.hasShift) return { kind: 'no-shift', message: 'Anda belum punya shift. Hubungi admin.' }
  if (!input.locations) return { kind: 'no-location', message: 'Anda belum ditugaskan di lokasi kerja. Hubungi admin.' }
  if (input.needsFace) return { kind: 'face', message: 'Admin mewajibkan verifikasi wajah. Daftarkan wajah Anda dulu.' }
  if (fix.error) return { kind: 'gps-error', message: fix.error }
  if (!fix.position) return { kind: 'gps-wait', message: 'Menunggu lokasi Anda…' }
  if (fix.position.accuracy != null && fix.position.accuracy > MAX_ACCURACY_M) {
    return { kind: 'gps-weak', message: `Sinyal GPS terlalu lemah (akurasi ${Math.round(fix.position.accuracy)} m, batas ${MAX_ACCURACY_M} m). Pindah ke tempat terbuka. Laptop biasanya hanya memberi perkiraan kasar.` }
  }
  return null
}

export type Nearest = { location: WorkLocation; distance: number; inside: boolean }

/** The assigned location closest to the fix. The server accepts a punch inside the radius of any assigned location. */
export function nearestOf(position: Position | null, locations: WorkLocation[]): Nearest | null {
  if (!position || !locations.length) return null
  const [best] = locations.map((location) => ({ location, distance: distanceMeters(position, location) })).sort((a, b) => a.distance - b.distance)
  return { ...best!, inside: best!.distance <= best!.location.radius_m }
}

/** Shown in the photo dialog when the fix is outside every radius: the punch will probably be refused. */
export function outsideWarning(nearest: Nearest | null): string | undefined {
  if (!nearest || nearest.inside) return undefined
  return `Menurut GPS, Anda ${Math.round(nearest.distance)} m dari ${nearest.location.name} (radius ${nearest.location.radius_m} m). Absen kemungkinan ditolak. Bila Anda sudah di lokasi, tunggu GPS lebih akurat lalu coba.`
}

/**
 * Minutes a check-out at `now` would record as leaving early, computed as the server does (`workHours` with the employee's current
 * shift and the row's own date). The warning never blocks anything.
 */
export function earlyLeaveMinutes(today: Pick<TodayStatus, 'record' | 'employee' | 'record_day_off' | 'timezone'>, now: number): number {
  const { record } = today
  const shift = today.employee?.shift
  if (!record || record.check_out_at || !shift) return 0
  const minutesOf = (iso: string) => {
    const local = utcToLocalInput(iso, today.timezone)
    return minutesSince(record.date, local.slice(0, 10), Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16)))
  }
  return workHours({ shift, dayOff: today.record_day_off, inMinutes: minutesOf(record.check_in_at), outMinutes: minutesOf(new Date(now).toISOString()) }).early_min
}
