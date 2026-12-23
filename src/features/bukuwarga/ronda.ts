import { changing, seeing } from './access'
import {
  ATTENDANCE_LABEL, WRONG_NIGHT, asRecord, dateValue, invalid, isError, nextNight, notFound, parseId, text, weekdayOf,
  type AppError, type Attendance, type RondaGroup, type RondaMember, type RondaNight, type RondaRecap,
} from './contract'
import { today } from './time'

// Night watch (SPEC 8.4). A group or member with attendance is only marked removed, so the recap stays right.

const groups = (sql: SqlStorage) => sql.exec<{ id: number; name: string; weekday: number }>('SELECT id, name, weekday FROM bukuwarga_ronda_groups WHERE removed_at IS NULL').toArray()
const groupOf = (sql: SqlStorage, id: number) => groups(sql).find(row => row.id === id)
const members = (sql: SqlStorage) => sql.exec<RondaMember & { groupId: number }>(
  'SELECT m.id, m.group_id AS groupId, m.house_id AS houseId, h.number AS houseNumber, m.person_name AS personName, h.phone FROM bukuwarga_ronda_members m JOIN bukuwarga_houses h ON h.id = m.house_id WHERE m.removed_at IS NULL ORDER BY m.id').toArray()

/** The groups, nearest night first. */
export function groupsOf(sql: SqlStorage): RondaGroup[] {
  const now = today(sql), all = members(sql)
  return groups(sql).map(group => ({ ...group, next: nextNight(group.weekday, now), members: all.filter(row => row.groupId === group.id).map(({ groupId: _, ...row }) => row) }))
    .sort((a, b) => a.next.localeCompare(b.next) || a.name.localeCompare(b.name))
}
export function listRonda(sql: SqlStorage, userId: number): { groups: RondaGroup[] } | AppError {
  const actor = seeing(sql, userId, 'ronda')
  return isError(actor) ? actor : { groups: groupsOf(sql) }
}
/** A house's own nights: no other names. */
export function houseRonda(sql: SqlStorage, house: number) {
  const now = today(sql)
  return sql.exec<{ group: string; weekday: number; personName: string }>(
    'SELECT g.name AS "group", g.weekday, m.person_name AS personName FROM bukuwarga_ronda_members m JOIN bukuwarga_ronda_groups g ON g.id = m.group_id WHERE m.house_id = ? AND m.removed_at IS NULL AND g.removed_at IS NULL', house).toArray()
    .map(row => ({ ...row, next: nextNight(row.weekday, now) })).sort((a, b) => a.next.localeCompare(b.next))
}

/** Removes members, keeping the ones a recap counts. */
function removeMember(sql: SqlStorage, id: number) {
  if (sql.exec('SELECT 1 FROM bukuwarga_ronda_attendance WHERE member_id = ? LIMIT 1', id).toArray().length) sql.exec('UPDATE bukuwarga_ronda_members SET removed_at = ? WHERE id = ?', today(sql), id)
  else sql.exec('DELETE FROM bukuwarga_ronda_members WHERE id = ?', id)
}
/** `{ name, weekday, members: [{ id?, houseId, personName }] }`; adds a group without `id`. */
export function saveGroup(sql: SqlStorage, userId: number, value: unknown, id = 0): { id: number } | AppError {
  const actor = changing(sql, userId, 'ronda', 'ronda')
  if (isError(actor)) return actor
  const input = asRecord(value), name = text(input.name, 60), weekday = Number(input.weekday), old = members(sql).filter(row => row.groupId === id)
  if (id && !groupOf(sql, id)) return notFound('Kelompok')
  if (!name) return invalid('Isi nama kelompok, paling banyak 60 karakter.')
  if (typeof input.weekday !== 'number' || !Number.isInteger(weekday) || weekday < 0 || weekday > 6) return invalid('Pilih hari.')
  if (!Array.isArray(input.members) || input.members.length > 100) return invalid('Anggota paling banyak 100 orang.')
  const wanted: { id: number | null; houseId: number; personName: string }[] = []
  for (const item of input.members) {
    const row = asRecord(item), houseId = parseId(row.houseId), personName = text(row.personName, 100), known = row.id === undefined || row.id === null ? null : old.find(member => member.id === row.id)
    if (known === undefined) return notFound('Anggota')
    if (!personName) return invalid('Isi nama setiap anggota.')
    if (!houseId || !sql.exec('SELECT 1 FROM bukuwarga_houses WHERE id = ?', houseId).toArray().length) return invalid('Pilih rumah setiap anggota.')
    wanted.push({ id: known?.id ?? null, houseId, personName })
  }
  if (id) sql.exec('UPDATE bukuwarga_ronda_groups SET name = ?, weekday = ? WHERE id = ?', name, weekday, id)
  const group = id || sql.exec<{ id: number }>('INSERT INTO bukuwarga_ronda_groups (name, weekday) VALUES (?, ?) RETURNING id', name, weekday).one().id
  // Someone of another house is another member: past nights stay with the house that stood them.
  const kept = new Set<number>()
  for (const row of wanted) {
    const before = old.find(member => member.id === row.id && member.houseId === row.houseId && !kept.has(member.id))
    if (before) { kept.add(before.id); if (before.personName !== row.personName) sql.exec('UPDATE bukuwarga_ronda_members SET person_name = ? WHERE id = ?', row.personName, before.id) }
    else sql.exec('INSERT INTO bukuwarga_ronda_members (group_id, house_id, person_name) VALUES (?, ?, ?)', group, row.houseId, row.personName)
  }
  for (const member of old) if (!kept.has(member.id)) removeMember(sql, member.id)
  return { id: group }
}
export function deleteGroup(sql: SqlStorage, userId: number, id: number): { deleted: true } | AppError {
  const actor = changing(sql, userId, 'ronda', 'ronda')
  if (isError(actor)) return actor
  if (!groupOf(sql, id)) return notFound('Kelompok')
  for (const member of members(sql)) if (member.groupId === id) removeMember(sql, member.id)
  if (sql.exec('SELECT 1 FROM bukuwarga_ronda_members WHERE group_id = ? LIMIT 1', id).toArray().length) sql.exec('UPDATE bukuwarga_ronda_groups SET removed_at = ? WHERE id = ?', today(sql), id)
  else sql.exec('DELETE FROM bukuwarga_ronda_groups WHERE id = ?', id)
  return { deleted: true }
}

/** What was recorded for a group on one night. */
export function night(sql: SqlStorage, userId: number, id: number, value: string): { items: RondaNight[] } | AppError {
  const actor = seeing(sql, userId, 'ronda'), date = dateValue(value)
  if (isError(actor)) return actor
  if (!groupOf(sql, id)) return notFound('Kelompok')
  if (!date) return invalid('Isi tanggal.')
  return { items: sql.exec<RondaNight>('SELECT a.member_id AS memberId, a.status, a.note FROM bukuwarga_ronda_attendance a JOIN bukuwarga_ronda_members m ON m.id = a.member_id WHERE a.date = ? AND m.group_id = ?', date, id).toArray() }
}
/** `{ date, items: [{ memberId, status, note? }] }`; a `status` of null takes the record away. One status per member and night. */
export function attend(sql: SqlStorage, userId: number, id: number, value: unknown): { saved: number } | AppError {
  const actor = changing(sql, userId, 'ronda', 'ronda')
  if (isError(actor)) return actor
  const group = groupOf(sql, id), input = asRecord(value), date = dateValue(input.date)
  if (!group) return notFound('Kelompok')
  if (!date) return invalid('Isi tanggal.')
  if (weekdayOf(date) !== group.weekday || date > today(sql)) return invalid(WRONG_NIGHT)
  if (!Array.isArray(input.items) || input.items.length > 100) return invalid('Kehadiran tidak valid.')
  const own = new Set(members(sql).filter(row => row.groupId === id).map(row => row.id)), rows: { memberId: number; status: Attendance | null; note: string }[] = []
  for (const item of input.items) {
    const row = asRecord(item), note = text(row.note, 200, true)
    if (typeof row.memberId !== 'number' || !own.has(row.memberId)) return notFound('Anggota')
    if (row.status !== null && !(typeof row.status === 'string' && Object.hasOwn(ATTENDANCE_LABEL, row.status))) return invalid('Pilih hadir, izin, atau alpa.')
    if (note === null) return invalid('Catatan paling banyak 200 karakter.')
    rows.push({ memberId: row.memberId, status: row.status as Attendance | null, note })
  }
  for (const row of rows) {
    if (row.status) sql.exec('INSERT INTO bukuwarga_ronda_attendance (date, member_id, status, note) VALUES (?, ?, ?, ?) ON CONFLICT(date, member_id) DO UPDATE SET status = excluded.status, note = excluded.note', date, row.memberId, row.status, row.note)
    else sql.exec('DELETE FROM bukuwarga_ronda_attendance WHERE date = ? AND member_id = ?', date, row.memberId)
  }
  return { saved: rows.length }
}

/** Nights per house from one date to another, at most a year apart. */
export function recap(sql: SqlStorage, userId: number, start: string, end: string): { items: RondaRecap[] } | AppError {
  const actor = seeing(sql, userId, 'ronda'), from = dateValue(start), to = dateValue(end)
  if (isError(actor)) return actor
  if (!from || !to || to < from || Date.parse(to) - Date.parse(from) > 366 * 86_400_000) return invalid('Pilih periode paling lama satu tahun.')
  return { items: sql.exec<RondaRecap>(
    `SELECT h.id AS houseId, h.number AS houseNumber, h.head_name AS headName, sum(a.status = 'hadir') AS hadir, sum(a.status = 'izin') AS izin, sum(a.status = 'alpa') AS alpa
      FROM bukuwarga_ronda_attendance a JOIN bukuwarga_ronda_members m ON m.id = a.member_id JOIN bukuwarga_houses h ON h.id = m.house_id
      WHERE a.date BETWEEN ? AND ? GROUP BY h.id ORDER BY alpa DESC, h.number`, from, to).toArray() }
}
