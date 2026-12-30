// Data Sets (`ak_data_sets`, `ak_data_set_rows`): typed columns, CSV/TSV import/export, and DO-cached Dropdown lookup.
// Runs inside the Durable Object (`AlurkerjaDb`); access is enforced here.

import { logActivity } from './activity'
import {
  validateDataSetRow,
  type DataSetColumn,
  type DataSetDetail,
  type DataSetImportIssue,
  type DataSetInput,
  type DataSetRowItem,
  type DataSetSummary,
} from './contract'
import { emitChange } from './realtime'
import { getMembership } from './server'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

type DataSetRow = {
  id: number
  name: string
  description: string
  columns_json: string
  created_by: number | null
  created_at: number
  updated_at: number
  row_count?: number
}

type DataRowRecord = {
  id: number
  data_set_id: number
  data_json: string
  position: number
  created_at: number
  updated_at: number
}

// Per-DO in-memory cache of distinct lookup values per `${dataSetId}:${columnKey}`.
// Keyed by SqlStorage via WeakMap so fresh test databases never leak.
const lookupCache = new WeakMap<SqlStorage, Map<string, string[]>>()

export function invalidateDataSetCache(sql: SqlStorage, dataSetId?: number): void {
  if (dataSetId === undefined) {
    lookupCache.delete(sql)
    return
  }
  const map = lookupCache.get(sql)
  if (!map) return
  const prefix = `${dataSetId}:`
  for (const key of map.keys()) {
    if (key.startsWith(prefix)) map.delete(key)
  }
}

function parseColumns(raw: string): DataSetColumn[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as DataSetColumn[]) : []
  } catch {
    return []
  }
}

function parseRowData(raw: string): Record<string, string | number | null> {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, string | number | null>)
      : {}
  } catch {
    return {}
  }
}

function mapSummary(row: DataSetRow): DataSetSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    columns: parseColumns(row.columns_json),
    rowCount: row.row_count ?? 0,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function queryDataSetRow(sql: SqlStorage, id: number): DataSetRow | null {
  return (
    sql.exec<DataSetRow>(
      `SELECT ds.id, ds.name, ds.description, ds.columns_json, ds.created_by, ds.created_at, ds.updated_at,
              (SELECT COUNT(*) FROM ak_data_set_rows r WHERE r.data_set_id = ds.id) AS row_count
       FROM ak_data_sets ds
       WHERE ds.id = ?`,
      id,
    ).toArray()[0] ?? null
  )
}

/** Resolves distinct non-empty string values for a Data Set column, cached in DO memory. */
export function resolveLookupOptions(sql: SqlStorage, dataSetId: number, columnKey: string): string[] {
  let map = lookupCache.get(sql)
  if (!map) {
    map = new Map()
    lookupCache.set(sql, map)
  }
  const cacheKey = `${dataSetId}:${columnKey}`
  const cached = map.get(cacheKey)
  if (cached) return [...cached]

  const ds = sql.exec<{ columns_json: string }>('SELECT columns_json FROM ak_data_sets WHERE id = ?', dataSetId).toArray()[0]
  if (!ds) return []
  const columns = parseColumns(ds.columns_json)
  if (!columns.some((c) => c.key === columnKey)) return []

  const rows = sql.exec<{ data_json: string }>(
    'SELECT data_json FROM ak_data_set_rows WHERE data_set_id = ? ORDER BY position ASC, id ASC LIMIT 2000',
    dataSetId,
  ).toArray()

  const seen = new Set<string>()
  const values: string[] = []
  for (const row of rows) {
    const data = parseRowData(row.data_json)
    const val = data[columnKey]
    if (val === null || val === undefined) continue
    const str = String(val).trim()
    if (str && !seen.has(str)) {
      seen.add(str)
      values.push(str)
    }
  }
  map.set(cacheKey, values)
  return [...values]
}

export function listDataSets(sql: SqlStorage, actorId: number): Result<{ dataSets: DataSetSummary[]; canManage: boolean }> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }
  }
  const rows = sql.exec<DataSetRow>(
    `SELECT ds.id, ds.name, ds.description, ds.columns_json, ds.created_by, ds.created_at, ds.updated_at,
            COUNT(r.id) AS row_count
     FROM ak_data_sets ds
     LEFT JOIN ak_data_set_rows r ON r.data_set_id = ds.id
     GROUP BY ds.id
     ORDER BY lower(ds.name) ASC, ds.id ASC`,
  ).toArray()

  return {
    ok: true,
    data: {
      dataSets: rows.map(mapSummary),
      canManage: actor.orgRole === 'admin' || actor.orgRole === 'builder',
    },
  }
}

export function getDataSet(
  sql: SqlStorage,
  actorId: number,
  id: number,
  options?: { search?: string; limit?: number },
): Result<DataSetDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }
  }
  const ds = queryDataSetRow(sql, id)
  if (!ds) return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }

  const search = options?.search?.trim().toLowerCase() ?? ''
  const limit = Math.min(Math.max(options?.limit ?? 500, 1), 2000)

  const rowRecords = search
    ? sql.exec<DataRowRecord>(
        `SELECT id, data_set_id, data_json, position, created_at, updated_at
         FROM ak_data_set_rows
         WHERE data_set_id = ? AND search_text LIKE ? ESCAPE '\\'
         ORDER BY position ASC, id ASC
         LIMIT ?`,
        id,
        `%${search.replace(/[\\%_]/g, '\\$&')}%`,
        limit,
      ).toArray()
    : sql.exec<DataRowRecord>(
        `SELECT id, data_set_id, data_json, position, created_at, updated_at
         FROM ak_data_set_rows
         WHERE data_set_id = ?
         ORDER BY position ASC, id ASC
         LIMIT ?`,
        id,
        limit,
      ).toArray()

  const rows: DataSetRowItem[] = rowRecords.map((r) => ({
    id: r.id,
    dataSetId: r.data_set_id,
    data: parseRowData(r.data_json),
    position: r.position,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }))

  return {
    ok: true,
    data: {
      ...mapSummary(ds),
      rows,
      canManage: actor.orgRole === 'admin' || actor.orgRole === 'builder',
    },
  }
}

export function saveDataSet(
  sql: SqlStorage,
  actorId: number,
  input: DataSetInput,
  id?: number,
  now = Date.now(),
): Result<DataSetSummary> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }
  }
  if (actor.orgRole !== 'admin' && actor.orgRole !== 'builder') {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengelola Data Set.' }
  }

  const dup = sql.exec<{ id: number }>(
    'SELECT id FROM ak_data_sets WHERE lower(name) = lower(?) AND id != ?',
    input.name,
    id ?? -1,
  ).toArray()[0]
  if (dup) return { ok: false, status: 400, error: 'Nama Data Set sudah digunakan.' }

  const columnsJson = JSON.stringify(input.columns)

  if (id === undefined) {
    const inserted = sql.exec<{ id: number }>(
      `INSERT INTO ak_data_sets (name, description, columns_json, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       RETURNING id`,
      input.name,
      input.description,
      columnsJson,
      actorId,
      now,
      now,
    ).one()
    logActivity(sql, actorId, 'dataset.created', 'dataset', inserted.id, `Membuat Data Set "${input.name}"`, undefined, now)
    emitChange(sql, { t: 'dataset', dataSetId: inserted.id })
    return { ok: true, data: mapSummary(queryDataSetRow(sql, inserted.id)!) }
  }

  const existing = queryDataSetRow(sql, id)
  if (!existing) return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }

  sql.exec(
    'UPDATE ak_data_sets SET name = ?, description = ?, columns_json = ?, updated_at = ? WHERE id = ?',
    input.name,
    input.description,
    columnsJson,
    now,
    id,
  )
  invalidateDataSetCache(sql, id)
  logActivity(sql, actorId, 'dataset.updated', 'dataset', id, `Memperbarui Data Set "${input.name}"`, undefined, now)
  emitChange(sql, { t: 'dataset', dataSetId: id })
  return { ok: true, data: mapSummary(queryDataSetRow(sql, id)!) }
}

export function deleteDataSet(sql: SqlStorage, actorId: number, id: number, now = Date.now()): Result<{ deleted: true }> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }
  }
  if (actor.orgRole !== 'admin' && actor.orgRole !== 'builder') {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat menghapus Data Set.' }
  }
  const existing = queryDataSetRow(sql, id)
  if (!existing) return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }

  sql.exec('DELETE FROM ak_data_sets WHERE id = ?', id)
  invalidateDataSetCache(sql, id)
  logActivity(sql, actorId, 'dataset.deleted', 'dataset', id, `Menghapus Data Set "${existing.name}"`, undefined, now)
  emitChange(sql, { t: 'dataset', dataSetId: id })
  return { ok: true, data: { deleted: true } }
}

export function saveDataSetRow(
  sql: SqlStorage,
  actorId: number,
  dataSetId: number,
  rawData: Record<string, unknown>,
  rowId?: number,
  now = Date.now(),
): Result<DataSetRowItem> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }
  }
  if (actor.orgRole !== 'admin' && actor.orgRole !== 'builder') {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengubah baris Data Set.' }
  }
  const ds = queryDataSetRow(sql, dataSetId)
  if (!ds) return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }

  const columns = parseColumns(ds.columns_json)
  const checked = validateDataSetRow(columns, rawData, 0)
  if (!checked.ok) {
    return { ok: false, status: 400, error: checked.issues[0]?.message ?? 'Data baris tidak valid.' }
  }

  const dataJson = JSON.stringify(checked.data)
  if (rowId === undefined) {
    const nextPos = sql.exec<{ m: number }>(
      'SELECT COALESCE(MAX(position), 0) + 1 AS m FROM ak_data_set_rows WHERE data_set_id = ?',
      dataSetId,
    ).one().m
    const row = sql.exec<DataRowRecord>(
      `INSERT INTO ak_data_set_rows (data_set_id, data_json, search_text, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       RETURNING id, data_set_id, data_json, position, created_at, updated_at`,
      dataSetId,
      dataJson,
      checked.searchText,
      nextPos,
      now,
      now,
    ).one()
    sql.exec('UPDATE ak_data_sets SET updated_at = ? WHERE id = ?', now, dataSetId)
    invalidateDataSetCache(sql, dataSetId)
    emitChange(sql, { t: 'dataset', dataSetId })
    return {
      ok: true,
      data: {
        id: row.id,
        dataSetId: row.data_set_id,
        data: checked.data,
        position: row.position,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    }
  }

  const existing = sql.exec<DataRowRecord>(
    'SELECT id, data_set_id, data_json, position, created_at, updated_at FROM ak_data_set_rows WHERE id = ? AND data_set_id = ?',
    rowId,
    dataSetId,
  ).toArray()[0]
  if (!existing) return { ok: false, status: 404, error: 'Baris Data Set tidak ditemukan.' }

  const row = sql.exec<DataRowRecord>(
    `UPDATE ak_data_set_rows
     SET data_json = ?, search_text = ?, updated_at = ?
     WHERE id = ? AND data_set_id = ?
     RETURNING id, data_set_id, data_json, position, created_at, updated_at`,
    dataJson,
    checked.searchText,
    now,
    rowId,
    dataSetId,
  ).one()
  sql.exec('UPDATE ak_data_sets SET updated_at = ? WHERE id = ?', now, dataSetId)
  invalidateDataSetCache(sql, dataSetId)
  emitChange(sql, { t: 'dataset', dataSetId })
  return {
    ok: true,
    data: {
      id: row.id,
      dataSetId: row.data_set_id,
      data: checked.data,
      position: row.position,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  }
}

export function deleteDataSetRow(
  sql: SqlStorage,
  actorId: number,
  dataSetId: number,
  rowId: number,
  now = Date.now(),
): Result<{ deleted: true }> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }
  }
  if (actor.orgRole !== 'admin' && actor.orgRole !== 'builder') {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat menghapus baris Data Set.' }
  }
  const existing = sql.exec<{ id: number }>(
    'SELECT id FROM ak_data_set_rows WHERE id = ? AND data_set_id = ?',
    rowId,
    dataSetId,
  ).toArray()[0]
  if (!existing) return { ok: false, status: 404, error: 'Baris Data Set tidak ditemukan.' }

  sql.exec('DELETE FROM ak_data_set_rows WHERE id = ?', rowId)
  sql.exec('UPDATE ak_data_sets SET updated_at = ? WHERE id = ?', now, dataSetId)
  invalidateDataSetCache(sql, dataSetId)
  emitChange(sql, { t: 'dataset', dataSetId })
  return { ok: true, data: { deleted: true } }
}

export function previewDataSetImport(
  sql: SqlStorage,
  actorId: number,
  dataSetId: number,
  records: Record<string, unknown>[],
): Result<{ issues: DataSetImportIssue[] }> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }
  }
  if (actor.orgRole !== 'admin' && actor.orgRole !== 'builder') {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengimpor Data Set.' }
  }
  const ds = queryDataSetRow(sql, dataSetId)
  if (!ds) return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }
  if (records.length > 1000) {
    return { ok: false, status: 400, error: 'Maksimal 1.000 baris sekali impor.' }
  }

  const columns = parseColumns(ds.columns_json)
  const issues: DataSetImportIssue[] = []
  records.forEach((rec, idx) => {
    const res = validateDataSetRow(columns, rec, idx)
    if (!res.ok) issues.push(...res.issues)
  })
  return { ok: true, data: { issues } }
}

export function commitDataSetImport(
  sql: SqlStorage,
  actorId: number,
  dataSetId: number,
  records: Record<string, unknown>[],
  now = Date.now(),
): Result<{ inserted: number }> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }
  }
  if (actor.orgRole !== 'admin' && actor.orgRole !== 'builder') {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengimpor Data Set.' }
  }
  const ds = queryDataSetRow(sql, dataSetId)
  if (!ds) return { ok: false, status: 404, error: 'Data Set tidak ditemukan.' }
  if (!records.length) {
    return { ok: false, status: 400, error: 'Tidak ada baris untuk diimpor.' }
  }
  if (records.length > 1000) {
    return { ok: false, status: 400, error: 'Maksimal 1.000 baris sekali impor.' }
  }

  const columns = parseColumns(ds.columns_json)
  const validated: { dataJson: string; searchText: string }[] = []
  for (let i = 0; i < records.length; i++) {
    const res = validateDataSetRow(columns, records[i]!, i)
    if (!res.ok) {
      return { ok: false, status: 400, error: `Baris ${i + 1}: ${res.issues[0]?.message ?? 'Data tidak valid.'}` }
    }
    validated.push({ dataJson: JSON.stringify(res.data), searchText: res.searchText })
  }

  let pos = sql.exec<{ m: number }>(
    'SELECT COALESCE(MAX(position), 0) AS m FROM ak_data_set_rows WHERE data_set_id = ?',
    dataSetId,
  ).one().m

  for (const item of validated) {
    pos += 1
    sql.exec(
      `INSERT INTO ak_data_set_rows (data_set_id, data_json, search_text, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      dataSetId,
      item.dataJson,
      item.searchText,
      pos,
      now,
      now,
    )
  }

  sql.exec('UPDATE ak_data_sets SET updated_at = ? WHERE id = ?', now, dataSetId)
  invalidateDataSetCache(sql, dataSetId)
  logActivity(
    sql,
    actorId,
    'dataset.imported',
    'dataset',
    dataSetId,
    `Mengimpor ${validated.length} baris ke Data Set "${ds.name}"`,
    { count: validated.length },
    now,
  )
  emitChange(sql, { t: 'dataset', dataSetId })
  return { ok: true, data: { inserted: validated.length } }
}
