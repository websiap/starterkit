import { DEFAULT_FLOW, parseChargesEdit, parseFlowEdit, parseNewOutlet, parseOutletEdit, parseReceiptEdit, type OutletCharges, type OutletDetail, type OutletFlow, type RestoError, type Rounding } from './contract'
import { writeAudit } from './audit'
import { outletHasBills, outletHasUnfinishedWork } from './blockers'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type ChargeRow = { service_bps: number; tax_bps: number; rounding: number; cashier_discount_pct: number }
type OutletRow = Omit<OutletDetail, 'active' | 'flow' | 'charges'> & ChargeRow & { active: number; two_step_kitchen: number; waiter_screen: number; auto_close: number }

const COLUMNS = 'id, code, name, address, timezone, active, receipt_header AS receiptHeader, receipt_footer AS receiptFooter, two_step_kitchen, waiter_screen, auto_close, service_bps, tax_bps, rounding, cashier_discount_pct'
const charges = (r: ChargeRow): OutletCharges => ({ serviceBps: r.service_bps, taxBps: r.tax_bps, rounding: r.rounding as Rounding, cashierDiscountPct: r.cashier_discount_pct })
const outlet = ({ two_step_kitchen, waiter_screen, auto_close, service_bps, tax_bps, rounding, cashier_discount_pct, ...row }: OutletRow): OutletDetail => ({
  ...row, active: row.active === 1, flow: { twoStepKitchen: two_step_kitchen === 1, waiterScreen: waiter_screen === 1, autoClose: auto_close === 1 },
  charges: charges({ service_bps, tax_bps, rounding, cashier_discount_pct }),
})

/** The charge settings of an outlet. The outlet must exist. */
export const outletCharges = (sql: SqlStorage, outletId: number): OutletCharges =>
  charges(sql.exec<ChargeRow>('SELECT service_bps, tax_bps, rounding, cashier_discount_pct FROM resto_outlets WHERE id = ?', outletId).one())

/** The flow options of an outlet (SPEC "Outlet flow options"). The outlet must exist. */
export function outletFlow(sql: SqlStorage, outletId: number): OutletFlow {
  const row = sql.exec<{ t: number; w: number; a: number }>('SELECT two_step_kitchen AS t, waiter_screen AS w, auto_close AS a FROM resto_outlets WHERE id = ?', outletId).one()
  return { twoStepKitchen: row.t === 1, waiterScreen: row.w === 1, autoClose: row.a === 1 }
}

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
    const created = storage.sql.exec<OutletRow>(`INSERT INTO resto_outlets (company_id, code, name, address, two_step_kitchen, waiter_screen, auto_close) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING ${COLUMNS}`,
      companyId, input.code, input.name, input.address, Number(DEFAULT_FLOW.twoStepKitchen), Number(DEFAULT_FLOW.waiterScreen), Number(DEFAULT_FLOW.autoClose)).one()
    writeAudit(storage.sql, { companyId, outletId: created.id, actorUserId: userId, entity: 'outlet', entityId: String(created.id), action: 'outlet.create' })
    // Every outlet starts with one kitchen station, so menu items can be sold at once (SPEC "Onboarding and navigation").
    const station = storage.sql.exec<{ id: number }>("INSERT INTO resto_stations (outlet_id, name) VALUES (?, 'Dapur') RETURNING id", created.id).one().id
    writeAudit(storage.sql, { companyId, outletId: created.id, actorUserId: userId, entity: 'station', entityId: String(station), action: 'station.create', detail: 'Dapur' })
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
    if (archiving && outletHasUnfinishedWork(sql, outletId)) return { error: 'Outlet masih punya pesanan atau pesanan yang belum selesai.', status: 409 }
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

const FLOW_WORDS: Record<keyof OutletFlow, string> = { twoStepKitchen: 'dapur dua langkah', waiterScreen: 'layar pelayan', autoClose: 'tutup otomatis' }

/**
 * Flow options, set by a supervisor of the outlet or a company admin; each change is audited. The waiter screen cannot
 * be turned off while lines wait on it (READY): nobody would see them.
 */
export function updateFlow(storage: Storage, userId: number, outletId: number, value: unknown): { outlet: OutletDetail } | RestoError {
  const input = parseFlowEdit(value)
  if (!input) return { error: 'Pengaturan alur tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const current = outletFlow(sql, outletId)
    const next = { ...current, ...input }
    if (current.waiterScreen && !next.waiterScreen) {
      const waiting = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM resto_bill_items WHERE outlet_id = ? AND status = 'READY'", outletId).one().n
      if (waiting) return { error: `Layar pelayan belum bisa dimatikan: ${waiting} item siap masih menunggu diantar.`, status: 409, current: { waiting } }
    }
    const changes = (Object.keys(FLOW_WORDS) as (keyof OutletFlow)[]).filter(key => next[key] !== current[key])
    const updated = sql.exec<OutletRow>(`UPDATE resto_outlets SET two_step_kitchen = ?, waiter_screen = ?, auto_close = ? WHERE id = ? RETURNING ${COLUMNS}`,
      Number(next.twoStepKitchen), Number(next.waiterScreen), Number(next.autoClose), outletId).one()
    if (changes.length) writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'outlet', entityId: String(outletId), action: 'outlet.flow',
      detail: changes.map(key => `${FLOW_WORDS[key]}: ${next[key] ? 'aktif' : 'nonaktif'}`).join(', ') })
    return { outlet: outlet(updated) }
  })
}

/** Service charge, PB1, rounding, and the cashier's discount limit, set by a supervisor of the outlet or a company admin. */
export function updateCharges(storage: Storage, userId: number, outletId: number, value: unknown): { outlet: OutletDetail } | RestoError {
  const input = parseChargesEdit(value)
  if (!input) return { error: 'Pengaturan biaya tidak valid: persentase 0–100 dan pembulatan 0, 100, atau 500.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const next = { ...outletCharges(sql, outletId), ...input }
    const updated = sql.exec<OutletRow>(`UPDATE resto_outlets SET service_bps = ?, tax_bps = ?, rounding = ?, cashier_discount_pct = ? WHERE id = ? RETURNING ${COLUMNS}`,
      next.serviceBps, next.taxBps, next.rounding, next.cashierDiscountPct, outletId).one()
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'outlet', entityId: String(outletId), action: 'outlet.charges',
      detail: `layanan ${next.serviceBps / 100}%, PB1 ${next.taxBps / 100}%, pembulatan ${next.rounding}, diskon kasir ${next.cashierDiscountPct}%` })
    return { outlet: outlet(updated) }
  })
}
