// PO List (pure): a period in which reseller groups fill in quantities first and pay when the goods are nearly ready.
// Here: its input, phases, what may change in each, and what publishing needs. Storage is in po-admin.ts.
import type { FieldErrors } from './contract'

/** What staff set. Whether a published list is waiting, open, or closed follows from the clock (`poPhase`). */
export type PoStatus = 'draft' | 'published' | 'payment' | 'finished' | 'cancelled'
export type PoPhase = 'draft' | 'scheduled' | 'open' | 'closed' | 'payment' | 'finished' | 'cancelled'
export const PO_PHASE_LABELS: Record<PoPhase, string> = {
  draft: 'Draft', scheduled: 'Terjadwal', open: 'List dibuka', closed: 'List ditutup', payment: 'Masa bayar', finished: 'Selesai', cancelled: 'Dibatalkan',
}
/** Who sees an open period: only its groups, or every visitor of the store (with an invitation to become a reseller). */
export type PoVisibility = 'groups' | 'store'
export const PO_VISIBILITY_LABELS: Record<PoVisibility, string> = { groups: 'Hanya grup terpilih', store: 'Semua pengunjung toko' }

export type PoItemInput = { productId: number; quota: number | null; maxPerPartner: number | null }
export type PoItem = PoItemInput & { code: string; name: string; image: string | null }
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
  publishedAt: number | null; createdAt: number; updatedAt: number
}
export type PoSummary = Pick<PoPeriod, 'code' | 'name' | 'status' | 'visibility' | 'opensAt' | 'closesAt' | 'payUntil'> & { products: number; groups: string[] }
export type PoAction = { action: 'publish' } | { action: 'cancel'; reason: string }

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
export const poCancellable = (phase: PoPhase) => phase === 'scheduled' || phase === 'open' || phase === 'closed'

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
  if (value.action !== 'cancel') return null
  const reason = text(value.reason)
  if (reason.length < 3 || reason.length > PO_LIMITS.reason) return { errors: { reason: `Isi alasan (3 sampai ${PO_LIMITS.reason} karakter).` } }
  return { value: { action: 'cancel', reason } }
}

/** What a period needs before partners may see it, by field. */
export function poMissing(p: Pick<PoInput, 'groupIds' | 'items' | 'opensAt' | 'closesAt' | 'payFrom' | 'payUntil'>): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!p.groupIds.length) errors.groupIds = 'Pilih minimal satu grup reseller.'
  if (!p.items.length) errors.items = 'Pilih minimal satu produk.'
  if (p.opensAt === null) errors.opensAt = 'Isi waktu list dibuka.'
  if (p.closesAt === null) errors.closesAt = 'Isi waktu list ditutup.'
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
  if (before.opensAt !== after.opensAt) errors.opensAt = 'List sudah dibuka.'
  if (before.reducePercent !== after.reducePercent) errors.reducePercent = 'Tidak bisa diubah setelah list dibuka.'
  if (closed) {
    if (before.closesAt !== after.closesAt) errors.closesAt = 'List sudah ditutup.'
    if (!same(sorted(before.groupIds), sorted(after.groupIds))) errors.groupIds = 'Tidak bisa diubah setelah list ditutup.'
    const byProduct = (items: PoItemInput[]) => items.map((i) => [i.productId, i.quota, i.maxPerPartner]).sort((a, b) => a[0]! - b[0]!)
    if (!same(byProduct(before.items), byProduct(after.items))) errors.items = 'Tidak bisa diubah setelah list ditutup.'
  } else {
    if (before.groupIds.some((id) => !after.groupIds.includes(id))) errors.groupIds = 'Grup yang sudah ikut tidak bisa dikeluarkan.'
    if (before.items.some((i) => !after.items.some((j) => j.productId === i.productId))) errors.items = 'Produk yang sudah dibuka tidak bisa dikeluarkan.'
  }
  return errors
}
