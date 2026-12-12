// Mosque information (docs/mizwala/SPEC.md, "Content"): officers, cash books, kajian, and quotes. Runs only inside
// the Durable Object.
import type { BookInput, Books, KajianInput, LineInput, OfficerImport, Officers, QuoteInput } from './contract'
import type { BookLine, BookSummary, DailyOfficer, FridayOfficers, Kajian, Quote, ScreenInfo } from './lib/info'
import { parseDailyCsv, parseFridayCsv } from './lib/officers-csv'
import { screenSeasonal } from './seasonal'

type Failure = { error: string; status: 400 | 409 }
const SCREEN_LINES = 8 // lines per book on a finance slide
const SCREEN_ROWS = 60 // the latest Friday rows and kajian a snapshot carries

// Officers.

export function officers(sql: SqlStorage): Officers {
  return {
    daily: sql.exec<DailyOfficer>('SELECT weekday, prayer, imam, muadzin FROM mizwala_officers_daily ORDER BY weekday, prayer').toArray(),
    friday: sql.exec<FridayOfficers>('SELECT date, khatib, imam, muadzin FROM mizwala_officers_friday ORDER BY date').toArray(),
  }
}

const putDaily = (sql: SqlStorage, row: DailyOfficer) => row.imam || row.muadzin
  ? sql.exec(`INSERT INTO mizwala_officers_daily (weekday, prayer, imam, muadzin) VALUES (?, ?, ?, ?)
      ON CONFLICT(weekday, prayer) DO UPDATE SET imam = excluded.imam, muadzin = excluded.muadzin`, row.weekday, row.prayer, row.imam, row.muadzin)
  : sql.exec('DELETE FROM mizwala_officers_daily WHERE weekday = ? AND prayer = ?', row.weekday, row.prayer)
const putFriday = (sql: SqlStorage, row: FridayOfficers) => sql.exec(`INSERT INTO mizwala_officers_friday (date, khatib, imam, muadzin) VALUES (?, ?, ?, ?)
  ON CONFLICT(date) DO UPDATE SET khatib = excluded.khatib, imam = excluded.imam, muadzin = excluded.muadzin`, row.date, row.khatib, row.imam, row.muadzin)

/** Replaces the weekly grid with `rows` (a slot left out or with no names is emptied). */
export function saveDailyOfficers(sql: SqlStorage, rows: DailyOfficer[]): Officers {
  sql.exec('DELETE FROM mizwala_officers_daily')
  rows.forEach(row => putDaily(sql, row))
  return officers(sql)
}

export function saveFriday(sql: SqlStorage, row: FridayOfficers): Officers {
  putFriday(sql, row)
  return officers(sql)
}

export function deleteFriday(sql: SqlStorage, date: string): Officers | null {
  return sql.exec('DELETE FROM mizwala_officers_friday WHERE date = ? RETURNING date', date).toArray().length ? officers(sql) : null
}

/** Saves every row of the file over what those slots or dates had; the others keep theirs. All or nothing. */
export function importOfficers(sql: SqlStorage, kind: 'daily' | 'friday', csv: string): OfficerImport {
  if (kind === 'daily') {
    const { rows, errors } = parseDailyCsv(csv)
    if (errors.length) return { errors }
    rows.forEach(row => putDaily(sql, row))
    return { imported: rows.length }
  }
  const { rows, errors } = parseFridayCsv(csv)
  if (errors.length) return { errors }
  rows.forEach(row => putFriday(sql, row))
  return { imported: rows.length }
}

// Cash books.

type BookRow = { id: number; name: string; opening: number; income: number; expense: number }
const BOOKS_SQL = `SELECT b.id, b.name, b.opening,
  coalesce((SELECT sum(amount) FROM mizwala_book_lines WHERE book_id = b.id AND kind = 'in'), 0) AS income,
  coalesce((SELECT sum(amount) FROM mizwala_book_lines WHERE book_id = b.id AND kind = 'out'), 0) AS expense
  FROM mizwala_books b`
const lines = (sql: SqlStorage, bookId: number, limit: number) => sql.exec<BookLine>('SELECT id, date, kind, amount, note FROM mizwala_book_lines WHERE book_id = ? ORDER BY date DESC, id DESC LIMIT ?', bookId, limit).toArray()
const summary = (row: BookRow, bookLines: BookLine[]): BookSummary => ({ ...row, balance: row.opening + row.income - row.expense, lines: bookLines })

/** Every book with its totals; `lineLimit` latest lines each. */
export function books(sql: SqlStorage, lineLimit = 0): Books {
  return { books: sql.exec<BookRow>(`${BOOKS_SQL} ORDER BY b.position, b.id`).toArray().map(row => summary(row, lineLimit ? lines(sql, row.id, lineLimit) : [])) }
}

/** One book with all its lines (at most 2000), latest first. */
export function book(sql: SqlStorage, id: number): BookSummary | null {
  const row = sql.exec<BookRow>(`${BOOKS_SQL} WHERE b.id = ?`, id).toArray()[0]
  return row ? summary(row, lines(sql, id, 2000)) : null
}

export function addBook(sql: SqlStorage, input: BookInput): BookSummary {
  const { id } = sql.exec<{ id: number }>('INSERT INTO mizwala_books (name, opening, position) VALUES (?, ?, (SELECT coalesce(max(position), 0) + 1 FROM mizwala_books)) RETURNING id', input.name, input.opening).one()
  return book(sql, id)!
}

export function updateBook(sql: SqlStorage, id: number, input: BookInput): BookSummary | null {
  return sql.exec('UPDATE mizwala_books SET name = ?, opening = ? WHERE id = ? RETURNING id', input.name, input.opening, id).toArray().length ? book(sql, id) : null
}

/** Deletes a book and its lines; refused while a slide shows it. */
export function deleteBook(sql: SqlStorage, id: number): Books | Failure | null {
  if (!sql.exec('SELECT 1 FROM mizwala_books WHERE id = ?', id).toArray().length) return null
  const used = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM mizwala_slides WHERE type IN ('finance', 'ramadhan') AND ref = ?`, id).one().n
  if (used) return { error: `Buku ini ditampilkan di ${used} slide. Hapus slidenya dulu.`, status: 409 }
  sql.exec('DELETE FROM mizwala_book_lines WHERE book_id = ?', id)
  sql.exec('DELETE FROM mizwala_books WHERE id = ?', id)
  return books(sql)
}

export function addLine(sql: SqlStorage, bookId: number, input: LineInput): BookSummary | null {
  if (!sql.exec('SELECT 1 FROM mizwala_books WHERE id = ?', bookId).toArray().length) return null
  sql.exec('INSERT INTO mizwala_book_lines (book_id, date, kind, amount, note) VALUES (?, ?, ?, ?, ?)', bookId, input.date, input.kind, input.amount, input.note)
  return book(sql, bookId)
}

export function deleteLine(sql: SqlStorage, id: number): BookSummary | null {
  const row = sql.exec<{ book_id: number }>('DELETE FROM mizwala_book_lines WHERE id = ? RETURNING book_id', id).toArray()[0]
  return row ? book(sql, row.book_id) : null
}

// Kajian.

type KajianRow = { id: number; title: string; speaker: string; date: string; time: string; place: string; media_id: string | null }
const kajianOf = ({ media_id, ...row }: KajianRow): Kajian => ({ ...row, mediaId: media_id })

export function kajian(sql: SqlStorage): { kajian: Kajian[] } {
  return { kajian: sql.exec<KajianRow>('SELECT id, title, speaker, date, time, place, media_id FROM mizwala_kajian ORDER BY date DESC, time DESC, id DESC LIMIT 500').toArray().map(kajianOf) }
}

function posterProblem(sql: SqlStorage, input: KajianInput): Failure | null {
  if (!input.mediaId) return null
  const media = sql.exec<{ kind: string; ready: number }>('SELECT kind, ready FROM mizwala_media WHERE id = ?', input.mediaId).toArray()[0]
  return media?.ready && media.kind === 'image' ? null : { error: 'Poster harus gambar yang sudah selesai diunggah.', status: 400 }
}

export function addKajian(sql: SqlStorage, input: KajianInput): { kajian: Kajian[] } | Failure {
  const problem = posterProblem(sql, input)
  if (problem) return problem
  sql.exec('INSERT INTO mizwala_kajian (title, speaker, date, time, place, media_id) VALUES (?, ?, ?, ?, ?, ?)', input.title, input.speaker, input.date, input.time, input.place, input.mediaId)
  return kajian(sql)
}

export function updateKajian(sql: SqlStorage, id: number, input: KajianInput): { kajian: Kajian[] } | Failure | null {
  const problem = posterProblem(sql, input)
  if (problem) return problem
  const done = sql.exec('UPDATE mizwala_kajian SET title = ?, speaker = ?, date = ?, time = ?, place = ?, media_id = ? WHERE id = ? RETURNING id', input.title, input.speaker, input.date, input.time, input.place, input.mediaId, id).toArray().length
  return done ? kajian(sql) : null
}

export function deleteKajian(sql: SqlStorage, id: number): { kajian: Kajian[] } | null {
  return sql.exec('DELETE FROM mizwala_kajian WHERE id = ? RETURNING id', id).toArray().length ? kajian(sql) : null
}

// Quotes.

export function quotes(sql: SqlStorage): { quotes: Quote[] } {
  return { quotes: sql.exec<Omit<Quote, 'enabled'> & { enabled: number }>('SELECT id, text, source, enabled FROM mizwala_quotes ORDER BY id').toArray().map(row => ({ ...row, enabled: row.enabled === 1 })) }
}

export function addQuote(sql: SqlStorage, input: QuoteInput): { quotes: Quote[] } {
  sql.exec('INSERT INTO mizwala_quotes (text, source, enabled) VALUES (?, ?, ?)', input.text, input.source, input.enabled ? 1 : 0)
  return quotes(sql)
}

export function updateQuote(sql: SqlStorage, id: number, input: QuoteInput): { quotes: Quote[] } | null {
  return sql.exec('UPDATE mizwala_quotes SET text = ?, source = ?, enabled = ? WHERE id = ? RETURNING id', input.text, input.source, input.enabled ? 1 : 0, id).toArray().length ? quotes(sql) : null
}

export function deleteQuote(sql: SqlStorage, id: number): { quotes: Quote[] } | null {
  return sql.exec('DELETE FROM mizwala_quotes WHERE id = ? RETURNING id', id).toArray().length ? quotes(sql) : null
}

/** What screens get. Bounded and independent of the clock, so the snapshot version changes only with the data. */
export function screenInfo(sql: SqlStorage): ScreenInfo {
  const latest = <T>(rows: T[]) => rows.slice(-SCREEN_ROWS)
  return {
    officers: officers(sql).daily,
    friday: latest(officers(sql).friday),
    books: books(sql, SCREEN_LINES).books,
    kajian: kajian(sql).kajian.slice(0, SCREEN_ROWS).reverse(),
    quotes: quotes(sql).quotes.filter(q => q.enabled).map(({ text, source }) => ({ text, source })),
    ...screenSeasonal(sql),
  }
}
