// The office's cars (docs/armada/SPEC.md 9). Runs only inside the Durable Object; the routes let admins in.
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { conflict, missing, type Car, type CarInput, type Failure } from './contract'

export type CarRow = { id: number; name: string; plate: string; seats: number; fuel: Car['fuel']; features: string; notes: string; available: number }
export const CAR_COLUMNS = 'id, name, plate, seats, fuel, features, notes, available'
export const toCar = (row: CarRow): Car => ({ ...row, features: JSON.parse(row.features) as Car['features'], available: row.available === 1 })

export const noCar = () => missing('Mobil tidak ditemukan.')

const CAR_LIST: ListSpec = {
  search: "(name || ' ' || plate || ' ' || replace(plate, ' ', ''))",
  sort: { name: 'name COLLATE NOCASE', plate: 'plate', seats: 'seats', available: 'available' },
  defaultSort: 'name',
  facets: { available: { column: 'available', values: { yes: 1, no: 0 } } },
}

export function listCars(sql: SqlStorage, search: string): ListPage<Car> {
  const page = listPage<CarRow>(sql, 'armada_cars', CAR_COLUMNS, CAR_LIST, parseListQuery(new URLSearchParams(search), CAR_LIST))
  return { items: page.items.map(toCar), total: page.total }
}

export function getCar(sql: SqlStorage, id: number): Car | null {
  const row = sql.exec<CarRow>(`SELECT ${CAR_COLUMNS} FROM armada_cars WHERE id = ?`, id).toArray()[0]
  return row ? toCar(row) : null
}

/** Adds a car when `id` is undefined, changes it otherwise. Its bookings stay as they are (SPEC 8). */
export function saveCar(storage: DurableObjectStorage, input: CarInput, id?: number, now = Date.now()): Car | Failure {
  const { sql } = storage
  return storage.transactionSync(() => {
    if (id !== undefined && !getCar(sql, id)) return noCar()
    if (sql.exec("SELECT 1 FROM armada_cars WHERE replace(plate, ' ', '') = replace(?, ' ', '') AND id IS NOT ?", input.plate, id ?? null).toArray().length) return conflict('Nomor polisi sudah dipakai mobil lain.')
    const values = [input.name, input.plate, input.seats, input.fuel, JSON.stringify(input.features), input.notes, Number(input.available)]
    const row = id === undefined
      ? sql.exec<CarRow>(`INSERT INTO armada_cars (name, plate, seats, fuel, features, notes, available, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${CAR_COLUMNS}`, ...values, new Date(now).toISOString()).one()
      : sql.exec<CarRow>(`UPDATE armada_cars SET name = ?, plate = ?, seats = ?, fuel = ?, features = ?, notes = ?, available = ? WHERE id = ? RETURNING ${CAR_COLUMNS}`, ...values, id).one()
    return toCar(row)
  })
}

export function deleteCar(storage: DurableObjectStorage, id: number): { deleted: true } | Failure {
  const { sql } = storage
  return storage.transactionSync(() => {
    if (!getCar(sql, id)) return noCar()
    if (sql.exec('SELECT 1 FROM armada_bookings WHERE car_id = ? LIMIT 1', id).toArray().length) return conflict('Mobil ini punya riwayat pesanan. Tandai tidak tersedia saja.')
    sql.exec('DELETE FROM armada_cars WHERE id = ?', id)
    return { deleted: true }
  })
}
