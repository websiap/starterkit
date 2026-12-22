// PO List: partners' lists (Durable Object only). Partners add to their list while it is open, staff take off up to the
// period's limit, and quotas hold across both. Also what the store shows of a period, and the note taken at closing.
import { getSetting } from '@/features/settings/server'
import { storefrontCacheOf } from './cache'
import { priceCart, validCombo, type CartInputLine } from './cart-pricing'
import type { FieldErrors, Product } from './contract'
import { customerIdOf } from './customer-auth'
import { priceDiscounts } from './discount-admin'
import { entryKey, poDeadline, poLate, poPayStatus, poPhase, poReducible, type PoEstimate, type PoEvent, type PoFillLine, type PoListView, type PoMine, type PoOrder, type PoPartner, type PoRecap, type PoReduceInput, type PoStaffAction, type PoStaffOrder, type PoWantInput, type StorePo } from './po'
import { mailPartners } from './po-mail'
import { MISSING, OFF, periodOf, poListOn, rowOf, timed, type PoFailure, type PoRow } from './po-admin'
import { comboLabel, priceFor } from './pricing'
import { dayIn } from './report'
import { getProduct } from './products'
import { storeBuyable } from './storefront'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Refusal = PoFailure | { status: 401; error: string }
const SIGN_IN: Refusal = { status: 401, error: 'Masuk ke akunmu dulu.' }
const conflict = (error: string): Refusal => ({ status: 409, error })

type Partner = { id: number; name: string; groupId: number | null; group: string }
type Member = { id: number; peak: number; reduced: number; group_name: string; pay_until: string | null }
type Item = { id: number; code: string; name: string; quota: number | null; max: number | null }

const zone = (sql: SqlStorage) => getSetting(sql, 'shopkit.timezone') as string
const partnerOf = (sql: SqlStorage, customerId: number): Partner | undefined => sql.exec<Partner>(`SELECT c.id, trim(c.first_name || ' ' || c.last_name) AS name, g.id AS groupId, coalesce(g.name, '') AS "group"
  FROM shopkit_customers c LEFT JOIN shopkit_reseller_groups g ON g.id = c.reseller_group_id WHERE c.id = ?`, customerId).toArray()[0]
const memberOf = (sql: SqlStorage, periodId: number, customerId: number) =>
  sql.exec<Member>('SELECT id, peak, reduced, group_name, pay_until FROM shopkit_po_members WHERE period_id = ? AND customer_id = ?', periodId, customerId).toArray()[0]
const joins = (row: PoRow, partner: Partner) => partner.groupId !== null && (JSON.parse(row.group_ids) as number[]).includes(partner.groupId)
const itemsOf = (sql: SqlStorage, periodId: number) => sql.exec<Item>(`SELECT i.id, p.code, p.name, i.quota, i.max_per_partner AS max FROM shopkit_po_items i
  JOIN shopkit_products p ON p.id = i.product_id WHERE i.period_id = ? ORDER BY i.position`, periodId).toArray()
const filledOf = (sql: SqlStorage, itemId: number) => sql.exec<{ n: number }>('SELECT coalesce(sum(qty), 0) AS n FROM shopkit_po_entries WHERE item_id = ?', itemId).one().n
const totalOf = (sql: SqlStorage, memberId: number) => sql.exec<{ n: number }>('SELECT coalesce(sum(qty), 0) AS n FROM shopkit_po_entries WHERE member_id = ?', memberId).one().n
/** Without `staff`, what the partner may see. */
const eventsOf = (sql: SqlStorage, memberId: number, staff = false) => sql.exec<PoEvent>(`SELECT e.kind, e.label, e.from_qty AS "from", e.to_qty AS "to", e.reason, e.at,
  CASE WHEN e.actor_id IS NULL THEN NULL ELSE coalesce((SELECT CASE WHEN display_name <> '' THEN display_name ELSE username END FROM users WHERE id = e.actor_id), 'Staf') END AS actor
  FROM shopkit_po_events e WHERE e.member_id = ? ${staff ? '' : "AND e.kind <> 'staff'"} ORDER BY e.id DESC LIMIT 100`, memberId).toArray()
type EntryRow = { id: number; item_id: number; code: string; name: string; combo: string; variant: string; qty: number; wanted: number; cancelled: string | null }
const STANDS = `o.payment_status NOT IN ('failed', 'rejected', 'cancelled', 'expired')`
const REFUNDED = `(o.payment_status = 'refunded' OR i.refund_amount IS NOT NULL)`
/** Per entry of a list: what is in orders that stand, in paid ones, and refunded. What was refunded keeps its quantity: it was sold once. */
const orderedOf = (sql: SqlStorage, memberId: number) => new Map(sql.exec<{ id: number; ordered: number; paid: number; refunded: number }>(`SELECT e.id, sum(i.qty) AS ordered,
  sum(CASE WHEN o.payment_status IN ('paid', 'refund_requested', 'refund_rejected') AND NOT ${REFUNDED} THEN i.qty ELSE 0 END) AS paid,
  sum(CASE WHEN ${REFUNDED} THEN i.qty ELSE 0 END) AS refunded FROM shopkit_po_entries e
  JOIN shopkit_order_items i ON i.po_entry_id = e.id JOIN shopkit_orders o ON o.id = i.order_id WHERE e.member_id = ? AND ${STANDS} GROUP BY e.id`, memberId).toArray().map(({ id, ...counts }) => [id, counts]))
const NONE = { ordered: 0, paid: 0, refunded: 0 }
/** Whether this partner may check out: until the period's deadline, or their own later one. */
function payOpen(row: PoRow, member: Pick<Member, 'pay_until'>, phase: string, now: number, timeZone: string) {
  const deadline = poDeadline(row.pay_until, member.pay_until)
  return phase === 'payment' && deadline !== null && dayIn(now, timeZone) <= deadline
}
const entriesOf = (sql: SqlStorage, memberId: number) => sql.exec<EntryRow>(`SELECT e.id, e.item_id, p.code, p.name, e.combo, e.variant, e.qty, e.wanted,
  CASE WHEN i.cancelled_at IS NOT NULL THEN i.cancel_reason END AS cancelled FROM shopkit_po_entries e
  JOIN shopkit_po_items i ON i.id = e.item_id JOIN shopkit_products p ON p.id = i.product_id WHERE e.member_id = ? ORDER BY i.position, e.id`, memberId).toArray()

/** Goods on a list are made for it: the shop's stock, purchase limits, and visibility do not count. */
export function listProducts(sql: SqlStorage): (code: string) => Product | null {
  const cache = new Map<string, Product | null>()
  return (code) => {
    if (!cache.has(code)) {
      const p = getProduct(sql, code)
      cache.set(code, p && { ...p, trackStock: false, minQty: 1, maxQty: null, visibility: 'public', preorder: null })
    }
    return cache.get(code)!
  }
}

/** What a list would cost this partner now: group prices and automatic discounts, without shipping. */
function estimate(sql: SqlStorage, find: (code: string) => Product | null, lines: CartInputLine[], partner: Pick<Partner, 'id' | 'groupId'>) {
  const cart = priceCart(find, lines, partner.groupId)
  const discount = priceDiscounts(sql, cart, null, 'transfer', { customerId: partner.id, groupId: partner.groupId, email: '' }, '').result.products
  return { prices: cart.lines.map((l) => l.price), subtotal: cart.subtotal, discount, total: cart.subtotal - discount }
}
const money = ({ subtotal, discount, total }: PoEstimate): PoEstimate => ({ subtotal, discount, total })
const cartLines = (entries: EntryRow[]): CartInputLine[] => entries.filter((e) => e.qty > 0).map((e) => ({ code: e.code, combo: JSON.parse(e.combo) as number[], qty: e.qty }))

const dates = (r: PoRow, now: number, timeZone: string, extended: string | null = null) => ({
  code: r.code, name: r.name, phase: poPhase(timed(r), now), opensAt: r.opens_at, closesAt: r.closes_at, payFrom: r.pay_from, payUntil: poDeadline(r.pay_until, extended), readyOn: r.ready_on, timeZone,
})

/** PO Saya: periods the partner's group may fill in, and every one where they have a list. */
export function myPo(sql: SqlStorage, hash: string | null, now = Date.now()): { items: PoMine[]; reseller: boolean } | Refusal {
  if (!poListOn(sql)) return OFF
  const customerId = customerIdOf(sql, hash)
  if (customerId === null) return SIGN_IN
  const partner = partnerOf(sql, customerId)!
  const timeZone = zone(sql)
  const rows = sql.exec<PoRow & { total: number | null; extended: string | null }>(`SELECT p.*, (SELECT pay_until FROM shopkit_po_members m WHERE m.period_id = p.id AND m.customer_id = ?1) AS extended, (SELECT coalesce(sum(e.qty), 0) FROM shopkit_po_members m LEFT JOIN shopkit_po_entries e ON e.member_id = m.id
    WHERE m.period_id = p.id AND m.customer_id = ?1 GROUP BY m.id) AS total FROM shopkit_po_periods p WHERE p.status <> 'draft' ORDER BY p.id DESC LIMIT 200`, customerId).toArray()
  const items = rows.filter((r) => {
    const phase = poPhase(timed(r), now)
    return (r.total ?? 0) > 0 || ((phase === 'scheduled' || phase === 'open') && joins(r, partner))
  }).map((r) => ({ ...dates(r, now, timeZone, r.extended), total: r.total ?? 0 }))
  return { items, reseller: partner.groupId !== null }
}

/** The signed-in partner in a period they may see: a published one of their group, or one where they have a list. */
function visit(sql: SqlStorage, hash: string | null, code: string, now: number) {
  if (!poListOn(sql)) return OFF
  const customerId = customerIdOf(sql, hash)
  if (customerId === null) return SIGN_IN
  const row = rowOf(sql, code)
  if (!row || row.status === 'draft') return MISSING
  const partner = partnerOf(sql, customerId)!
  const member = memberOf(sql, row.id, customerId)
  const phase = poPhase(timed(row), now)
  if (!member && !((phase === 'scheduled' || phase === 'open') && joins(row, partner))) return MISSING
  return { row, partner, member, phase, canFill: phase === 'open' && joins(row, partner) }
}

export function myPoList(sql: SqlStorage, hash: string | null, code: string, now = Date.now()): PoListView | Refusal {
  const at = visit(sql, hash, code, now)
  if ('error' in at) return at
  const { row, partner, member } = at
  const find = listProducts(sql)
  const entries = member ? entriesOf(sql, member.id) : []
  const lines = cartLines(entries)
  const ordered = member ? orderedOf(sql, member.id) : new Map<number, never>()
  return {
    ...dates(row, now, zone(sql), member?.pay_until), canFill: at.canFill, cancelReason: row.cancel_reason, group: member && !at.canFill ? member.group_name : partner.group,
    products: itemsOf(sql, row.id).map((item) => ({
      product: { ...storeBuyable(find(item.code)!, partner.groupId), stock: [] },
      left: item.quota === null ? null : Math.max(0, item.quota - filledOf(sql, item.id)), max: item.max,
    })),
    entries: entries.map(({ id, code, name, combo, variant, qty, wanted, cancelled }) => ({ code, name, combo: JSON.parse(combo) as number[], variant, qty, wanted, cancelled,
      ...(ordered.get(id) ?? NONE) })),
    canPay: !!member && payOpen(row, member, at.phase, now, zone(sql)),
    orders: member ? sql.exec<{ number: string; secret: string; qty: number; status: PoOrder['status']; at: number }>(`SELECT o.number, o.secret, sum(i.qty) AS qty, o.payment_status AS status, o.created_at AS at
      FROM shopkit_po_entries e JOIN shopkit_order_items i ON i.po_entry_id = e.id JOIN shopkit_orders o ON o.id = i.order_id WHERE e.member_id = ? GROUP BY o.id ORDER BY o.id DESC`, member.id).toArray()
      .map(({ secret, ...o }) => ({ ...o, url: `/invoice/${encodeURIComponent(o.number)}?s=${secret}` })) : [],
    total: entries.reduce((sum, e) => sum + e.qty, 0),
    estimate: lines.length ? money(estimate(sql, find, lines, partner)) : null,
    events: member ? eventsOf(sql, member.id) : [],
  }
}

/** The estimate of a list being edited, before it is saved. */
export function previewPo(sql: SqlStorage, hash: string | null, code: string, lines: PoFillLine[], now = Date.now()): PoEstimate | Refusal {
  const at = visit(sql, hash, code, now)
  if ('error' in at) return at
  const codes = new Set(itemsOf(sql, at.row.id).map((i) => i.code))
  const own = lines.filter((l) => codes.has(l.code)).map(({ code, combo, qty }) => ({ code, combo, qty }))
  return money(estimate(sql, listProducts(sql), own, at.partner))
}

function joinPeriod(sql: SqlStorage, row: PoRow, partner: Partner, now: number): Member {
  return sql.exec<Member>(`INSERT INTO shopkit_po_members (period_id, customer_id, name, group_id, group_name, created_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(period_id, customer_id) DO UPDATE SET name = excluded.name, group_id = excluded.group_id, group_name = excluded.group_name RETURNING id, peak, reduced, group_name, pay_until`,
  row.id, partner.id, partner.name, partner.groupId, partner.group, now).one()
}

/**
 * Adds to the signed-in partner's list, all lines or none. A line's quantity must still be what the page showed, or a
 * reduction by staff made meanwhile would be undone. Quota and maximum count every variation of a product together.
 */
export function fillPo(storage: Storage, hash: string | null, code: string, lines: PoFillLine[], now = Date.now()): PoListView | FieldErrors | Refusal {
  const { sql } = storage
  const at = visit(sql, hash, code, now)
  if ('error' in at) return at
  if (!at.canFill) return conflict(at.phase === 'open' ? 'Grupmu tidak ikut periode ini.' : at.phase === 'scheduled' ? 'Pengisian belum dibuka.' : 'Pengisian sudah ditutup.')
  const { row, partner } = at
  const items = new Map(itemsOf(sql, row.id).map((i) => [i.code, i]))
  const find = listProducts(sql)
  const current = new Map((at.member ? entriesOf(sql, at.member.id) : []).map((e) => [entryKey(e.code, JSON.parse(e.combo) as number[]), e]))
  const errors: Record<string, string> = {}
  const added = new Map<string, number>()
  for (const line of lines) {
    const key = entryKey(line.code, line.combo), item = items.get(line.code), product = find(line.code)
    const have = current.get(key)?.qty ?? 0
    if (!item || !product || !validCombo(product, line.combo) || !priceFor(product.priceRules, line.combo)) { errors[key] = 'Produk atau variasi ini tidak tersedia.'; continue }
    if (have !== line.from) return conflict('List Komitmen ini sudah berubah. Muat ulang halaman, lalu coba lagi.')
    if (line.qty < have) { errors[key] = 'Jumlah hanya bisa ditambah. Untuk mengurangi, hubungi toko.'; continue }
    added.set(line.code, (added.get(line.code) ?? 0) + line.qty - have)
  }
  for (const [productCode, n] of added) {
    const item = items.get(productCode)!
    const mine = [...current.values()].reduce((sum, e) => sum + (e.item_id === item.id ? e.qty : 0), 0)
    const left = item.quota === null ? Infinity : item.quota - filledOf(sql, item.id)
    if (n > 0 && n > left) errors[productCode] = left > 0 ? `Sisa kuota tinggal ${left}.` : 'Kuota sudah habis.'
    else if (n > 0 && item.max !== null && mine + n > item.max) errors[productCode] = `Maksimal ${item.max} per reseller.`
  }
  if (Object.keys(errors).length) return { errors }
  storage.transactionSync(() => {
    const member = joinPeriod(sql, row, partner, now)
    for (const line of lines) {
      if (line.qty === line.from) continue
      const item = items.get(line.code)!, product = find(line.code)!
      const variant = comboLabel(product.groups, line.combo)
      // What they still needed shrinks by what they now got.
      sql.exec(`INSERT INTO shopkit_po_entries (member_id, item_id, combo, variant, qty, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(member_id, item_id, combo) DO UPDATE SET wanted = max(0, wanted - (excluded.qty - qty)), qty = excluded.qty, variant = excluded.variant, updated_at = excluded.updated_at`,
      member.id, item.id, JSON.stringify(line.combo), variant, line.qty, now)
      sql.exec('INSERT INTO shopkit_po_events (member_id, label, from_qty, to_qty, at) VALUES (?, ?, ?, ?, ?)', member.id, [item.name, variant].filter(Boolean).join(', '), line.from, line.qty, now)
    }
    sql.exec('UPDATE shopkit_po_members SET peak = max(peak, ?) WHERE id = ?', totalOf(sql, member.id), member.id)
  })
  return myPoList(sql, hash, code, now)
}

/** Paying from a list: how checkout finds and prices its products, and what each line may still take. */
export type PoCheckout = { customerId: number; find: (code: string) => Product | null; tierQty: (line: CartInputLine) => number; entryOf: (line: Pick<CartInputLine, 'code' | 'combo'>) => number | null; error: (lines: CartInputLine[]) => string | null }
export function poCheckout(sql: SqlStorage, hash: string | null, code: string, now = Date.now()): PoCheckout | Refusal {
  const at = visit(sql, hash, code, now)
  if ('error' in at) return at
  if (!at.member) return MISSING
  if (!payOpen(at.row, at.member, at.phase, now, zone(sql))) return conflict(at.phase === 'payment' ? 'Masa bayar sudah lewat. Hubungi toko.' : 'Pembayaran PO ini tidak sedang dibuka.')
  const ordered = orderedOf(sql, at.member.id)
  const entries = new Map(entriesOf(sql, at.member.id).filter((e) => e.cancelled === null).map((e) => [entryKey(e.code, JSON.parse(e.combo) as number[]), { ...e, left: e.qty - (ordered.get(e.id) ?? NONE).ordered }]))
  const entry = (line: Pick<CartInputLine, 'code' | 'combo'>) => entries.get(entryKey(line.code, line.combo))
  return {
    customerId: at.partner.id, find: listProducts(sql),
    // Wholesale prices go by the whole commitment, also when it is paid in several orders.
    tierQty: (line) => entry(line)?.qty ?? line.qty,
    entryOf: (line) => entry(line)?.id ?? null,
    error: (lines) => {
      if (new Set(lines.map((l) => entryKey(l.code, l.combo))).size !== lines.length || lines.some((l) => l.bundle || !entry(l))) return 'Ada barang yang tidak ada di List Komitmenmu.'
      const over = lines.find((l) => l.qty > entry(l)!.left)
      return over ? `Sisa komitmen ${[entry(over)!.name, entry(over)!.variant].filter(Boolean).join(', ')} tinggal ${Math.max(0, entry(over)!.left)}.` : null
    },
  }
}

/** The period an order was made from, or null. */
export const poOfOrder = (sql: SqlStorage, orderId: number) => sql.exec<{ code: string; name: string }>(`SELECT p.code, p.name FROM shopkit_order_items i JOIN shopkit_po_entries e ON e.id = i.po_entry_id
  JOIN shopkit_po_items t ON t.id = e.item_id JOIN shopkit_po_periods p ON p.id = t.period_id WHERE i.order_id = ? LIMIT 1`, orderId).toArray()[0] ?? null

/** Whether an order that no longer stands may stand again: an expired one gave its quantity back, others may have taken it, or the store cancelled the product. */
export const poHasRoom = (sql: SqlStorage, orderId: number) => sql.exec(`SELECT 1 FROM shopkit_order_items mine JOIN shopkit_po_entries e ON e.id = mine.po_entry_id
  JOIN shopkit_po_items t ON t.id = e.item_id JOIN shopkit_po_periods p ON p.id = t.period_id WHERE mine.order_id = ?1
  AND (t.cancelled_at IS NOT NULL OR p.status = 'cancelled' OR mine.qty + (SELECT coalesce(sum(i.qty), 0) FROM shopkit_order_items i JOIN shopkit_orders o ON o.id = i.order_id WHERE i.po_entry_id = e.id AND o.id <> ?1 AND ${STANDS}) > e.qty) LIMIT 1`, orderId).toArray().length === 0

/** "Masih butuh berapa lagi?" once a product's quota or the partner's maximum is reached. Feedback: it changes no list. */
export function wantPo(storage: Storage, hash: string | null, code: string, input: PoWantInput, now = Date.now()): { ok: true } | Refusal {
  const { sql } = storage
  const at = visit(sql, hash, code, now)
  if ('error' in at) return at
  if (!at.canFill) return conflict('Pengisian sudah ditutup.')
  const item = itemsOf(sql, at.row.id).find((i) => i.code === input.code), product = listProducts(sql)(input.code)
  if (!item || !product || !validCombo(product, input.combo)) return MISSING
  const mine = at.member ? entriesOf(sql, at.member.id).reduce((sum, e) => sum + (e.item_id === item.id ? e.qty : 0), 0) : 0
  const full = (item.quota !== null && filledOf(sql, item.id) >= item.quota) || (item.max !== null && mine >= item.max)
  if (!full && input.wanted > 0) return conflict('Jatahnya masih ada. Tambahkan langsung ke komitmenmu.')
  storage.transactionSync(() => {
    const member = joinPeriod(sql, at.row, at.partner, now)
    sql.exec(`INSERT INTO shopkit_po_entries (member_id, item_id, combo, variant, qty, wanted, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)
      ON CONFLICT(member_id, item_id, combo) DO UPDATE SET wanted = excluded.wanted, updated_at = excluded.updated_at`,
    member.id, item.id, JSON.stringify(input.combo), comboLabel(product.groups, input.combo), input.wanted, now)
  })
  return { ok: true }
}

/** The staff's view of a period: what is filled in per product, and each partner's list. */
export function poRecap(sql: SqlStorage, code: string, now = Date.now()): PoRecap | PoFailure {
  if (!poListOn(sql)) return OFF
  const row = rowOf(sql, code)
  if (!row) return MISSING
  const running = row.status === 'payment' || row.status === 'finished', today = dayIn(now, zone(sql))
  const members = sql.exec<Member & { name: string; customer: string | null; action: PoStaffAction | null; action_note: string; action_at: number | null; actor: string | null }>(`SELECT m.id, m.peak, m.reduced, m.group_name,
    m.pay_until, m.action, m.action_note, m.action_at, (SELECT CASE WHEN display_name <> '' THEN display_name ELSE username END FROM users WHERE id = m.action_by) AS actor, m.name, c.code AS customer FROM shopkit_po_members m
    LEFT JOIN shopkit_customers c ON c.id = m.customer_id WHERE m.period_id = ?`, row.id).toArray()
  const partners = members.map((m): PoPartner => {
    const ordered = orderedOf(sql, m.id)
    const entries = entriesOf(sql, m.id).map(({ id, code, name, variant, qty, wanted, cancelled }) => ({ id, itemCode: code, name, variant, qty, wanted, cancelled: cancelled !== null, ...(ordered.get(id) ?? NONE) }))
    const progress = { due: 0, paid: 0, refunded: 0, waiting: 0, left: 0 }
    for (const e of entries) if (!e.cancelled) {
      progress.due += e.qty; progress.paid += e.paid; progress.refunded += e.refunded
      progress.waiting += e.ordered - e.paid - e.refunded; progress.left += Math.max(0, e.qty - e.ordered)
    }
    const status = poPayStatus(progress)
    const late = running && status !== null && status !== 'paid' && poLate(poDeadline(row.pay_until, m.pay_until), row.grace_days, today)
    return {
      id: m.id, customer: m.customer, name: m.name, group: m.group_name, total: entries.reduce((sum, e) => sum + e.qty, 0), peak: m.peak,
      reducible: poReducible(m.peak, m.reduced, row.reduce_percent), entries: entries.map(({ ordered: _, ...e }) => e), events: eventsOf(sql, m.id, true),
      orders: !running ? [] : sql.exec<PoStaffOrder>(`SELECT o.number, sum(i.qty) AS qty, o.payment_status AS status, o.created_at AS at FROM shopkit_po_entries e
        JOIN shopkit_order_items i ON i.po_entry_id = e.id JOIN shopkit_orders o ON o.id = i.order_id WHERE e.member_id = ? GROUP BY o.id ORDER BY o.id DESC`, m.id).toArray(),
      extended: m.pay_until, progress, status, late, overdue: late && m.action === null,
      action: m.action === null ? null : { kind: m.action, note: m.action_note, actor: m.actor ?? 'Staf', at: m.action_at! },
    }
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
  const products = sql.exec<PoRecap['products'][number]>(`SELECT p.code, p.name, i.quota, coalesce(sum(e.qty), 0) AS filled, coalesce(sum(e.wanted), 0) AS wanted,
    CASE WHEN i.cancelled_at IS NOT NULL THEN i.cancel_reason END AS cancelReason,
    (SELECT coalesce(sum(oi.qty), 0) FROM shopkit_po_entries pe JOIN shopkit_order_items oi ON oi.po_entry_id = pe.id JOIN shopkit_orders o ON o.id = oi.order_id
      WHERE pe.item_id = i.id AND oi.refund_amount IS NULL AND o.payment_status IN ('paid', 'refund_requested', 'refund_rejected')) AS paid FROM shopkit_po_items i
    JOIN shopkit_products p ON p.id = i.product_id LEFT JOIN shopkit_po_entries e ON e.item_id = i.id WHERE i.period_id = ? GROUP BY i.id ORDER BY i.position`, row.id).toArray()
  return { period: periodOf(sql, row), products, partners }
}

/** Staff take some off a partner's list while it is open, within the period's share of its highest total. */
export function reducePo(storage: Storage, actorId: number, code: string, input: PoReduceInput, now = Date.now()): PoRecap | FieldErrors | PoFailure {
  const { sql } = storage
  if (!poListOn(sql)) return OFF
  const row = rowOf(sql, code)
  if (!row) return MISSING
  if (poPhase(timed(row), now) !== 'open') return { status: 409, error: 'Komitmen hanya bisa dikurangi selama pengisian dibuka.' }
  const entry = sql.exec<{ qty: number; variant: string; name: string; member_id: number; peak: number; reduced: number }>(`SELECT e.qty, e.variant, p.name, e.member_id, m.peak, m.reduced
    FROM shopkit_po_entries e JOIN shopkit_po_members m ON m.id = e.member_id JOIN shopkit_po_items i ON i.id = e.item_id JOIN shopkit_products p ON p.id = i.product_id
    WHERE e.id = ? AND m.period_id = ?`, input.entryId, row.id).toArray()[0]
  if (!entry) return MISSING
  if (entry.qty !== input.from) return { status: 409, error: 'List Komitmen ini sudah berubah. Muat ulang halaman, lalu coba lagi.' }
  const off = entry.qty - input.qty, allowed = poReducible(entry.peak, entry.reduced, row.reduce_percent)
  if (off > allowed) return { errors: { qty: `Paling banyak bisa dikurangi ${allowed} lagi (batas ${row.reduce_percent}% dari ${entry.peak}).` } }
  storage.transactionSync(() => {
    sql.exec('UPDATE shopkit_po_entries SET qty = ?, updated_at = ? WHERE id = ?', input.qty, now, input.entryId)
    sql.exec('UPDATE shopkit_po_members SET reduced = reduced + ? WHERE id = ?', off, entry.member_id)
    sql.exec('INSERT INTO shopkit_po_events (member_id, label, from_qty, to_qty, reason, actor_id, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      entry.member_id, [entry.name, entry.variant].filter(Boolean).join(', '), entry.qty, input.qty, input.reason, actorId, now)
  })
  return poRecap(sql, code)
}

/** When the next published list closes and must be written down, or the next payment reminder is due, or null. */
export function poDue(sql: SqlStorage): number | null {
  return sql.exec<{ at: number | null }>(`SELECT min(CASE WHEN status = 'payment' THEN remind_at WHEN settled_at IS NULL THEN closes_at END) AS at
    FROM shopkit_po_periods WHERE status IN ('published', 'payment')`).one().at
}

/** At closing: each partner's group and estimated prices of that moment, for the reports. Once per period. */
export function settleClosedPo(storage: Storage, now: number) {
  const { sql } = storage
  storage.transactionSync(() => {
    const find = listProducts(sql)
    for (const period of sql.exec<{ id: number; code: string }>(`SELECT id, code FROM shopkit_po_periods WHERE status = 'published' AND settled_at IS NULL AND closes_at <= ?`, now).toArray()) {
      for (const m of sql.exec<{ id: number; customer_id: number | null; group_id: number | null }>('SELECT id, customer_id, group_id FROM shopkit_po_members WHERE period_id = ?', period.id).toArray()) {
        const partner = m.customer_id === null ? undefined : partnerOf(sql, m.customer_id)
        // Someone taken out of every group keeps the group they filled in as.
        if (partner?.groupId) sql.exec('UPDATE shopkit_po_members SET group_id = ?, group_name = ? WHERE id = ?', partner.groupId, partner.group, m.id)
        const entries = entriesOf(sql, m.id).filter((e) => e.qty > 0)
        const priced = estimate(sql, find, cartLines(entries), { id: m.customer_id ?? 0, groupId: partner?.groupId ?? m.group_id })
        const normal = priceCart(find, cartLines(entries), null).lines
        entries.forEach((e, i) => sql.exec('UPDATE shopkit_po_entries SET est_price = ?, normal_price = ? WHERE id = ?', priced.prices[i]!, normal[i]!.price, e.id))
        sql.exec('UPDATE shopkit_po_members SET est_subtotal = ?, est_discount = ? WHERE id = ?', priced.subtotal, priced.discount, m.id)
      }
      sql.exec('UPDATE shopkit_po_periods SET settled_at = ? WHERE id = ?', now, period.id)
      mailPartners(sql, period, 'po_locked', (p) => p.total > 0, {}, now)
    }
  })
}

/** Periods shown to every visitor whose list is open now. Kept in memory until the next write; the clock is checked here. */
export function openStorePo(sql: SqlStorage, now = Date.now()): StorePo[] {
  const cache = storefrontCacheOf(sql)
  cache.po ??= !poListOn(sql) ? [] : sql.exec<{ id: number; code: string; name: string; opens_at: number; closes_at: number; ready_on: string | null }>(
    `SELECT id, code, name, opens_at, closes_at, ready_on FROM shopkit_po_periods WHERE status = 'published' AND visibility = 'store' ORDER BY closes_at`).toArray()
    .map((r) => ({
      code: r.code, name: r.name, opensAt: r.opens_at, closesAt: r.closes_at, readyOn: r.ready_on, timeZone: zone(sql),
      products: sql.exec<StorePo['products'][number]>(`SELECT p.name, CASE WHEN p.visibility = 'public' THEN p.slug END AS slug, p.price_min AS priceMin, p.price_max AS priceMax,
        (SELECT key FROM shopkit_product_images m WHERE m.product_id = p.id ORDER BY position LIMIT 1) AS image
        FROM shopkit_po_items i JOIN shopkit_products p ON p.id = i.product_id WHERE i.period_id = ? ORDER BY i.position`, r.id).toArray(),
    }))
  return cache.po.filter((p) => p.opensAt <= now && now < p.closesAt!).map(({ opensAt: _, ...p }) => p)
}
export const storePo = (sql: SqlStorage, code: string) => openStorePo(sql).find((p) => p.code === code) ?? null
