import { parseNewOutlet, parseOutletEdit, type Outlet, type RestoError } from './contract'
import { writeAudit } from './audit'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type OutletRow = Omit<Outlet, 'active'> & { active: number }

const COLUMNS = 'id, code, name, address, timezone, active'
const outlet = (row: OutletRow): Outlet => ({ ...row, active: row.active === 1 })

export function listOutlets(sql: SqlStorage, userId: number, companyId: number): { outlets: Outlet[] } | RestoError {
  const scope = authorize(sql, userId, { companyId }, 'company_admin')
  if ('error' in scope) return scope
  return { outlets: sql.exec<OutletRow>(`SELECT ${COLUMNS} FROM resto_outlets WHERE company_id = ? ORDER BY id`, companyId).toArray().map(outlet) }
}

export function createOutlet(storage: Storage, userId: number, companyId: number, value: unknown): { outlet: Outlet } | RestoError {
  const input = parseNewOutlet(value)
  if (!input) return { error: 'Isi kode (2–8 huruf besar atau angka), nama, dan alamat outlet yang valid.', status: 400 }
  return storage.transactionSync(() => {
    const scope = authorize(storage.sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    if (storage.sql.exec('SELECT 1 FROM resto_outlets WHERE company_id = ? AND code = ?', companyId, input.code).toArray().length) return { error: 'Kode outlet sudah dipakai.', status: 409 }
    const created = storage.sql.exec<OutletRow>(`INSERT INTO resto_outlets (company_id, code, name, address) VALUES (?, ?, ?, ?) RETURNING ${COLUMNS}`, companyId, input.code, input.name, input.address).one()
    writeAudit(storage.sql, { companyId, outletId: created.id, actorUserId: userId, entity: 'outlet', entityId: String(created.id), action: 'outlet.create' })
    return { outlet: outlet(created) }
  })
}

/** Name and address only. Code is fixed; timezone and archiving arrive with outlet setup (step 3). */
export function updateOutlet(storage: Storage, userId: number, companyId: number, outletId: number, value: unknown): { outlet: Outlet } | RestoError {
  const input = parseOutletEdit(value)
  if (!input) return { error: 'Perubahan outlet tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const scope = authorize(storage.sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    const current = storage.sql.exec<OutletRow>(`SELECT ${COLUMNS} FROM resto_outlets WHERE id = ? AND company_id = ?`, outletId, companyId).toArray()[0]
    if (!current) return notFound
    const updated = storage.sql.exec<OutletRow>(`UPDATE resto_outlets SET name = ?, address = ? WHERE id = ? RETURNING ${COLUMNS}`, input.name ?? current.name, input.address ?? current.address, outletId).one()
    writeAudit(storage.sql, { companyId, outletId, actorUserId: userId, entity: 'outlet', entityId: String(outletId), action: 'outlet.update' })
    return { outlet: outlet(updated) }
  })
}
