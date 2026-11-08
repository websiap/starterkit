import type { Failure } from '@/features/common/contract'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { Location, LocationInput } from './contract'

// Runs inside the AbsensiDb Durable Object.

const COLUMNS = 'id, name, latitude, longitude, radius_m, created_at, (SELECT count(*) FROM employee_locations WHERE location_id = locations.id) AS employee_count'
const LOCATION_LIST: ListSpec = {
  search: 'name',
  sort: { name: 'name COLLATE NOCASE', radius_m: 'radius_m', employee_count: 'employee_count', created_at: 'created_at' },
  defaultSort: 'name',
  facets: {},
}
const missing: Failure = { error: 'Lokasi tidak ditemukan.', status: 404 }

export function listLocations(sql: SqlStorage, search: string): ListPage<Location> {
  return listPage<Location>(sql, 'locations', COLUMNS, LOCATION_LIST, parseListQuery(new URLSearchParams(search), LOCATION_LIST))
}

function getLocation(sql: SqlStorage, id: number): Location | null {
  return sql.exec<Location>(`SELECT ${COLUMNS} FROM locations WHERE id = ?`, id).toArray()[0] ?? null
}

/** Creates a location when `id` is undefined; otherwise updates it. */
export function saveLocation(sql: SqlStorage, input: LocationInput, id?: number): Location | Failure {
  if (id === undefined) {
    const created = sql.exec<{ id: number }>('INSERT INTO locations (name, latitude, longitude, radius_m) VALUES (?, ?, ?, ?) RETURNING id', input.name, input.latitude, input.longitude, input.radius_m).one()
    return getLocation(sql, created.id)!
  }
  const updated = sql.exec('UPDATE locations SET name = ?, latitude = ?, longitude = ?, radius_m = ? WHERE id = ? RETURNING id', input.name, input.latitude, input.longitude, input.radius_m, id).toArray()
  return updated.length ? getLocation(sql, id)! : missing
}

/** Deleting a location also removes its employee assignments (foreign key cascade). */
export function deleteLocation(sql: SqlStorage, id: number): { deleted: true } | Failure {
  return sql.exec('DELETE FROM locations WHERE id = ? RETURNING id', id).toArray().length ? { deleted: true } : missing
}
