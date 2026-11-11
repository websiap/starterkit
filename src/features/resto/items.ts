import { MAX_BILL_ITEMS, MAX_MONEY, parseItemEdit, parseNewItem, parseReason, type Bill, type RestoError } from './contract'
import { writeAudit } from './audit'
import { billRow, conflict, loadBill } from './bills'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// Lines of a bill. A line snapshots the product name, the outlet price, the kitchen routing, and each chosen
// modifier at the moment it is added; later menu or catalog changes never touch it. Lines can be added, edited, and
// canceled only while the bill is OPEN and the line is still ADDED. Production and voids belong to fulfillment (step 6).

const TOTAL_LIMIT = 'Total bill melebihi batas.'

const billTotal = (sql: SqlStorage, billId: number): number =>
  sql.exec<{ total: number }>(`SELECT COALESCE(SUM((i.unit_price + COALESCE((SELECT SUM(m.price) FROM resto_bill_item_modifiers m WHERE m.item_id = i.id), 0)) * i.qty), 0) AS total
    FROM resto_bill_items i WHERE i.bill_id = ? AND i.status NOT IN ('CANCELED', 'VOID')`, billId).one().total

/** Adds a line. Validates the product and every modifier against this outlet's menu, then snapshots them. */
export function addItem(storage: Storage, userId: number, outletId: number, billId: number, value: unknown): { bill: Bill } | RestoError {
  const input = parseNewItem(value)
  if (!input) return { error: 'Data item tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const bill = billRow(sql, outletId, billId)
    if (!bill) return notFound
    if (bill.status !== 'OPEN') return conflict('Bill ini sudah tidak terbuka sehingga item tidak bisa ditambah.', { status: bill.status })
    if (sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM resto_bill_items WHERE bill_id = ? AND status NOT IN ('CANCELED', 'VOID')", billId).one().n >= MAX_BILL_ITEMS) return conflict(`Satu bill maksimal ${MAX_BILL_ITEMS} item.`)

    const product = sql.exec<{ name: string; active: number }>('SELECT name, active FROM resto_products WHERE id = ? AND company_id = ?', input.productId, scope.companyId).toArray()[0]
    if (!product) return notFound
    const entry = sql.exec<{ price: number; published: number; available: number; station_id: number | null; skip_kitchen: number; station_name: string | null; station_active: number | null }>(
      `SELECT m.price, m.published, m.available, m.station_id, m.skip_kitchen, s.name AS station_name, s.active AS station_active
        FROM resto_menu_items m LEFT JOIN resto_stations s ON s.id = m.station_id WHERE m.outlet_id = ? AND m.product_id = ?`, outletId, input.productId).toArray()[0]
    if (!entry || !entry.published || !product.active) return conflict(`${product.name} tidak ada di menu outlet ini.`)
    if (!entry.available) return conflict(`${product.name} sedang habis.`)
    if (!entry.skip_kitchen && !entry.station_active) return conflict(`${product.name} belum punya stasiun dapur yang aktif.`)

    const assigned = sql.exec<{ modifier_id: number; required: number; name: string; active: number; price: number | null; available: number | null }>(
      `SELECT pm.modifier_id, pm.required, m.name, m.active, o.price, o.available FROM resto_product_modifiers pm
        JOIN resto_modifiers m ON m.id = pm.modifier_id
        LEFT JOIN resto_outlet_modifiers o ON o.modifier_id = pm.modifier_id AND o.outlet_id = ?
        WHERE pm.product_id = ?`, outletId, input.productId).toArray()
    if (input.modifierIds.some(id => !assigned.some(a => a.modifier_id === id))) return { error: 'Modifier tidak valid untuk produk ini.', status: 400 }
    const missing = assigned.filter(a => a.required && !input.modifierIds.includes(a.modifier_id))
    if (missing.length) return { error: `Modifier wajib belum dipilih: ${missing.map(m => m.name).join(', ')}.`, status: 400 }
    const chosen = assigned.filter(a => input.modifierIds.includes(a.modifier_id))
    const unavailable = chosen.find(a => !a.active || a.price === null || !a.available)
    if (unavailable) return conflict(`Modifier ${unavailable.name} tidak tersedia di outlet ini.`)

    const unit = entry.price + chosen.reduce((sum, m) => sum + m.price!, 0)
    if (unit * input.qty > MAX_MONEY || billTotal(sql, billId) + unit * input.qty > MAX_MONEY) return conflict(TOTAL_LIMIT)

    const id = sql.exec<{ id: number }>(`INSERT INTO resto_bill_items (bill_id, outlet_id, company_id, product_id, product_name, unit_price, qty, note, station_id, station_name, skip_kitchen, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, billId, outletId, scope.companyId, input.productId, product.name, entry.price, input.qty, input.note,
      entry.skip_kitchen ? null : entry.station_id, entry.skip_kitchen ? null : entry.station_name, entry.skip_kitchen, userId).one().id
    for (const m of chosen) sql.exec('INSERT INTO resto_bill_item_modifiers (item_id, modifier_id, name, price) VALUES (?, ?, ?, ?)', id, m.modifier_id, m.name, m.price)
    return { bill: loadBill(sql, outletId, billId)! }
  })
}

type Target = { bill: NonNullable<ReturnType<typeof billRow>>; item: { id: number; product_name: string; qty: number; status: string } }
/** The OPEN bill and ADDED line a change applies to, or the 404 or 409 explaining why not. */
function editable(sql: SqlStorage, outletId: number, billId: number, itemId: number): Target | RestoError {
  const bill = billRow(sql, outletId, billId)
  if (!bill) return notFound
  const item = sql.exec<Target['item']>('SELECT id, product_name, qty, status FROM resto_bill_items WHERE id = ? AND bill_id = ?', itemId, billId).toArray()[0]
  if (!item) return notFound
  if (bill.status !== 'OPEN') return conflict('Bill ini sudah tidak terbuka sehingga item tidak bisa diubah.', { billStatus: bill.status, status: item.status })
  if (item.status !== 'ADDED') return conflict('Item ini sudah berubah status dan tidak bisa diubah lagi.', { billStatus: bill.status, status: item.status })
  return { bill, item }
}

/** Quantity and note of a line that is still ADDED. The unit price stays the snapshot. */
export function editItem(storage: Storage, userId: number, outletId: number, billId: number, itemId: number, value: unknown): { bill: Bill } | RestoError {
  const input = parseItemEdit(value)
  if (!input) return { error: 'Perubahan item tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const target = editable(sql, outletId, billId, itemId)
    if ('error' in target) return target
    if (input.qty !== undefined) {
      const unit = sql.exec<{ unit: number }>('SELECT i.unit_price + COALESCE((SELECT SUM(m.price) FROM resto_bill_item_modifiers m WHERE m.item_id = i.id), 0) AS unit FROM resto_bill_items i WHERE i.id = ?', itemId).one().unit
      if (billTotal(sql, billId) - unit * target.item.qty + unit * input.qty > MAX_MONEY) return conflict(TOTAL_LIMIT)
    }
    const changed = sql.exec("UPDATE resto_bill_items SET qty = coalesce(?, qty), note = coalesce(?, note) WHERE id = ? AND status = 'ADDED' RETURNING id", input.qty ?? null, input.note ?? null, itemId).toArray()
    if (!changed.length) return conflict('Item ini sudah berubah status dan tidak bisa diubah lagi.')
    return { bill: loadBill(sql, outletId, billId)! }
  })
}

/** Cancels a line that is still ADDED, before settlement. Its amount leaves the total. The reason is optional here. */
export function cancelItem(storage: Storage, userId: number, outletId: number, billId: number, itemId: number, value: unknown, now = new Date()): { bill: Bill } | RestoError {
  const input = parseReason(value, false)
  if (!input) return { error: 'Alasan tidak valid (maksimal 300 karakter).', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const target = editable(sql, outletId, billId, itemId)
    if ('error' in target) return target
    const changed = sql.exec("UPDATE resto_bill_items SET status = 'CANCELED', status_reason = ?, status_changed_by = ?, status_changed_at = ? WHERE id = ? AND status = 'ADDED' RETURNING id", input.reason, userId, now.toISOString(), itemId).toArray()
    if (!changed.length) return conflict('Item ini sudah berubah status dan tidak bisa dibatalkan.')
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill_item', entityId: String(itemId), action: 'item.cancel', reason: input.reason ?? undefined, detail: `${target.bill.number}: ${target.item.product_name} ×${target.item.qty}` })
    return { bill: loadBill(sql, outletId, billId)! }
  })
}
