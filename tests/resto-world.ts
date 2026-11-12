import { api, inMain, setupCompany } from './resto-helpers'

// The shared fixture of the bill, fulfillment, and settlement tests: outlet A sells Es Teh and Nasi, through the real APIs.

export type World = Awaited<ReturnType<typeof setupCompany>> & { bar: number; tea: number; rice: number; gula: number; boba: number }
export type Item = { id: number; productId: number; name: string; unitPrice: number; qty: number; note: string; stationId: number | null; stationName: string | null; skipKitchen: boolean; status: string; statusReason: string | null; sentAt: string | null; statusChangedAt: string | null; modifiers: { modifierId: number; name: string; price: number }[]; lineTotal: number }
export type Bill = { id: number; number: string; businessDate: string; status: string; serviceType: string; serviceMode: string; tableId: number | null; tableLabel: string | null; customerName: string; notes: string; total: number; itemCount: number; items: Item[]; canceledAt: string | null; cancelReason: string | null; closedAt: string | null; settlement: Settlement | null }
export type Settlement = { settledAt: string; settledByName: string; businessDate: string; total: number; cashTendered: number | null; cashChange: number | null; payments: { method: string; amount: number; reference: string | null }[] }

export const base = (outletId: number) => `/api/resto/outlets/${outletId}`
export const co = (w: World, tail: string) => `/api/resto/companies/${w.companyId}/${tail}`
let counter = 0
export const key = () => `key-${String(++counter).padStart(8, '0')}`
export const audit = () => inMain(sql => sql.exec<{ action: string; entity: string; entity_id: string | null; outlet_id: number | null; detail: string | null; reason: string | null }>('SELECT action, entity, entity_id, outlet_id, detail, reason FROM resto_audit ORDER BY id').toArray())
export const actions = async () => (await audit()).map(r => r.action)

export async function make<T>(cookie: string, url: string, body: unknown): Promise<T> {
  const result = await api<Record<string, T>>(url, cookie, 'POST', body)
  if (result.status !== 201) throw new Error(`POST ${url}: ${result.status} ${JSON.stringify(result.body)}`)
  return Object.values(result.body)[0]
}

/** Outlet A sells Es Teh (Bar, 8000; Gula required at 0, Boba optional at 3000) and Nasi (skip-kitchen, 15000). */
export async function world(): Promise<World> {
  const w = await setupCompany()
  const bar = (await make<{ id: number }>(w.boss.cookie, `${base(w.a)}/stations`, { name: 'Bar' })).id
  const tea = (await make<{ id: number }>(w.boss.cookie, co(w as World, 'products'), { name: 'Es Teh' })).id
  const rice = (await make<{ id: number }>(w.boss.cookie, co(w as World, 'products'), { name: 'Nasi' })).id
  const gula = (await make<{ id: number }>(w.boss.cookie, co(w as World, 'modifiers'), { name: 'Gula' })).id
  const boba = (await make<{ id: number }>(w.boss.cookie, co(w as World, 'modifiers'), { name: 'Boba' })).id
  await api(co(w as World, `products/${tea}/modifiers`), w.boss.cookie, 'PUT', { modifiers: [{ modifierId: gula, required: true, isDefault: true }, { modifierId: boba }] })
  await api(`${base(w.a)}/menu/${tea}`, w.boss.cookie, 'PUT', { price: 8000, published: true, stationId: bar })
  await api(`${base(w.a)}/menu/${rice}`, w.boss.cookie, 'PUT', { price: 15000, published: true, skipKitchen: true })
  await api(`${base(w.a)}/modifiers/${gula}`, w.boss.cookie, 'PUT', { price: 0 })
  await api(`${base(w.a)}/modifiers/${boba}`, w.boss.cookie, 'PUT', { price: 3000 })
  return { ...w, bar, tea, rice, gula, boba }
}

export const newBill = (w: World, cookie = w.staff.cashier.cookie, body: Record<string, unknown> = {}, outletId = w.a) =>
  api<{ bill: Bill }>(`${base(outletId)}/bills`, cookie, 'POST', { key: key(), serviceType: 'DINE_IN', serviceMode: 'POSTPAID', ...body })
export async function bill(w: World, body: Record<string, unknown> = {}, cookie = w.staff.cashier.cookie) {
  const result = await newBill(w, cookie, body)
  if (result.status !== 201) throw new Error(`new bill: ${result.status} ${JSON.stringify(result.body)}`)
  return result.body.bill
}
export const addItem = (w: World, billId: number, body: unknown, cookie = w.staff.cashier.cookie, outletId = w.a) => api<{ bill: Bill }>(`${base(outletId)}/bills/${billId}/items`, cookie, 'POST', body)
export const tea = (w: World, extra: Record<string, unknown> = {}) => ({ productId: w.tea, qty: 1, modifierIds: [w.gula], ...extra })
export const getBill = async (w: World, billId: number, cookie = w.boss.cookie) => (await api<{ bill: Bill }>(`${base(w.a)}/bills/${billId}`, cookie)).body.bill
export const setStatus = (table: 'resto_bills' | 'resto_bill_items', id: number, status: string) => inMain(sql => { sql.exec(`UPDATE ${table} SET status = ? WHERE id = ?`, status, id) })
export const table = (w: World, label: string, outletId = w.a) => make<{ id: number }>(w.boss.cookie, `${base(outletId)}/tables`, { label })
