import { parseNewOutlet, parseOutletEdit, parseReceiptEdit, type OutletDetail, type RestoError } from './contract'
import { writeAudit } from './audit'
import { outletHasBills, outletHasUnfinishedWork } from './blockers'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type OutletRow = Omit<OutletDetail, 'active'> & { active: number }

const COLUMNS = 'id, code, name, address, timezone, active, receipt_header AS receiptHeader, receipt_footer AS receiptFooter'
const outlet = (row: OutletRow): OutletDetail => ({ ...row, active: row.active === 1 })

export function listOutlets(sql: SqlStorage, userId: number, companyId: number): { outlets: OutletDetail[] } | RestoError {
  const scope = authorize(sql, userId, { companyId }, 'company_admin')
  if ('error' in scope) return scope
  return { outlets: sql.exec<OutletRow>(`SELECT ${COLUMNS} FROM resto_outlets WHERE company_id = ? ORDER BY id`, companyId).toArray().map(outlet) }
}

export function createOutlet(storage: Storage, userId: number, companyId: number, value: unknown): { outlet: OutletDetail } | RestoError {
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

/** One outlet with its receipt identity, for every role that works there. */
export function getOutlet(sql: SqlStorage, userId: number, outletId: number): { outlet: OutletDetail } | RestoError {
  const scope = authorize(sql, userId, { outletId })
  if ('error' in scope) return scope
  return { outlet: outlet(sql.exec<OutletRow>(`SELECT ${COLUMNS} FROM resto_outlets WHERE id = ?`, outletId).one()) }
}

/**
 * Company admin edits of name, address, timezone, and archived state. The code never changes. The timezone is
 * locked once the outlet has a bill; an outlet with unfinished work cannot be archived. Checks run before any write.
 */
export function updateOutlet(storage: Storage, userId: number, companyId: number, outletId: number, value: unknown): { outlet: OutletDetail } | RestoError {
  const input = parseOutletEdit(value)
  if (!input) return { error: 'Perubahan outlet tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    const current = sql.exec<OutletRow>(`SELECT ${COLUMNS} FROM resto_outlets WHERE id = ? AND company_id = ?`, outletId, companyId).toArray()[0]
    if (!current) return notFound
    const zoneChanged = input.timezone !== undefined && input.timezone !== current.timezone
    if (zoneChanged && outletHasBills(sql, outletId)) return { error: 'Zona waktu tidak dapat diubah karena outlet sudah punya bill.', status: 409 }
    const archiving = input.active === false && current.active === 1
    if (archiving && outletHasUnfinishedWork(sql, outletId)) return { error: 'Outlet masih punya bill atau pesanan yang belum selesai.', status: 409 }
    const detailsChanged = (input.name !== undefined && input.name !== current.name) || (input.address !== undefined && input.address !== current.address)
    const updated = sql.exec<OutletRow>(`UPDATE resto_outlets SET name = ?, address = ?, timezone = ?, active = ? WHERE id = ? RETURNING ${COLUMNS}`,
      input.name ?? current.name, input.address ?? current.address, input.timezone ?? current.timezone, input.active === undefined ? current.active : input.active ? 1 : 0, outletId).one()
    const audit = (action: string, detail?: string) => writeAudit(sql, { companyId, outletId, actorUserId: userId, entity: 'outlet', entityId: String(outletId), action, detail })
    if (detailsChanged) audit('outlet.update')
    if (zoneChanged) audit('outlet.timezone', `${current.timezone} → ${updated.timezone}`)
    if (input.active !== undefined && (input.active ? 1 : 0) !== current.active) audit(input.active ? 'outlet.restore' : 'outlet.archive')
    return { outlet: outlet(updated) }
  })
}

/** Receipt header and footer, set by a supervisor of the outlet or a company admin. */
export function updateReceipt(storage: Storage, userId: number, outletId: number, value: unknown): { outlet: OutletDetail } | RestoError {
  const input = parseReceiptEdit(value)
  if (!input) return { error: 'Teks struk tidak valid (maksimal 300 karakter per bagian).', status: 400 }
  return storage.transactionSync(() => {
    const scope = authorize(storage.sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const updated = storage.sql.exec<OutletRow>(`UPDATE resto_outlets SET receipt_header = coalesce(?, receipt_header), receipt_footer = coalesce(?, receipt_footer) WHERE id = ? RETURNING ${COLUMNS}`,
      input.header ?? null, input.footer ?? null, outletId).one()
    writeAudit(storage.sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'outlet', entityId: String(outletId), action: 'outlet.receipt' })
    return { outlet: outlet(updated) }
  })
}
