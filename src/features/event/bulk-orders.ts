// Tambah massal (SPEC: "Pesanan"): a list of people becomes one manual order holding everyone's ticket, or one order
// per person. Runs inside the Durable Object; `createBulkOrder` inside a transaction, so everyone is added or no one.
import type { BulkOrderInput, BulkPreview, BulkResult, ContactInput } from './contract'
import { createManualOrder, planManualOrder } from './orders'

/** The whole list as one purchase, to price it and to check that it fits. A string refuses it, null: no such event. */
function planBulk(sql: SqlStorage, eventId: number, { date_id, ticket, people, payment }: BulkOrderInput, now: string) {
  const plan = planManualOrder(sql, eventId, { date_id, payment, items: [{ ...ticket, quantity: people.length }] }, now)
  return plan && typeof plan === 'object' && plan.priced[0]?.kind !== 'ticket' ? 'Pilih tiket, bukan produk.' : plan
}

export function previewBulkOrder(sql: SqlStorage, eventId: number, input: BulkOrderInput, now = new Date().toISOString()): BulkPreview | string | null {
  const plan = planBulk(sql, eventId, input, now)
  if (plan === null || typeof plan === 'string') return plan
  let total = plan.amounts.total
  if (input.mode === 'each') {
    const one = planManualOrder(sql, eventId, { ...input, items: [{ ...input.ticket, quantity: 1 }] }, now)
    if (one && typeof one === 'object') total = one.amounts.total * input.people.length
  }
  const names = new Set(sql.exec<{ name: string }>(`SELECT name FROM event_attendees WHERE date_id = ? AND status = 'active'`, input.date_id).toArray().map((a) => a.name.toLowerCase()))
  return { total, full: plan.problem, registered: input.people.flatMap((person, index) => names.has(person.name.toLowerCase()) ? [index] : []) }
}

export function createBulkOrder(sql: SqlStorage, eventId: number, input: BulkOrderInput, actor: string, origin: string): (BulkResult & { reserved_until: string | null }) | { full: string } | string | null {
  const { date_id, ticket, people, buyer, payment, notify } = input
  const plan = planBulk(sql, eventId, input, new Date().toISOString())
  if (plan === null || typeof plan === 'string') return plan
  if (plan.problem && !input.override) return { full: plan.problem }
  const add = (contact: ContactInput, quantity: number, names = people) => {
    const made = createManualOrder(sql, eventId, { name: contact.name, email: contact.email, phone: contact.phone, date_id, items: [{ ...ticket, quantity }], payment, override: input.override }, actor, origin, { people: names, notify })
    // The list as a whole was checked above, so this is a bug: throwing undoes the orders already added.
    if (!made || typeof made === 'string' || 'full' in made) throw new Error('A bulk order failed after its check')
    return made
  }
  const made = input.mode === 'group' ? [add(buyer, people.length)] : people.map((person) => add(person, 1, [person]))
  return { orders: made.map(({ id, code, token }) => ({ id, code, token })), reserved_until: made[0]!.reserved_until }
}
