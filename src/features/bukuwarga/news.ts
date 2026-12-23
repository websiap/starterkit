import { changing, seeing } from './access'
import { asRecord, dateValue, invalid, isError, nextDates, notFound, text, type Announcement, type AppError, type EventRow, type Repeat } from './contract'
import { localDate, today } from './time'

// Announcements and events (SPEC 8.1, 8.2). They hold no money, so they may be deleted.

type Row = { id: number; title: string; body: string; published: number; at: string; by: string | null }
const announcements = (sql: SqlStorage, where = '1 = 1', limit = 200): Announcement[] =>
  sql.exec<Row>(`SELECT a.id, a.title, a.body, a.published, a.created_at AS at, coalesce(nullif(u.display_name, ''), u.username) AS by
    FROM bukuwarga_announcements a LEFT JOIN users u ON u.id = a.created_by WHERE ${where} ORDER BY a.id DESC LIMIT ?`, limit).toArray()
    .map(row => ({ ...row, published: row.published === 1, by: row.by ?? '', at: localDate(sql, row.at) }))
/** What the link shows. */
export const published = (sql: SqlStorage) => announcements(sql, 'a.published = 1', 10).map(({ id, title, body, at }) => ({ id, title, body, at }))

export function listAnnouncements(sql: SqlStorage, userId: number): { items: Announcement[] } | AppError {
  const actor = seeing(sql, userId, 'news')
  return isError(actor) ? actor : { items: announcements(sql) }
}
/** `{ title, body, published }`; adds one without `id`. */
export function saveAnnouncement(sql: SqlStorage, userId: number, value: unknown, id = 0): { id: number } | AppError {
  const actor = changing(sql, userId, 'news', 'news')
  if (isError(actor)) return actor
  const input = asRecord(value), title = text(input.title, 100), body = text(input.body, 4000), shown = input.published === true ? 1 : 0
  if (!title) return invalid('Isi judul, paling banyak 100 karakter.')
  if (!body) return invalid('Isi teks pengumuman, paling banyak 4.000 karakter.')
  const saved = id
    ? sql.exec<{ id: number }>('UPDATE bukuwarga_announcements SET title = ?, body = ?, published = ? WHERE id = ? RETURNING id', title, body, shown, id).toArray()[0]
    : sql.exec<{ id: number }>('INSERT INTO bukuwarga_announcements (title, body, published, created_by) VALUES (?, ?, ?, ?) RETURNING id', title, body, shown, userId).one()
  return saved ?? notFound('Pengumuman')
}
export function deleteAnnouncement(sql: SqlStorage, userId: number, id: number): { deleted: true } | AppError {
  const actor = changing(sql, userId, 'news', 'news')
  if (isError(actor)) return actor
  return sql.exec('DELETE FROM bukuwarga_announcements WHERE id = ? RETURNING id', id).toArray().length ? { deleted: true } : notFound('Pengumuman')
}

const events = (sql: SqlStorage, date: string, where = '1 = 1', ...params: string[]): EventRow[] =>
  sql.exec<Omit<EventRow, 'next'>>(`SELECT id, title, date, time, place, person, repeat, until FROM bukuwarga_events WHERE ${where}`, ...params).toArray()
    .map(row => ({ ...row, next: nextDates(row, date)[0] ?? null }))
/** The events with the five nearest dates from `date` on, nearest first. A repeating one is listed once. */
export const upcoming = (sql: SqlStorage, date: string) =>
  events(sql, date, "date >= ?1 OR (repeat != 'none' AND (until IS NULL OR until >= ?1))", date).filter((row): row is EventRow & { next: string } => row.next !== null)
    .sort((a, b) => a.next.localeCompare(b.next) || a.time.localeCompare(b.time) || a.id - b.id).slice(0, 5)

/** Coming ones first, then the ones that are over, newest first. */
export function listEvents(sql: SqlStorage, userId: number): { items: EventRow[] } | AppError {
  const actor = seeing(sql, userId, 'news')
  if (isError(actor)) return actor
  const all = events(sql, today(sql)), coming = all.filter(row => row.next), over = all.filter(row => !row.next)
  return { items: [...coming.sort((a, b) => a.next!.localeCompare(b.next!) || a.time.localeCompare(b.time)), ...over.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 100)] }
}
/** An `EventInput`; adds one without `id`. */
export function saveEvent(sql: SqlStorage, userId: number, value: unknown, id = 0): { id: number } | AppError {
  const actor = changing(sql, userId, 'news', 'news')
  if (isError(actor)) return actor
  const input = asRecord(value), title = text(input.title, 100), date = dateValue(input.date), time = text(input.time, 5, true), place = text(input.place, 100, true), person = text(input.person, 100, true)
  const repeat = (['none', 'weekly', 'monthly'] as const).find(item => item === input.repeat) as Repeat | undefined
  const until = repeat === 'none' || !input.until ? null : dateValue(input.until)
  if (!title) return invalid('Isi nama kegiatan, paling banyak 100 karakter.')
  if (!date) return invalid('Isi tanggal.')
  if (time === null || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) return invalid('Jam tidak valid.')
  if (place === null || person === null) return invalid('Tempat dan penanggung jawab paling banyak 100 karakter.')
  if (!repeat) return invalid('Pilih pengulangan.')
  if (repeat !== 'none' && input.until && (!until || until < date)) return invalid('Tanggal berakhir harus setelah tanggal mulai.')
  const values = [title, date, time, place, person, repeat, until]
  const saved = id
    ? sql.exec<{ id: number }>('UPDATE bukuwarga_events SET title = ?, date = ?, time = ?, place = ?, person = ?, repeat = ?, until = ? WHERE id = ? RETURNING id', ...values, id).toArray()[0]
    : sql.exec<{ id: number }>('INSERT INTO bukuwarga_events (title, date, time, place, person, repeat, until) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id', ...values).one()
  return saved ?? notFound('Kegiatan')
}
export function deleteEvent(sql: SqlStorage, userId: number, id: number): { deleted: true } | AppError {
  const actor = changing(sql, userId, 'news', 'news')
  if (isError(actor)) return actor
  return sql.exec('DELETE FROM bukuwarga_events WHERE id = ? RETURNING id', id).toArray().length ? { deleted: true } : notFound('Kegiatan')
}
