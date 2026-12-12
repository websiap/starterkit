// Ramadhan nights and qurban animals (docs/mizwala/SPEC.md, "Content"). Runs only inside the Durable Object.
import type { QurbanInput, QurbanList, Ramadhan } from './contract'
import { parseRamadhanCsv } from './lib/officers-csv'
import { generateNights, QURBAN_MAX, type QurbanAnimal, type QurbanKind, type RamadhanNames, type RamadhanNight } from './lib/seasonal'

type Failure = { error: string; status: 400 | 409 }

// Ramadhan.

export function ramadhan(sql: SqlStorage): Ramadhan {
  return { nights: sql.exec<RamadhanNight>('SELECT night, date, imam, bilal, kultum, takjil FROM mizwala_ramadhan_nights ORDER BY night').toArray() }
}

/** Makes the 30 nights from `start`, keeping each night number's names. Replaces every night there was. */
export function generateRamadhan(sql: SqlStorage, start: string): Ramadhan {
  const nights = generateNights(start, ramadhan(sql).nights)
  sql.exec('DELETE FROM mizwala_ramadhan_nights')
  for (const n of nights) {
    sql.exec('INSERT INTO mizwala_ramadhan_nights (night, date, imam, bilal, kultum, takjil) VALUES (?, ?, ?, ?, ?, ?)', n.night, n.date, n.imam, n.bilal, n.kultum, n.takjil)
  }
  return ramadhan(sql)
}

const putNames = (sql: SqlStorage, n: RamadhanNames) =>
  sql.exec('UPDATE mizwala_ramadhan_nights SET imam = ?, bilal = ?, kultum = ?, takjil = ? WHERE night = ?', n.imam, n.bilal, n.kultum, n.takjil, n.night)

/** Saves the names of the listed nights; refused when a night has not been made. */
export function saveRamadhanNames(sql: SqlStorage, rows: RamadhanNames[]): Ramadhan | Failure {
  const made = new Set(ramadhan(sql).nights.map(n => n.night))
  if (rows.some(row => !made.has(row.night))) return { error: 'Buat 30 malam dulu.', status: 409 }
  rows.forEach(row => putNames(sql, row))
  return ramadhan(sql)
}

/** Names per night number from a spreadsheet; all or nothing. */
export function importRamadhan(sql: SqlStorage, csv: string): { imported: number } | { errors: string[] } {
  const { rows, errors } = parseRamadhanCsv(csv, ramadhan(sql).nights.map(n => n.night))
  if (errors.length) return { errors }
  rows.forEach(row => putNames(sql, row))
  return { imported: rows.length }
}

export function clearRamadhan(sql: SqlStorage): Ramadhan {
  sql.exec('DELETE FROM mizwala_ramadhan_nights')
  return ramadhan(sql)
}

// Qurban.

type QurbanRow = { id: number; kind: QurbanKind; label: string; shares: string }

export function qurban(sql: SqlStorage): QurbanList {
  return {
    animals: sql.exec<QurbanRow>(`SELECT id, kind, label, shares FROM mizwala_qurban
      ORDER BY CASE kind WHEN 'group' THEN 0 WHEN 'cow' THEN 1 ELSE 2 END, position, id`).toArray()
      .map(row => ({ ...row, shares: JSON.parse(row.shares) as QurbanAnimal['shares'] })),
  }
}

export function addQurban(sql: SqlStorage, input: QurbanInput): QurbanList | Failure {
  if (sql.exec<{ n: number }>('SELECT count(*) AS n FROM mizwala_qurban').one().n >= QURBAN_MAX) return { error: `Paling banyak ${QURBAN_MAX} hewan.`, status: 409 }
  sql.exec('INSERT INTO mizwala_qurban (kind, label, shares, position) VALUES (?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM mizwala_qurban))', input.kind, input.label, JSON.stringify(input.shares))
  return qurban(sql)
}

export function updateQurban(sql: SqlStorage, id: number, input: QurbanInput): QurbanList | null {
  return sql.exec('UPDATE mizwala_qurban SET kind = ?, label = ?, shares = ? WHERE id = ? RETURNING id', input.kind, input.label, JSON.stringify(input.shares), id).toArray().length ? qurban(sql) : null
}

export function deleteQurban(sql: SqlStorage, id: number): QurbanList | null {
  return sql.exec('DELETE FROM mizwala_qurban WHERE id = ? RETURNING id', id).toArray().length ? qurban(sql) : null
}

/** What screens get: every night (at most 30) and every animal (at most 200). */
export function screenSeasonal(sql: SqlStorage): { nights: RamadhanNight[]; qurban: QurbanAnimal[] } {
  return { nights: ramadhan(sql).nights, qurban: qurban(sql).animals }
}
