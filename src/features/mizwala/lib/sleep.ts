// Sleep schedule (docs/mizwala/SPEC.md, "Sleep schedule"): at set hours the TV shows a dark screen with a small clock
// (against burn-in), and wakes some minutes before each prayer until a while after it. Pure. Never a real power off.
import { OBLIGATORY, type DayTimes } from './prayer'
import type { PhaseId } from './phases'

export type SleepSettings = { on: boolean; fromMin: number; untilMin: number; wakeMin: number }
/** Minutes the screen stays awake after a prayer time, when the worship phases end sooner (or are off). */
export const AWAKE_AFTER_MIN = 30

const within = (minute: number, from: number, until: number) => from <= until ? minute >= from && minute < until : minute >= from || minute < until

/** Whether the screen sleeps at this minute of the mosque's day. Any worship phase (and tarawih) keeps it awake. */
export function sleeping(s: SleepSettings, minute: number, times: DayTimes, phase: PhaseId): boolean {
  if (!s.on || s.fromMin === s.untilMin || !within(minute, s.fromMin, s.untilMin)) return false
  if (phase !== 'normal' && phase !== 'syuruq') return false
  return !OBLIGATORY.some(prayer => within(minute, (times[prayer] - s.wakeMin + 1440) % 1440, (times[prayer] + AWAKE_AFTER_MIN) % 1440))
}

/** Where the small clock sits this minute, in percent of the screen, so no pixel stays lit for long. */
export function driftPosition(minuteOfEpoch: number): { left: number; top: number } {
  return { left: 8 + ((minuteOfEpoch * 37) % 72), top: 8 + ((minuteOfEpoch * 53) % 72) }
}
