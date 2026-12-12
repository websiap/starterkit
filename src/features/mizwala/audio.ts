// Audio settings (docs/mizwala/SPEC.md, "Audio"): the adzan files and the playlists. Runs only inside the Durable
// Object. A playlist's files are rows of `mizwala_audio_items`, so a file in use cannot be deleted from Media.
import type { AudioScheduleInput, AudioScheduleRow, AudioSettings } from './contract'
import { AUDIO_TOTAL_MAX_S, duration, type AdzanAudio, type AudioSchedule, type ScreenAudio } from './lib/audio'
import type { Obligatory } from './lib/prayer'

type Failure = { error: string; status: 400 | 404 | 409 }
type ScheduleDbRow = { id: number; name: string; mode: AudioSchedule['mode']; prayers: string; at_min: number | null; offset_min: number; days: string; catch_up: number; enabled: number }
type ItemRow = { schedule_id: number; media_id: string; name: string | null; duration_s: number | null }

function rows(sql: SqlStorage): AudioScheduleRow[] {
  const items = sql.exec<ItemRow>(`SELECT i.schedule_id, i.media_id, m.name, m.duration_s FROM mizwala_audio_items i
    LEFT JOIN mizwala_media m ON m.id = i.media_id ORDER BY i.schedule_id, i.position`).toArray()
  return sql.exec<ScheduleDbRow>('SELECT * FROM mizwala_audio_schedules ORDER BY id').toArray().map(row => {
    const own = items.filter(item => item.schedule_id === row.id)
    return {
      id: row.id, name: row.name, mode: row.mode, prayers: JSON.parse(row.prayers) as Obligatory[], atMin: row.at_min, offsetMin: row.offset_min,
      days: JSON.parse(row.days) as number[], items: own.map(item => item.media_id), catchUp: row.catch_up === 1, enabled: row.enabled === 1,
      itemNames: own.map(item => item.name ?? '(file terhapus)'), totalS: own.every(item => item.duration_s) ? own.reduce((sum, item) => sum + item.duration_s!, 0) : null,
    }
  })
}

export function adzan(sql: SqlStorage): AdzanAudio {
  const slots = Object.fromEntries(sql.exec<{ slot: string; media_id: string }>('SELECT slot, media_id FROM mizwala_adzan').toArray().map(row => [row.slot, row.media_id]))
  return { subuh: slots.subuh ?? null, other: slots.other ?? null }
}

export function audioSettings(sql: SqlStorage): AudioSettings {
  return { schedules: rows(sql), adzan: adzan(sql) }
}

type AudioFile = { id: string; kind: string; ready: number; duration_s: number | null; name: string }
const audioFile = (sql: SqlStorage, id: string) => sql.exec<AudioFile>('SELECT id, kind, ready, duration_s, name FROM mizwala_media WHERE id = ?', id).toArray()[0]

/** Every file must be a finished audio upload whose length is known; the whole playlist at most four hours. */
function itemsProblem(sql: SqlStorage, items: string[]): Failure | null {
  let total = 0
  for (const id of items) {
    const file = audioFile(sql, id)
    if (!file || !file.ready || file.kind !== 'audio') return { error: 'File audio tidak ditemukan atau belum selesai diunggah.', status: 400 }
    if (!file.duration_s) return { error: `Durasi "${file.name}" tidak diketahui. Unggah ulang file ini.`, status: 400 }
    total += file.duration_s
  }
  if (total > AUDIO_TOTAL_MAX_S) return { error: `Jadwal terlalu panjang (${duration(total)}). Paling lama ${duration(AUDIO_TOTAL_MAX_S)}.`, status: 400 }
  return null
}

function saveItems(sql: SqlStorage, scheduleId: number, items: string[]) {
  sql.exec('DELETE FROM mizwala_audio_items WHERE schedule_id = ?', scheduleId)
  items.forEach((id, index) => sql.exec('INSERT INTO mizwala_audio_items (schedule_id, position, media_id) VALUES (?, ?, ?)', scheduleId, index, id))
}

const values = (input: AudioScheduleInput) => [input.name, input.mode, JSON.stringify(input.prayers), input.atMin, input.offsetMin, JSON.stringify(input.days), input.catchUp ? 1 : 0, input.enabled ? 1 : 0]

export function addSchedule(sql: SqlStorage, input: AudioScheduleInput): AudioSettings | Failure {
  const problem = itemsProblem(sql, input.items)
  if (problem) return problem
  const { id } = sql.exec<{ id: number }>(`INSERT INTO mizwala_audio_schedules (name, mode, prayers, at_min, offset_min, days, catch_up, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, ...values(input)).one()
  saveItems(sql, id, input.items)
  return audioSettings(sql)
}

export function updateSchedule(sql: SqlStorage, id: number, input: AudioScheduleInput): AudioSettings | Failure | null {
  const problem = itemsProblem(sql, input.items)
  if (problem) return problem
  const done = sql.exec(`UPDATE mizwala_audio_schedules SET name = ?, mode = ?, prayers = ?, at_min = ?, offset_min = ?, days = ?, catch_up = ?, enabled = ?
    WHERE id = ? RETURNING id`, ...values(input), id).toArray().length
  if (!done) return null
  saveItems(sql, id, input.items)
  return audioSettings(sql)
}

export function deleteSchedule(sql: SqlStorage, id: number): AudioSettings | null {
  if (!sql.exec('DELETE FROM mizwala_audio_schedules WHERE id = ? RETURNING id', id).toArray().length) return null
  sql.exec('DELETE FROM mizwala_audio_items WHERE schedule_id = ?', id)
  return audioSettings(sql)
}

export function setAdzan(sql: SqlStorage, input: AdzanAudio): AudioSettings | Failure {
  for (const id of [input.subuh, input.other]) {
    if (!id) continue
    const file = audioFile(sql, id)
    if (!file || !file.ready || file.kind !== 'audio') return { error: 'File audio tidak ditemukan atau belum selesai diunggah.', status: 400 }
  }
  for (const slot of ['subuh', 'other'] as const) {
    const id = input[slot]
    if (id) sql.exec('INSERT INTO mizwala_adzan (slot, media_id) VALUES (?, ?) ON CONFLICT(slot) DO UPDATE SET media_id = excluded.media_id', slot, id)
    else sql.exec('DELETE FROM mizwala_adzan WHERE slot = ?', slot)
  }
  return audioSettings(sql)
}

/** How many playlists and adzan slots use a file (Media refuses to delete one in use). */
export function audioUses(sql: SqlStorage, mediaId: string): number {
  return sql.exec<{ n: number }>(`SELECT (SELECT count(DISTINCT schedule_id) FROM mizwala_audio_items WHERE media_id = ?)
    + (SELECT count(*) FROM mizwala_adzan WHERE media_id = ?) AS n`, mediaId, mediaId).one().n
}

/** What screens get: enabled playlists and the adzan files. */
export function screenAudio(sql: SqlStorage): ScreenAudio {
  return {
    schedules: rows(sql).filter(row => row.enabled).map(({ enabled: _enabled, itemNames: _names, totalS: _total, ...schedule }) => schedule),
    adzan: adzan(sql),
  }
}
