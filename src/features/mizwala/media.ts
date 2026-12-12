// Media rows and slides (docs/mizwala/SPEC.md, "Media storage" and "Content"). Files live in R2 (`MEDIA`); only the
// Worker touches the bucket, and these functions keep the rows: a random public id, a separate random R2 key that no
// response shows, the declared size (checked against the stored object when the upload completes), and the budget.
import { getSetting } from '@/features/settings/read'
import type { ManifestItem, Media, MediaList, SlideInput, SlideRow } from './contract'
import type { MediaKind } from './lib/media'
import { megabytes } from './lib/media'
import type { ScreenSlide, SlideSchedule, SlideType } from './lib/slides'
import { audioUses } from './audio'

type Failure = { error: string; status: 400 | 404 | 409 | 413 }
type MediaRow = { id: string; kind: MediaKind; name: string; mime: string; size: number; r2_key: string; upload_id: string | null; ready: number; created_at: string; duration_s: number | null }

const hex = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('')
const budgetBytes = (sql: SqlStorage) => getSetting(sql, 'mizwala.mediaBudgetMb') * 1024 * 1024
const usedBytes = (sql: SqlStorage) => sql.exec<{ n: number }>('SELECT coalesce(sum(size), 0) AS n FROM mizwala_media').one().n

/** Reserves room for an upload (unfinished uploads count too) and gives the R2 key to upload to. */
export function startMedia(sql: SqlStorage, input: { name: string; mime: string; size: number; kind: MediaKind; durationS?: number | null }): { id: string; key: string } | Failure {
  const budget = budgetBytes(sql), used = usedBytes(sql)
  if (used + input.size > budget) return { error: `Ruang media tidak cukup: tersisa ${megabytes(Math.max(0, budget - used))} dari ${megabytes(budget)}. Hapus media yang tidak dipakai atau naikkan batas di Pengaturan umum → Media.`, status: 413 }
  const id = hex(12), key = `media/${hex(16)}`
  sql.exec('INSERT INTO mizwala_media (id, kind, name, mime, size, r2_key, duration_s) VALUES (?, ?, ?, ?, ?, ?, ?)', id, input.kind, input.name, input.mime, input.size, key, input.durationS ?? null)
  return { id, key }
}

export function setUploadId(sql: SqlStorage, id: string, uploadId: string): void {
  sql.exec('UPDATE mizwala_media SET upload_id = ? WHERE id = ? AND ready = 0', uploadId, id)
}

/** An unfinished upload's key and multipart id, or null. */
export function pendingUpload(sql: SqlStorage, id: string): { key: string; uploadId: string; size: number } | null {
  const row = sql.exec<MediaRow>('SELECT * FROM mizwala_media WHERE id = ? AND ready = 0 AND upload_id IS NOT NULL', id).toArray()[0]
  return row ? { key: row.r2_key, uploadId: row.upload_id!, size: row.size } : null
}

export function finishMedia(sql: SqlStorage, id: string): boolean {
  return sql.exec('UPDATE mizwala_media SET ready = 1, upload_id = NULL WHERE id = ? AND ready = 0 RETURNING id', id).toArray().length > 0
}

/** A finished file's key and type, for serving. */
export function mediaFile(sql: SqlStorage, id: string): { key: string; mime: string; size: number } | null {
  const row = /^[a-f0-9]{24}$/.test(id) ? sql.exec<MediaRow>('SELECT * FROM mizwala_media WHERE id = ? AND ready = 1', id).toArray()[0] : undefined
  return row ? { key: row.r2_key, mime: row.mime, size: row.size } : null
}

export function listMedia(sql: SqlStorage): MediaList {
  const rows = sql.exec<MediaRow & { slides: number }>(`SELECT m.*, ((SELECT count(*) FROM mizwala_slides s WHERE s.media_id = m.id) + (SELECT count(*) FROM mizwala_kajian k WHERE k.media_id = m.id)
    + (SELECT count(DISTINCT schedule_id) FROM mizwala_audio_items a WHERE a.media_id = m.id) + (SELECT count(*) FROM mizwala_adzan z WHERE z.media_id = m.id)) AS slides
    FROM mizwala_media m ORDER BY m.created_at DESC, m.id`).toArray()
  return {
    media: rows.map((row): Media => ({ id: row.id, kind: row.kind, name: row.name, mime: row.mime, size: row.size, ready: row.ready === 1, createdAt: row.created_at, slides: row.slides, durationS: row.duration_s })),
    usedBytes: usedBytes(sql), budgetBytes: budgetBytes(sql),
  }
}

/** Removes a row that no slide uses. Returns what the Worker must remove from R2 (the object, or the unfinished upload). */
export function deleteMedia(sql: SqlStorage, id: string): { key: string; uploadId: string | null } | Failure | null {
  const row = sql.exec<MediaRow>('SELECT * FROM mizwala_media WHERE id = ?', id).toArray()[0]
  if (!row) return null
  const used = sql.exec<{ n: number }>('SELECT count(*) AS n FROM mizwala_slides WHERE media_id = ?', id).one().n
  if (used) return { error: `Media ini dipakai di ${used} slide. Hapus atau ganti slidenya dulu.`, status: 409 }
  const posters = sql.exec<{ n: number }>('SELECT count(*) AS n FROM mizwala_kajian WHERE media_id = ?', id).one().n
  if (posters) return { error: `Media ini dipakai sebagai poster ${posters} kajian. Ganti posternya dulu.`, status: 409 }
  const audio = audioUses(sql, id)
  if (audio) return { error: 'Media ini dipakai di menu Audio (adzan atau jadwal audio). Ganti di sana dulu.', status: 409 }
  sql.exec('DELETE FROM mizwala_media WHERE id = ?', id)
  return { key: row.r2_key, uploadId: row.ready ? null : row.upload_id }
}

// Slides.

type SlideDbRow = { id: number; type: SlideType; media_id: string | null; ref: number | null; title: string; body: string; url: string; duration_s: number | null; exclusive: number; fullscreen: number; enabled: number; schedule: string; media_name: string | null }

const slideOf = (row: SlideDbRow): SlideRow => ({
  id: row.id, type: row.type, mediaId: row.media_id, ref: row.ref, title: row.title, body: row.body, url: row.url, durationS: row.duration_s,
  exclusive: row.exclusive === 1, fullscreen: row.fullscreen === 1, enabled: row.enabled === 1, schedule: JSON.parse(row.schedule) as SlideSchedule, mediaName: row.media_name,
})

export function listSlides(sql: SqlStorage): { slides: SlideRow[] } {
  return { slides: sql.exec<SlideDbRow>('SELECT s.*, m.name AS media_name FROM mizwala_slides s LEFT JOIN mizwala_media m ON m.id = s.media_id ORDER BY s.position, s.id').toArray().map(slideOf) }
}

function mediaProblem(sql: SqlStorage, input: SlideInput): Failure | null {
  if ((input.type === 'finance' || (input.type === 'ramadhan' && input.ref)) && !sql.exec('SELECT 1 FROM mizwala_books WHERE id = ?', input.ref).toArray().length) return { error: 'Buku kas tidak ditemukan.', status: 400 }
  if (!input.mediaId) return null
  const media = sql.exec<{ kind: MediaKind; ready: number }>('SELECT kind, ready FROM mizwala_media WHERE id = ?', input.mediaId).toArray()[0]
  if (!media || !media.ready) return { error: 'Media tidak ditemukan atau belum selesai diunggah.', status: 400 }
  if (media.kind !== input.type) return { error: input.type === 'image' ? 'Pilih file gambar.' : 'Pilih file video.', status: 400 }
  return null
}

const values = (input: SlideInput) => [input.type, input.mediaId, input.ref, input.title, input.body, input.url, input.durationS, input.exclusive ? 1 : 0, input.fullscreen ? 1 : 0, input.enabled ? 1 : 0, JSON.stringify(input.schedule)]

export function addSlide(sql: SqlStorage, input: SlideInput): { slides: SlideRow[] } | Failure {
  const problem = mediaProblem(sql, input)
  if (problem) return problem
  sql.exec(`INSERT INTO mizwala_slides (position, type, media_id, ref, title, body, url, duration_s, exclusive, fullscreen, enabled, schedule)
    VALUES ((SELECT coalesce(max(position), 0) + 1 FROM mizwala_slides), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, ...values(input))
  return listSlides(sql)
}

export function updateSlide(sql: SqlStorage, id: number, input: SlideInput): { slides: SlideRow[] } | Failure | null {
  const problem = mediaProblem(sql, input)
  if (problem) return problem
  const done = sql.exec(`UPDATE mizwala_slides SET type = ?, media_id = ?, ref = ?, title = ?, body = ?, url = ?, duration_s = ?, exclusive = ?, fullscreen = ?, enabled = ?, schedule = ?
    WHERE id = ? RETURNING id`, ...values(input), id).toArray().length
  return done ? listSlides(sql) : null
}

/** Puts the slides in the order of `ids`, which must name every slide once (drag and drop sends the whole list). */
export function reorderSlides(sql: SqlStorage, ids: number[]): { slides: SlideRow[] } | Failure {
  const current = sql.exec<{ id: number }>('SELECT id FROM mizwala_slides').toArray().map(row => row.id).sort((a, b) => a - b)
  if (ids.length !== current.length || [...ids].sort((a, b) => a - b).some((id, i) => id !== current[i])) return { error: 'Daftar slide sudah berubah. Muat ulang halaman.', status: 409 }
  ids.forEach((id, index) => sql.exec('UPDATE mizwala_slides SET position = ? WHERE id = ?', index + 1, id))
  return listSlides(sql)
}

export function deleteSlide(sql: SqlStorage, id: number): { slides: SlideRow[] } | null {
  return sql.exec('DELETE FROM mizwala_slides WHERE id = ? RETURNING id', id).toArray().length ? listSlides(sql) : null
}

/** The enabled slides as screens get them, and the manifest of the files they and `extraIds` (kajian posters, audio) use. */
export function screenSlides(sql: SqlStorage, extraIds: string[] = []): { slides: ScreenSlide[]; media: ManifestItem[] } {
  const slides = listSlides(sql).slides.filter(slide => slide.enabled).map(({ enabled: _enabled, mediaName: _name, ...slide }) => slide)
  const ids = [...new Set([...slides.flatMap(slide => slide.mediaId ? [slide.mediaId] : []), ...extraIds])].sort()
  const media = ids.flatMap(id => sql.exec<MediaRow>('SELECT * FROM mizwala_media WHERE id = ? AND ready = 1', id).toArray().map(row => ({ id: row.id, kind: row.kind, mime: row.mime, size: row.size, durationS: row.duration_s })))
  return { slides, media }
}
