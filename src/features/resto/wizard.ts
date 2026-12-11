import { administrator, sessionHash } from '@/features/auth/server'
import { parseCompanyName, parseQuickMenu, parseTableBatch, type Checklist, type Company, type RestoError } from './contract'
import { atomically } from './atomic'
import { writeAudit } from './audit'
import { createProductInside } from './catalog'
import { menuEntryInside } from './menu'
import { authorize } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// The first-run wizard (SPEC "Onboarding and navigation", rev 2). Each step goes through the same rules as the pages
// that manage those records and is safe to repeat: a step left halfway (a lost answer, a reload) is resumed, never doubled.

/**
 * Business step: a starter administrator creates a company with themselves as its first company admin. Asked again
 * with the name of a company they already administer, it answers that company (`created: false`) instead of a second one.
 */
export async function startCompany(storage: Storage, token: string | null, value: unknown): Promise<{ company: Company; created: boolean } | RestoError> {
  const name = parseCompanyName((value as { name?: unknown } | null)?.name)
  if (!name || !value || typeof value !== 'object' || Object.keys(value).some(k => k !== 'name')) return { error: 'Isi nama usaha (maksimal 100 karakter).', status: 400 }
  const tokenHash = await sessionHash(token)
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = administrator(sql, tokenHash)
    if ('error' in actor) return actor
    const existing = sql.exec<Company>(`SELECT c.id, c.name FROM resto_companies c JOIN resto_members m ON m.company_id = c.id
      WHERE m.user_id = ? AND m.is_admin = 1 AND m.active = 1 AND lower(c.name) = lower(?) ORDER BY c.id LIMIT 1`, actor.id, name).toArray()[0]
    if (existing) return { company: existing, created: false }
    const company = sql.exec<Company>('INSERT INTO resto_companies (name, created_by) VALUES (?, ?) RETURNING id, name', name, actor.id).one()
    sql.exec('INSERT INTO resto_members (company_id, user_id, is_admin, active) VALUES (?, ?, 1, 1)', company.id, actor.id)
    writeAudit(sql, { companyId: company.id, actorUserId: actor.id, entity: 'company', entityId: String(company.id), action: 'company.create' })
    writeAudit(sql, { companyId: company.id, actorUserId: actor.id, entity: 'member', entityId: String(actor.id), action: 'member.grant_admin' })
    return { company, created: true }
  })
}

/**
 * Menu step: for each row, finds or creates the category and product by name, then sells it at the outlet at that
 * price, in the outlet's first active kitchen or "langsung siap". Company admins. All rows or none; repeating it
 * creates nothing twice and sets the same prices.
 */
export function quickMenu(storage: Storage, userId: number, outletId: number, value: unknown): { count: number } | RestoError {
  const items = parseQuickMenu(value)
  if (!items) return { error: 'Isi nama dan harga (rupiah bulat) untuk setiap menu, tanpa nama ganda.', status: 400 }
  return atomically(storage, () => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'company_admin')
    if ('error' in scope) return scope
    const { companyId } = scope
    const kitchen = sql.exec<{ id: number }>('SELECT id FROM resto_stations WHERE outlet_id = ? AND active = 1 ORDER BY id LIMIT 1', outletId).toArray()[0]?.id ?? null
    for (const item of items) {
      let categoryId: number | null = null
      if (item.category) {
        categoryId = sql.exec<{ id: number }>('SELECT id FROM resto_categories WHERE company_id = ? AND lower(name) = lower(?)', companyId, item.category).toArray()[0]?.id ?? null
        if (categoryId === null) {
          categoryId = sql.exec<{ id: number }>('INSERT INTO resto_categories (company_id, name) VALUES (?, ?) RETURNING id', companyId, item.category).one().id
          writeAudit(sql, { companyId, actorUserId: userId, entity: 'category', entityId: String(categoryId), action: 'category.create', detail: item.category })
        }
      }
      let productId = sql.exec<{ id: number }>('SELECT id FROM resto_products WHERE company_id = ? AND lower(name) = lower(?)', companyId, item.name).toArray()[0]?.id
      if (productId === undefined) {
        const created = createProductInside(sql, companyId, userId, { name: item.name, description: '', categoryId })
        if ('error' in created) return created
        productId = created.product.id
      }
      const entry = menuEntryInside(sql, scope, userId, outletId, productId, { price: item.price, published: true, available: true, ...(item.skipKitchen ? { skipKitchen: true } : { stationId: kitchen }) })
      if ('error' in entry) return entry
    }
    return { count: items.length }
  })
}

/** Tables step: tables labelled 1..count, skipping labels the outlet already has. Supervisors and company admins. */
/** Many tables at once (`parseTableBatch`); labels the outlet already has are skipped and named back. */
export function bulkTables(storage: Storage, userId: number, outletId: number, value: unknown): { created: number; skipped: string[] } | RestoError {
  const batch = parseTableBatch(value)
  if (!batch) return { error: 'Nomor meja tidak valid: paling banyak 100 meja sekaligus, awalan maksimal 10 karakter, kapasitas 1–500 bila diisi.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    let created = 0
    const skipped: string[] = []
    for (const label of batch.labels) {
      if (sql.exec('SELECT 1 FROM resto_tables WHERE outlet_id = ? AND label = ?', outletId, label).toArray().length) { skipped.push(label); continue }
      const id = sql.exec<{ id: number }>('INSERT INTO resto_tables (outlet_id, label, area, capacity) VALUES (?, ?, ?, ?) RETURNING id', outletId, label, batch.area, batch.capacity).one().id
      writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'table', entityId: String(id), action: 'table.create', detail: label })
      created++
    }
    return { created, skipped }
  })
}

/** What the outlet home's setup checklist shows. Supervisors and company admins. */
export function checklist(sql: SqlStorage, userId: number, outletId: number): { checklist: Checklist } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'supervisor')
  if ('error' in scope) return scope
  const has = (query: string) => sql.exec(query, outletId).toArray().length > 0
  return {
    checklist: {
      menu: has('SELECT 1 FROM resto_menu_items WHERE outlet_id = ? AND published = 1 LIMIT 1'),
      tables: has('SELECT 1 FROM resto_tables WHERE outlet_id = ? AND active = 1 LIMIT 1'),
      staff: has('SELECT 1 FROM resto_outlet_staff WHERE outlet_id = ? LIMIT 1'),
      receipt: has("SELECT 1 FROM resto_outlets WHERE id = ? AND (receipt_header <> '' OR receipt_footer <> '')"),
      firstSale: has('SELECT 1 FROM resto_settlements WHERE outlet_id = ? LIMIT 1'),
    },
  }
}
