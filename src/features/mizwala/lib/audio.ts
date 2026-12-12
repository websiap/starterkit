// Audio on the TV (docs/mizwala/SPEC.md, "Audio"): the adzan file of each prayer, and playlists scheduled relative to a
// prayer (ending just before adzan, or starting after sholat) or at a fixed time. Pure: from today's times, the second
// of the day, the weekday, the phase settings, and the files' durations, it says which file plays and from where.
import { OBLIGATORY, type DayTimes, type Obligatory } from './prayer'
import { prayerPhases, type PhaseId, type PhaseSettings } from './phases'

export type AudioMode = 'before' | 'after' | 'fixed'
/** A playlist as screens get it (enabled ones only). `atMin`: minute of the day for `fixed`, else null. */
export type AudioSchedule = {
  id: number
  name: string
  mode: AudioMode
  prayers: Obligatory[]
  atMin: number | null
  offsetMin: number
  days: number[] // 0 = Ahad … 6 = Sabtu; empty: every day
  items: string[] // media ids, in order
  catchUp: boolean
}
/** The adzan file for Subuh, and the one for the other four prayers (Friday's Dzuhur included). */
export type AdzanAudio = { subuh: string | null; other: string | null }
export type ScreenAudio = { schedules: AudioSchedule[]; adzan: AdzanAudio }

export const EMPTY_AUDIO: ScreenAudio = { schedules: [], adzan: { subuh: null, other: null } }
export const AUDIO_MODES: Record<AudioMode, string> = { before: 'Sebelum adzan', after: 'Setelah sholat', fixed: 'Jam tertentu' }
export const AUDIO_NAME_MAX = 60
export const AUDIO_ITEMS_MAX = 50
export const AUDIO_OFFSET_MAX = 180
/** A playlist longer than this cannot be saved (it would overlap the next prayer). */
export const AUDIO_TOTAL_MAX_S = 4 * 3600
/** Seconds the adzan phase lasts past the end of the file, so the screen never cuts the last words. */
export const ADZAN_TAIL_S = 10
/** Started more than this many seconds late, a playlist without catch-up, or an adzan, is skipped. */
export const LATE_START_S = 5

/** Phases in which no playlist plays: the adzan has its own file, and the rest is the congregation's quiet. */
export const SILENT_PHASES: readonly PhaseId[] = ['adzan', 'iqomah', 'khutbah', 'sholat', 'tarawih']

export const adzanFile = (adzan: AdzanAudio, prayer: Obligatory) => prayer === 'subuh' ? adzan.subuh : adzan.other

/** How long the adzan phase lasts for each prayer whose file has a known duration (whole seconds, tail included). */
export function adzanSeconds(adzan: AdzanAudio, durations: Record<string, number>): Partial<Record<Obligatory, number>> {
  const out: Partial<Record<Obligatory, number>> = {}
  for (const prayer of OBLIGATORY) {
    const file = adzanFile(adzan, prayer)
    const length = file ? durations[file] : undefined
    if (length) out[prayer] = Math.ceil(length) + ADZAN_TAIL_S
  }
  return out
}

/** The playlist's length in seconds, or null when a file's duration is unknown (the playlist is then never played). */
export function playlistSeconds(items: string[], durations: Record<string, number>): number | null {
  let total = 0
  for (const id of items) {
    const length = durations[id]
    if (!length) return null
    total += length
  }
  return total
}

export type AudioDay = { times: DayTimes; weekday: number; friday: boolean; phases: PhaseSettings; durations: Record<string, number> }

/** Today's windows [start, end) of a playlist, in seconds of the day, cut to the day. */
export function scheduleWindows(schedule: AudioSchedule, ctx: AudioDay): [number, number][] {
  if (schedule.days.length && !schedule.days.includes(ctx.weekday)) return []
  const total = playlistSeconds(schedule.items, ctx.durations)
  if (!total) return []
  const starts: number[] = []
  if (schedule.mode === 'fixed') {
    if (schedule.atMin !== null) starts.push(schedule.atMin * 60)
  } else {
    for (const prayer of OBLIGATORY) {
      if (!schedule.prayers.includes(prayer)) continue
      if (schedule.mode === 'before') starts.push(ctx.times[prayer] * 60 - schedule.offsetMin * 60 - total)
      else {
        const phases = prayerPhases(ctx.times, prayer, ctx.friday, ctx.phases)
        starts.push(phases[phases.length - 1][2] + schedule.offsetMin * 60)
      }
    }
  }
  return starts.map((start): [number, number] => [Math.max(0, start), Math.min(86_400, start + total)]).filter(([start, end]) => end > start)
}

/**
 * What plays at `seconds`: the first playlist (in list order) whose window holds it. `windowKey` names the window (one
 * playlist, one start), `itemKey` the file within it; `offset` is the second within that file, `late` the second within
 * the window. Null when nothing is due.
 */
export type AudioCue = { windowKey: string; itemKey: string; mediaId: string; offset: number; late: number; catchUp: boolean }

export function audioAt(audio: ScreenAudio, ctx: AudioDay & { seconds: number }): AudioCue | null {
  for (const schedule of audio.schedules) {
    for (const [start, end] of scheduleWindows(schedule, ctx)) {
      if (ctx.seconds < start || ctx.seconds >= end) continue
      // A window cut at midnight starts late: measure from where it would have started.
      const total = playlistSeconds(schedule.items, ctx.durations)!
      const origin = end - total
      let into = ctx.seconds - origin
      for (const [index, id] of schedule.items.entries()) {
        const length = ctx.durations[id]
        if (into < length) {
          return { windowKey: `${schedule.id}@${origin}`, itemKey: `${schedule.id}@${origin}#${index}`, mediaId: id, offset: into, late: ctx.seconds - origin, catchUp: schedule.catchUp }
        }
        into -= length
      }
    }
  }
  return null
}

/** Every file the playlists and the adzan use, for the snapshot's manifest. */
export function audioMediaIds(audio: ScreenAudio): string[] {
  return [...audio.schedules.flatMap(schedule => schedule.items), ...[audio.adzan.subuh, audio.adzan.other].filter((id): id is string => !!id)]
}

/** "12:05" for a duration in seconds (hours shown when needed). */
export function duration(seconds: number): string {
  const s = Math.round(seconds), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}
