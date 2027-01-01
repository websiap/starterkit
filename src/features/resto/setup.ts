import {
  parseId, parseNewStation, parseNewTable, parseStationEdit, parseStationIds, parseTableEdit,
  type RestoError, type StaffAssignment, type Station, type Table,
} from './contract'
import { writeAudit } from './audit'
import { stationHasUnfinishedWork, tableHasUnfinishedWork } from './blockers'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// Outlet setup: kitchen stations, tables, and which stations each kitchen staff member works at. Supervisors of the
// outlet and company admins write; every function authorizes against the outlet in the URL first, and every id in
// the body is looked up inside that outlet, so ids of another outlet or company behave like unknown ids (404).

const conflict = (error: string): RestoError => ({ error, status: 409 })

// ---- Stations ----

type StationRow = { id: number; name: string; active: number }
const station = (row: StationRow): Station => ({ id: row.id, name: row.name, active: row.active === 1 })

export function listStations(sql: SqlStorage, userId: number, outletId: number): { stations: Station[] } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'supervisor')
  if ('error' in scope) return scope
  return { stations: sql.exec<StationRow>('SELECT id, name, active FROM resto_stations WHERE outlet_id = ? ORDER BY name', outletId).toArray().map(station) }
}

export function createStation(storage: Storage, userId: number, outletId: number, value: unknown): { station: Station } | RestoError {
  const input = parseNewStation(value)
  if (!input) return { error: 'Nama stasiun wajib diisi (maksimal 50 karakter).', status: 400 }
  return storage.transactionSync(() => {
    const scope = authorize(storage.sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    if (storage.sql.exec('SELECT 1 FROM resto_stations WHERE outlet_id = ? AND name = ?', outletId, input.name).toArray().length) return conflict('Nama stasiun sudah dipakai di outlet ini.')
    const created = storage.sql.exec<StationRow>('INSERT INTO resto_stations (outlet_id, name) VALUES (?, ?) RETURNING id, name, active', outletId, input.name).one()
    writeAudit(storage.sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'station', entityId: String(created.id), action: 'station.create', detail: input.name })
    return { station: station(created) }
  })
}

export function updateStation(storage: Storage, userId: number, outletId: number, stationId: number, value: unknown): { station: Station } | RestoError {
  const input = parseStationEdit(value)
  if (!input) return { error: 'Perubahan stasiun tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const current = sql.exec<StationRow>('SELECT id, name, active FROM resto_stations WHERE id = ? AND outlet_id = ?', stationId, outletId).toArray()[0]
    if (!current) return notFound
    const name = input.name ?? current.name
    if (name.toLowerCase() !== current.name.toLowerCase() && sql.exec('SELECT 1 FROM resto_stations WHERE outlet_id = ? AND name = ? AND id <> ?', outletId, name, stationId).toArray().length) return conflict('Nama stasiun sudah dipakai di outlet ini.')
    const active = input.active === undefined ? current.active : input.active ? 1 : 0
    if (active === 0 && current.active === 1 && stationHasUnfinishedWork(sql, outletId, stationId)) return conflict('Stasiun masih punya pesanan yang belum selesai.')
    if (active === 0 && current.active === 1 && sql.exec('SELECT 1 FROM resto_menu_items WHERE station_id = ? AND published = 1', stationId).toArray().length) return conflict('Stasiun masih dipakai menu yang terbit. Pindahkan atau tarik menunya dulu.')
    const updated = sql.exec<StationRow>('UPDATE resto_stations SET name = ?, active = ? WHERE id = ? RETURNING id, name, active', name, active, stationId).one()
    const audit = (action: string, detail?: string) => writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'station', entityId: String(stationId), action, detail })
    if (name !== current.name) audit('station.update', `${current.name} → ${name}`)
    if (active !== current.active) audit(active ? 'station.restore' : 'station.archive')
    return { station: station(updated) }
  })
}

// ---- Tables ----

type TableRow = { id: number; label: string; area: string; capacity: number | null; active: number }
const table = (row: TableRow): Table => ({ ...row, active: row.active === 1 })
const TABLE_COLUMNS = 'id, label, area, capacity, active'

/** Cashiers and waiters read the table list too; only supervisors and admins change it. */
export function listTables(sql: SqlStorage, userId: number, outletId: number): { tables: Table[] } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier', 'waiter')
  if ('error' in scope) return scope
  return { tables: sql.exec<TableRow>(`SELECT ${TABLE_COLUMNS} FROM resto_tables WHERE outlet_id = ? ORDER BY label`, outletId).toArray().map(table) }
}

export function createTable(storage: Storage, userId: number, outletId: number, value: unknown): { table: Table } | RestoError {
  const input = parseNewTable(value)
  if (!input) return { error: 'Label meja wajib diisi (maksimal 20 karakter); kapasitas 1–500 bila diisi.', status: 400 }
  return storage.transactionSync(() => {
    const scope = authorize(storage.sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    if (storage.sql.exec('SELECT 1 FROM resto_tables WHERE outlet_id = ? AND label = ?', outletId, input.label).toArray().length) return conflict('Label meja sudah dipakai di outlet ini.')
    const created = storage.sql.exec<TableRow>(`INSERT INTO resto_tables (outlet_id, label, area, capacity) VALUES (?, ?, ?, ?) RETURNING ${TABLE_COLUMNS}`, outletId, input.label, input.area, input.capacity).one()
    writeAudit(storage.sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'table', entityId: String(created.id), action: 'table.create', detail: input.label })
    return { table: table(created) }
  })
}

export function updateTable(storage: Storage, userId: number, outletId: number, tableId: number, value: unknown): { table: Table } | RestoError {
  const input = parseTableEdit(value)
  if (!input) return { error: 'Perubahan meja tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const current = sql.exec<TableRow>(`SELECT ${TABLE_COLUMNS} FROM resto_tables WHERE id = ? AND outlet_id = ?`, tableId, outletId).toArray()[0]
    if (!current) return notFound
    const label = input.label ?? current.label
    if (label.toLowerCase() !== current.label.toLowerCase() && sql.exec('SELECT 1 FROM resto_tables WHERE outlet_id = ? AND label = ? AND id <> ?', outletId, label, tableId).toArray().length) return conflict('Label meja sudah dipakai di outlet ini.')
    const active = input.active === undefined ? current.active : input.active ? 1 : 0
    if (active === 0 && current.active === 1 && tableHasUnfinishedWork(sql, tableId)) return conflict('Meja masih dipakai pesanan yang belum selesai.')
    const updated = sql.exec<TableRow>(`UPDATE resto_tables SET label = ?, area = ?, capacity = ?, active = ? WHERE id = ? RETURNING ${TABLE_COLUMNS}`,
      label, input.area ?? current.area, input.capacity === undefined ? current.capacity : input.capacity, active, tableId).one()
    const audit = (action: string, detail?: string) => writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'table', entityId: String(tableId), action, detail })
    if (label !== current.label || updated.area !== current.area || updated.capacity !== current.capacity) audit('table.update', label !== current.label ? `${current.label} → ${label}` : current.label)
    if (active !== current.active) audit(active ? 'table.restore' : 'table.archive', label)
    return { table: table(updated) }
  })
}

// ---- Kitchen staff and their stations ----

type StaffRow = { user_id: number; username: string; display_name: string; role: StaffAssignment['role']; active: number }

function staffOf(sql: SqlStorage, outletId: number, userId?: number): StaffAssignment[] {
  const rows = sql.exec<StaffRow>(`SELECT s.user_id, u.username, u.display_name, s.role, (m.active = 1 AND u.active = 1) AS active
      FROM resto_outlet_staff s
      JOIN users u ON u.id = s.user_id
      JOIN resto_members m ON m.company_id = s.company_id AND m.user_id = s.user_id
      WHERE s.outlet_id = ?1 AND (?2 IS NULL OR s.user_id = ?2) ORDER BY u.username`, outletId, userId ?? null).toArray()
  const links = sql.exec<{ user_id: number; station_id: number }>('SELECT user_id, station_id FROM resto_station_staff WHERE outlet_id = ? ORDER BY station_id', outletId).toArray()
  return rows.map(row => ({ userId: row.user_id, username: row.username, ...(row.display_name ? { displayName: row.display_name } : {}), role: row.role, active: row.active === 1, stationIds: links.filter(l => l.user_id === row.user_id).map(l => l.station_id) }))
}

export function listStaff(sql: SqlStorage, userId: number, outletId: number): { staff: StaffAssignment[] } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'supervisor')
  if ('error' in scope) return scope
  return { staff: staffOf(sql, outletId) }
}

/** Removes every station assignment of `userId` at the outlet, auditing each. Called when the user stops being kitchen staff there. */
export function clearStationAssignments(sql: SqlStorage, companyId: number, outletId: number, actorUserId: number, userId: number) {
  const links = sql.exec<{ station_id: number }>('SELECT station_id FROM resto_station_staff WHERE outlet_id = ? AND user_id = ? ORDER BY station_id', outletId, userId).toArray()
  for (const { station_id } of links) {
    sql.exec('DELETE FROM resto_station_staff WHERE station_id = ? AND user_id = ?', station_id, userId)
    writeAudit(sql, { companyId, outletId, actorUserId, entity: 'station_assignment', entityId: `${station_id}:${userId}`, action: 'unassign' })
  }
}

/** Replaces the stations a kitchen staff member works at with exactly `stationIds`, all of this outlet. */
export function setStationAssignments(storage: Storage, userId: number, outletId: number, staffUserId: number, value: unknown): { staff: StaffAssignment } | RestoError {
  const wanted = parseStationIds(value)
  const staffId = parseId(staffUserId)
  if (!wanted || staffId === null) return { error: 'Daftar stasiun tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const target = staffOf(sql, outletId, staffId)[0]
    if (!target) return notFound
    if (target.role !== 'kitchen') return conflict('Hanya staf dapur yang bisa ditugaskan ke stasiun.')
    for (const id of wanted) if (!sql.exec('SELECT 1 FROM resto_stations WHERE id = ? AND outlet_id = ?', id, outletId).toArray().length) return notFound
    const audit = (stationId: number, action: string) => writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'station_assignment', entityId: `${stationId}:${staffId}`, action })
    for (const id of target.stationIds.filter(id => !wanted.includes(id))) {
      sql.exec('DELETE FROM resto_station_staff WHERE station_id = ? AND user_id = ?', id, staffId)
      audit(id, 'unassign')
    }
    for (const id of wanted.filter(id => !target.stationIds.includes(id))) {
      sql.exec('INSERT INTO resto_station_staff (station_id, outlet_id, user_id) VALUES (?, ?, ?)', id, outletId, staffId)
      audit(id, 'assign')
    }
    return { staff: staffOf(sql, outletId, staffId)[0] }
  })
}
