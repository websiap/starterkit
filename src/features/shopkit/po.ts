// PO List (pure): a period in which reseller groups fill in quantities first and pay when the goods are nearly ready.
// Here: its input, phases, what may change in each, and what publishing needs. Storage is in po-admin.ts.
import type { FieldErrors } from './contract'
import type { PaymentStatus } from './order'
import type { StoreProduct } from './picker'
import { addDays } from './report'

/** What staff set. Whether a published list is waiting, open, or closed follows from the clock (`poPhase`). */
export type PoStatus = 'draft' | 'published' | 'payment' | 'finished' | 'cancelled'
export type PoPhase = 'draft' | 'scheduled' | 'open' | 'closed' | 'payment' | 'finished' | 'cancelled'
export const PO_PHASE_LABELS: Record<PoPhase, string> = {
  draft: 'Draft', scheduled: 'Terjadwal', open: 'Pengisian dibuka', closed: 'Pengisian ditutup', payment: 'Masa bayar', finished: 'Selesai', cancelled: 'Dibatalkan',
}
/** Who sees an open period: only its groups, or every visitor of the store (with an invitation to become a reseller). */
export type PoVisibility = 'groups' | 'store'
export const PO_VISIBILITY_LABELS: Record<PoVisibility, string> = { groups: 'Hanya grup terpilih', store: 'Semua pengunjung toko' }

export type PoItemInput = { productId: number; quota: number | null; maxPerPartner: number | null }
/** `cancelReason`: why the store did not make it, or null. */
export type PoItem = PoItemInput & { code: string; name: string; image: string | null; cancelReason: string | null }
export type PoInput = {
  name: string; visibility: PoVisibility; groupIds: number[]
  opensAt: number | null; closesAt: number | null
  /** Plans, as store dates (`YYYY-MM-DD`): staff open payment by hand. */
  payFrom: string | null; payUntil: string | null; readyOn: string | null
  /** The most staff may take off a partner's list, as a percentage of its highest total. */
  reducePercent: number
  /** Days after the payment deadline before an unpaid partner is marked. */
  graceDays: number
  items: PoItemInput[]
}
export type PoPeriod = Omit<PoInput, 'items'> & {
  code: string; status: PoStatus; items: PoItem[]; cancelReason: string
  publishedAt: number | null; finishedAt: number | null; createdAt: number; updatedAt: number
}
export type PoSummary = Pick<PoPeriod, 'code' | 'name' | 'status' | 'visibility' | 'opensAt' | 'closesAt' | 'payUntil'> & { products: number; filled: number; groups: string[] }
/** `pay` opens payment with its final deadline, or moves the deadline once it is open. `cancel_item`: one product was not made. */
export type PoAction = { action: 'publish' } | { action: 'pay'; payUntil: string } | { action: 'finish' } | { action: 'cancel'; reason: string } | { action: 'cancel_item'; code: string; reason: string }
/** What staff do about one partner once payment is open. Only `extend` changes what the partner may do. */
export type PoFollow = { memberId: number } & (
  | { action: 'extend'; payUntil: string } | { action: 'warn'; note: string } | { action: 'move'; groupId: number; note: string } | { action: 'remove'; note: string })
export type PoStaffAction = 'warn' | 'move' | 'remove'
export const PO_ACTION_LABELS: Record<PoStaffAction, string> = { warn: 'Diberi peringatan', move: 'Dipindah grup', remove: 'Dikeluarkan dari grup' }

export const PO_CODE = /^PO-[A-Za-z0-9]{5}$/
export const PO_LIMITS = { name: 120, items: 100, groups: 100, qty: 1_000_000, graceDays: 60, reason: 500 } as const
export const PO_DEFAULTS = { reducePercent: 20, graceDays: 5 } as const

type Timed = { status: PoStatus; opensAt: number | null; closesAt: number | null }
export function poPhase({ status, opensAt, closesAt }: Timed, now: number): PoPhase {
  if (status !== 'published') return status
  if (closesAt !== null && now >= closesAt) return 'closed'
  return opensAt !== null && now < opensAt ? 'scheduled' : 'open'
}
/** Partners are committed or may commit: the feature cannot be turned off meanwhile. */
export const poRunning = (phase: PoPhase) => phase === 'open' || phase === 'closed' || phase === 'payment'
export const poEditable = (phase: PoPhase) => phase === 'draft' || phase === 'scheduled' || phase === 'open' || phase === 'closed'
export const poCancellable = (phase: PoPhase) => phase === 'scheduled' || phase === 'open' || phase === 'closed' || phase === 'payment'
/** A product may turn out not to be made once its quantities are known. */
export const poItemCancellable = (phase: PoPhase) => phase === 'closed' || phase === 'payment'

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const int = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
/** Null when empty, undefined when wrong. */
const time = (v: unknown) => (v === null || v === undefined ? null : int(v, 0, 8.64e15) ? v : undefined)
const limit = (v: unknown) => (v === null || v === undefined ? null : int(v, 1, PO_LIMITS.qty) ? v : undefined)
function date(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined
  const at = Date.parse(`${v}T00:00:00Z`)
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === v ? v : undefined
}

/** The form. A draft may leave out its schedule, groups, and products; `poMissing` says what publishing still needs. */
export function parsePo(value: unknown): { value: PoInput } | FieldErrors | null {
  if (!isRecord(value) || !Array.isArray(value.groupIds) || !Array.isArray(value.items)) return null
  if (value.visibility !== 'groups' && value.visibility !== 'store') return null
  const L = PO_LIMITS
  if (value.groupIds.length > L.groups || !value.groupIds.every((id) => int(id, 1, Number.MAX_SAFE_INTEGER))) return null
  const errors: Record<string, string> = {}
  const name = text(value.name)
  if (!name || name.length > L.name) errors.name = `Isi nama periode (maks. ${L.name} karakter).`
  const opensAt = time(value.opensAt), closesAt = time(value.closesAt)
  if (opensAt === undefined || closesAt === undefined) return null
  if (opensAt !== null && closesAt !== null && closesAt <= opensAt) errors.closesAt = 'Waktu tutup harus setelah waktu buka.'
  const payFrom = date(value.payFrom), payUntil = date(value.payUntil), readyOn = date(value.readyOn)
  if (payFrom === undefined) errors.payFrom = 'Isi tanggal yang benar.'
  if (payUntil === undefined) errors.payUntil = 'Isi tanggal yang benar.'
  else if (payFrom && payUntil && payUntil < payFrom) errors.payUntil = 'Batas bayar tidak boleh sebelum masa bayar dimulai.'
  if (readyOn === undefined) errors.readyOn = 'Isi tanggal yang benar.'
  if (!int(value.reducePercent, 0, 100)) errors.reducePercent = 'Isi persen 0 sampai 100.'
  if (!int(value.graceDays, 0, L.graceDays)) errors.graceDays = `Isi 0 sampai ${L.graceDays} hari.`
  const items: PoItemInput[] = []
  const seen = new Set<number>()
  if (value.items.length > L.items) errors.items = `Maks. ${L.items} produk.`
  for (const item of value.items.slice(0, L.items)) {
    if (!isRecord(item) || !int(item.productId, 1, Number.MAX_SAFE_INTEGER) || seen.has(item.productId)) return null
    seen.add(item.productId)
    const quota = limit(item.quota), maxPerPartner = limit(item.maxPerPartner)
    if (quota === undefined) errors[`quota:${item.productId}`] = 'Isi kuota mulai dari 1, atau kosongkan.'
    if (maxPerPartner === undefined) errors[`max:${item.productId}`] = 'Isi maksimal mulai dari 1, atau kosongkan.'
    else if (quota && maxPerPartner && maxPerPartner > quota) errors[`max:${item.productId}`] = 'Tidak boleh melebihi kuota.'
    items.push({ productId: item.productId, quota: quota ?? null, maxPerPartner: maxPerPartner ?? null })
  }
  if (Object.keys(errors).length) return { errors }
  return { value: {
    name, visibility: value.visibility, groupIds: [...new Set(value.groupIds as number[])], opensAt, closesAt, payFrom: payFrom!, payUntil: payUntil!, readyOn: readyOn!,
    reducePercent: value.reducePercent as number, graceDays: value.graceDays as number, items,
  } }
}

export function parsePoAction(value: unknown): { value: PoAction } | FieldErrors | null {
  if (!isRecord(value)) return null
  if (value.action === 'publish') return { value: { action: 'publish' } }
  if (value.action === 'pay') {
    const payUntil = date(value.payUntil)
    return payUntil ? { value: { action: 'pay', payUntil } } : { errors: { payUntil: 'Isi batas bayar.' } }
  }
  if (value.action === 'finish') return { value: { action: 'finish' } }
  if (value.action !== 'cancel' && value.action !== 'cancel_item') return null
  if (value.action === 'cancel_item' && !isCode(value.code)) return null
  const reason = text(value.reason)
  if (reason.length < 3 || reason.length > PO_LIMITS.reason) return { errors: { reason: `Isi alasan (3 sampai ${PO_LIMITS.reason} karakter).` } }
  return { value: value.action === 'cancel' ? { action: 'cancel', reason } : { action: 'cancel_item', code: value.code as string, reason } }
}

export function parsePoFollow(value: unknown): { value: PoFollow } | FieldErrors | null {
  if (!isRecord(value) || !int(value.memberId, 1, Number.MAX_SAFE_INTEGER)) return null
  const memberId = value.memberId
  if (value.action === 'extend') {
    const payUntil = date(value.payUntil)
    return payUntil ? { value: { memberId, action: 'extend', payUntil } } : { errors: { payUntil: 'Isi batas bayar.' } }
  }
  if (value.action !== 'warn' && value.action !== 'move' && value.action !== 'remove') return null
  const errors: Record<string, string> = {}
  const note = text(value.note)
  if (note.length < 3 || note.length > PO_LIMITS.reason) errors.note = `Isi catatan (3 sampai ${PO_LIMITS.reason} karakter).`
  if (value.action === 'move' && !int(value.groupId, 1, Number.MAX_SAFE_INTEGER)) errors.groupId = 'Pilih grup.'
  if (Object.keys(errors).length) return { errors }
  return { value: value.action === 'move' ? { memberId, action: 'move', groupId: value.groupId as number, note } : { memberId, action: value.action, note } }
}

/** What a period needs before partners may see it, by field. */
export function poMissing(p: Pick<PoInput, 'groupIds' | 'items' | 'opensAt' | 'closesAt' | 'payFrom' | 'payUntil'>): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!p.groupIds.length) errors.groupIds = 'Pilih minimal satu grup reseller.'
  if (!p.items.length) errors.items = 'Pilih minimal satu produk.'
  if (p.opensAt === null) errors.opensAt = 'Isi waktu pengisian dibuka.'
  if (p.closesAt === null) errors.closesAt = 'Isi waktu pengisian ditutup.'
  if (p.payFrom === null) errors.payFrom = 'Isi rencana mulai masa bayar.'
  if (p.payUntil === null) errors.payUntil = 'Isi rencana batas bayar.'
  return errors
}

/**
 * What may no longer change. Once the list is open, partners filled it in on these terms: its opening, reduction
 * limit, products, and groups stay (products and groups may be added). Once closed, the list itself is settled too.
 */
export function poLocked(phase: PoPhase, before: PoInput, after: PoInput): Record<string, string> {
  const errors: Record<string, string> = {}
  if (phase !== 'open' && phase !== 'closed') return errors
  const closed = phase === 'closed'
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const sorted = (ids: number[]) => [...ids].sort((a, b) => a - b)
  if (before.opensAt !== after.opensAt) errors.opensAt = 'Pengisian sudah dibuka.'
  if (before.reducePercent !== after.reducePercent) errors.reducePercent = 'Tidak bisa diubah setelah pengisian dibuka.'
  if (closed) {
    if (before.closesAt !== after.closesAt) errors.closesAt = 'Pengisian sudah ditutup.'
    if (!same(sorted(before.groupIds), sorted(after.groupIds))) errors.groupIds = 'Tidak bisa diubah setelah pengisian ditutup.'
    const byProduct = (items: PoItemInput[]) => items.map((i) => [i.productId, i.quota, i.maxPerPartner]).sort((a, b) => a[0]! - b[0]!)
    if (!same(byProduct(before.items), byProduct(after.items))) errors.items = 'Tidak bisa diubah setelah pengisian ditutup.'
  } else {
    if (before.groupIds.some((id) => !after.groupIds.includes(id))) errors.groupIds = 'Grup yang sudah ikut tidak bisa dikeluarkan.'
    if (before.items.some((i) => !after.items.some((j) => j.productId === i.productId))) errors.items = 'Produk yang sudah dibuka tidak bisa dikeluarkan.'
  }
  return errors
}

// Partners' lists.

export type PoFillLine = { code: string; combo: number[]; from: number; qty: number }
export type PoReduceInput = { entryId: number; from: number; qty: number; reason: string }
export type PoWantInput = { code: string; combo: number[]; wanted: number }
export type PoEstimate = { subtotal: number; discount: number; total: number }
/** `actor`: the staff member, or null for the partner. Only `qty` has quantities; partners never see `staff`. */
export type PoEvent = { kind: 'qty' | 'extend' | 'staff'; label: string; from: number; to: number; reason: string; actor: string | null; at: number }
type PoDates = Pick<PoPeriod, 'code' | 'name' | 'opensAt' | 'closesAt' | 'payFrom' | 'payUntil' | 'readyOn'> & { phase: PoPhase; timeZone: string }
/** A period in "PO Saya". */
export type PoMine = PoDates & { total: number }
export type PoEntry = { code: string; name: string; combo: number[]; variant: string; qty: number; wanted: number
  /** In orders that stand, and in paid ones. */
  ordered: number; paid: number; refunded: number
  /** Why the store did not make it, or null. */
  cancelled: string | null }
/** One order made from a list. */
export type PoOrder = { number: string; url: string; qty: number; status: PaymentStatus; at: number }
/** A partner's own list, `payUntil` with their own extension. `left` and `max` count every variation of a product together; null without a limit. */
export type PoListView = PoDates & {
  canFill: boolean; cancelReason: string; group: string
  products: { product: StoreProduct; left: number | null; max: number | null }[]
  /** Payment is open and its deadline has not passed. */
  canPay: boolean; orders: PoOrder[]
  entries: PoEntry[]; total: number; estimate: PoEstimate | null; events: PoEvent[]
}
/** What every visitor may see of a period shown in the store: no group prices, quotas, or quantities. */
export type StorePo = Pick<PoPeriod, 'code' | 'name' | 'closesAt' | 'readyOn'> & {
  timeZone: string; products: { name: string; slug: string | null; image: string | null; priceMin: number | null; priceMax: number | null }[]
}
export type PoPartner = {
  id: number; customer: string | null; name: string; group: string; total: number; peak: number
  /** How many more staff may take off. */
  reducible: number
  entries: { id: number; itemCode: string; name: string; variant: string; qty: number; wanted: number; paid: number; refunded: number; cancelled: boolean }[]
  events: PoEvent[]
  orders: PoStaffOrder[]
  /** Their own later deadline, or null. */
  extended: string | null
  progress: PoProgress
  /** Null when nothing is owed: an empty list, or only products the store cancelled. */
  status: PoPayStatus | null
  /** Not paid in full after the grace days; `overdue` while staff did nothing about it yet ("Bisa ditindak"). */
  late: boolean; overdue: boolean
  action: { kind: PoStaffAction; note: string; actor: string; at: number } | null
}
export type PoStaffOrder = { number: string; qty: number; status: PaymentStatus; at: number }
/** Pieces of a list without cancelled products: `due` = paid + refunded + waiting (in unpaid orders) + left (in no order). */
export type PoProgress = { due: number; paid: number; refunded: number; waiting: number; left: number }
export type PoPayStatus = 'paid' | 'waiting' | 'partial' | 'none'
export const PO_PAY_LABELS: Record<PoPayStatus, string> = { paid: 'Lunas', waiting: 'Menunggu bayar', partial: 'Sebagian', none: 'Belum checkout' }
export function poPayStatus({ due, paid, refunded, waiting }: PoProgress): PoPayStatus | null {
  if (due === 0) return null
  if (paid + refunded >= due) return 'paid'
  return paid + refunded > 0 ? 'partial' : waiting > 0 ? 'waiting' : 'none'
}
/** The last day a partner may pay: the period's, or their own when that is later. */
export const poDeadline = (payUntil: string | null, extended: string | null) => extended && (!payUntil || extended > payUntil) ? extended : payUntil
/** Whether the grace days after the deadline are over. */
export const poLate = (deadline: string | null, graceDays: number, today: string) => deadline !== null && today > addDays(deadline, graceDays)
export type PoRecap = { period: PoPeriod; products: { code: string; name: string; quota: number | null; filled: number; wanted: number; paid: number; cancelReason: string | null }[]; partners: PoPartner[] }

export const PO_FILL_MAX_LINES = 500
export const entryKey = (code: string, combo: number[]) => [code, ...combo].join(':')
/** What staff may still take off a list: a share of its highest total, rounded down, less what they took before. */
export const poReducible = (peak: number, reduced: number, percent: number) => Math.max(0, Math.floor((peak * percent) / 100) - reduced)

const isCombo = (v: unknown): v is number[] => Array.isArray(v) && v.length <= 3 && v.every((ref) => Number.isInteger(ref))
const isCode = (v: unknown): v is string => typeof v === 'string' && v.length <= 40

/** A partner's additions: each line's quantity as the page showed it (`from`) and as it should become. */
export function parsePoFill(value: unknown): PoFillLine[] | null {
  if (!isRecord(value) || !Array.isArray(value.lines) || !value.lines.length || value.lines.length > PO_FILL_MAX_LINES) return null
  const seen = new Set<string>()
  const lines: PoFillLine[] = []
  for (const l of value.lines) {
    if (!isRecord(l) || !isCode(l.code) || !isCombo(l.combo) || !int(l.from, 0, PO_LIMITS.qty) || !int(l.qty, 1, PO_LIMITS.qty)) return null
    const key = entryKey(l.code, l.combo)
    if (seen.has(key)) return null
    seen.add(key)
    lines.push({ code: l.code, combo: l.combo, from: l.from, qty: l.qty })
  }
  return lines
}
export function parsePoWant(value: unknown): PoWantInput | null {
  return isRecord(value) && isCode(value.code) && isCombo(value.combo) && int(value.wanted, 0, PO_LIMITS.qty) ? { code: value.code, combo: value.combo, wanted: value.wanted } : null
}
export function parsePoReduce(value: unknown): { value: PoReduceInput } | FieldErrors | null {
  if (!isRecord(value) || !int(value.entryId, 1, Number.MAX_SAFE_INTEGER) || !int(value.from, 1, PO_LIMITS.qty)) return null
  const errors: Record<string, string> = {}
  if (!int(value.qty, 0, value.from - 1)) errors.qty = `Isi jumlah baru, 0 sampai ${value.from - 1}.`
  const reason = text(value.reason)
  if (reason.length < 3 || reason.length > PO_LIMITS.reason) errors.reason = `Isi alasan (3 sampai ${PO_LIMITS.reason} karakter).`
  return Object.keys(errors).length ? { errors } : { value: { entryId: value.entryId, from: value.from, qty: value.qty as number, reason } }
}
