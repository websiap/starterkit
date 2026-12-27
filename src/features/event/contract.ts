// Shared by the browser and the server: no React, Hono, or database imports. Times travel as UTC ISO strings; forms
// send local times (`YYYY-MM-DDTHH:MM` in the event's time zone) and the server converts them (recurrence.ts).
import { dayValue, isTimezone, parseRule, type RecurrenceRule, type Timezone } from './recurrence'
import type { EntryPrices } from './availability'
import type { TaxFeeKind, TaxFeeRule } from './pricing'
import { CHECKED, CONDITION_TYPES, CHOICE_TYPES, QUESTION_TYPES, type Answers, type Question, type QuestionType } from './answers'

export type EventStatus = 'draft' | 'live' | 'archived'
export type EventKind = 'single' | 'recurring'
export type LocationType = 'venue' | 'online'
/** The event list's tabs. "Berakhir" is computed: not archived, and its last date has ended. */
export type EventTab = 'mendatang' | 'berakhir' | 'arsip'

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = { draft: 'Draf', live: 'Aktif', archived: 'Arsip' }
export const EVENT_CATEGORIES = ['Seminar', 'Workshop', 'Pelatihan', 'Konferensi', 'Kajian', 'Komunitas', 'Olahraga', 'Musik', 'Pameran', 'Lainnya'] as const

export type Venue = { name: string; address: string; maps_url: string }

export type EventSummary = {
  id: number
  slug: string
  title: string
  status: EventStatus
  kind: EventKind
  location_type: LocationType
  venue_name: string
  cover_key: string | null
  timezone: Timezone
  /** The next date that has not ended, or the last one when all have. */
  next_starts_at: string | null
  last_ends_at: string | null
  /** A one-off event whose date is cancelled. Its times above are the ones it had. */
  cancelled: boolean
  date_count: number
  /** Ticket types that let someone in; `product_count` are the extras (shirts, parking). */
  ticket_count: number
  product_count: number
}

export type EventDetail = EventSummary & {
  description: string
  category: string
  venue_address: string
  maps_url: string
  online_url: string
  online_note: string
  recurrence: RecurrenceRule | null
  /** A one-off event's date (its only one). */
  single_date: EventDate | null
  setup_dismissed: boolean
  settings: EventSettings
  design: EventDesign
  ticket_design: TicketDesign
  /** Duitku is set up for the organizer (merchant code and key). */
  duitku_ready: boolean
  /** SMTP is set up: buyers get emails about their orders. */
  mail_ready: boolean
  /** Some ticket may cost money (paid, tiered, or donation), so buyers need a way to pay. */
  has_paid_tickets: boolean
  /** Orders in the Pesanan list, and attendees holding a ticket: the navigation's badges. */
  orders: number
  attendees: number
  published_at: string | null
  created_at: string
  updated_at: string
}

export type DateStatus = 'active' | 'cancelled'
export type EventDate = {
  id: number
  event_id: number
  starts_at: string
  ends_at: string
  label: string | null
  capacity: number | null
  status: DateStatus
  generated: boolean
  customized: boolean
}

export type Location = Venue & { id: number; event_count: number }

export const LIMITS = { title: 150, description: 20_000, slug: 80, venueName: 120, address: 300, url: 500, note: 1000, label: 60 } as const

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, max: number): string | null => typeof value === 'string' && value.trim().length <= max ? value.trim() : value === undefined || value === null ? '' : null
const httpUrl = (value: string) => value === '' || /^https?:\/\/\S+$/i.test(value)
const LOCAL = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/

/** `YYYY-MM-DDTHH:MM` local time → its parts, or null. */
export function parseLocal(value: unknown): { day: string; time: string } | null {
  if (typeof value !== 'string') return null
  const match = LOCAL.exec(value)
  if (!match || Number.isNaN(dayValue(match[1]!)) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(match[2]!)) return null
  return { day: match[1]!, time: match[2]! }
}

/** Lowercase words joined by dashes, from any title. Empty when nothing usable is left. */
export function slugify(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, LIMITS.slug).replace(/-+$/, '')
}

export type CreateEventInput = {
  title: string
  category: string
  description: string
  kind: EventKind
  timezone: Timezone
  /** One-off events: local start and optional end. */
  starts_at?: string
  ends_at?: string
}

/** Validates the create dialog. Returns an error message (Indonesian) or the input. */
export function parseCreateEvent(value: unknown): CreateEventInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const title = text(value.title, LIMITS.title)
  if (!title) return `Isi nama acara (maks. ${LIMITS.title} karakter).`
  const category = text(value.category, 40)
  const description = text(value.description, LIMITS.description)
  if (category === null || description === null) return 'Kategori atau deskripsi terlalu panjang.'
  if (value.kind !== 'single' && value.kind !== 'recurring') return 'Pilih jenis acara: sekali atau berulang.'
  if (!isTimezone(value.timezone)) return 'Pilih zona waktu.'
  const input: CreateEventInput = { title, category, description, kind: value.kind, timezone: value.timezone }
  if (value.kind === 'single') {
    const range = parseRange(value.starts_at, value.ends_at)
    if (typeof range === 'string') return range
    input.starts_at = value.starts_at as string
    if (value.ends_at) input.ends_at = value.ends_at as string
  }
  return input
}

/** A local start and an optional local end after it. */
export function parseRange(start: unknown, end: unknown): true | string {
  const from = parseLocal(start)
  if (!from) return 'Isi tanggal dan jam mulai.'
  if (end === undefined || end === null || end === '') return true
  const to = parseLocal(end)
  if (!to) return 'Tanggal dan jam selesai tidak valid.'
  if (`${to.day}T${to.time}` <= `${from.day}T${from.time}`) return 'Waktu selesai harus setelah waktu mulai.'
  return true
}

/** What the organizer answers when a date with orders moves (SPEC: "Moving or cancelling a date"). */
export type MoveInput = { /** Tell the buyers. */ notify: boolean; reason: string; /** The last day (YYYY-MM-DD, event time zone) to ask for a refund, or null for no offer. */ refund_until: string | null }
export const MAX_REASON = 300
/** Days a buyer gets by default to say they cannot attend. */
export const REFUND_DAYS = 7

/** `move` in the body of every request that can change a date's time. Null when it was not sent. */
export function parseMove(value: unknown): MoveInput | null | string {
  if (value === undefined || value === null) return null
  if (!isRecord(value) || typeof value.notify !== 'boolean') return 'Data perubahan jadwal tidak valid.'
  const reason = text(value.reason, MAX_REASON)
  if (reason === null) return `Alasan maks. ${MAX_REASON} karakter.`
  if (!value.notify) return { notify: false, reason, refund_until: null }
  if (!reason) return 'Tulis alasan perubahan jadwal untuk pembeli.'
  const until = value.refund_until ?? null
  if (until !== null && (typeof until !== 'string' || Number.isNaN(dayValue(until)))) return 'Isi hari terakhir meminta refund.'
  return { notify: true, reason, refund_until: until }
}

/** What a move or cancellation of some dates touches: the orders that hold units there now. */
export type DateImpact = {
  orders: number; attendees: number; checked_in: number
  /** Orders with money to return, and how much. The others are free, unpaid, or refunded in full. */
  paid: number; refund_total: number
  /** Buyers who say they sent a transfer that nobody confirmed. */
  reported: number
  /** Orders email cannot reach, when buyers are told of a move or of a cancellation. */
  unreachable: { moved: number; cancelled: number }
  /** What has its own fixed time and does not move along. */
  fixed: { tickets: FixedTime[]; lists: FixedTime[]; promos: FixedTime[] }
}
export type FixedTime = { name: string; from: string | null; to: string | null }

type Times = { starts_at: string; ends_at: string }
/** A move or cancellation whose buyers email could not all reach. */
export type DateChange = { id: number; kind: 'moved' | 'cancelled'; date_id: number; from: Times; to: Times; reason: string; created_at: string; contacts: number; /** Of those, the ones nobody has marked as contacted. */ waiting: number }
export type ChangeContact = { order_id: number; code: string; token: string; name: string; phone: string; email: string; from: Times; refund_until: string | null; /** Money to return if the order ends. */ refund: number; /** Who marked the buyer as told, and when. */ contacted: { by: string; at: string } | null }

/** Where a buyer wants their money (SPEC: "Refund destination"). Only for Pengelola. */
export type RefundTarget = { bank: string; number: string; holder: string }
export function parseRefundTarget(value: unknown): RefundTarget | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const bank = text(value.bank, 60)
  const holder = text(value.holder, 100)
  const number = typeof value.number === 'string' ? value.number.replace(/[\s.+-]/g, '') : ''
  if (!bank) return 'Isi nama bank atau e-wallet.'
  if (!/^\d{5,30}$/.test(number)) return 'Isi nomor rekening atau nomor e-wallet dengan angka saja.'
  if (!holder) return 'Isi nama pemilik rekening.'
  return { bank, number, holder }
}

/** The sections of Pengaturan acara that phase 1 edits; every field optional, validated when present. */
export type EventPatch = {
  title?: string
  slug?: string
  category?: string
  description?: string
  timezone?: Timezone
  starts_at?: string
  ends_at?: string | null
  location_type?: LocationType
  venue_name?: string
  venue_address?: string
  maps_url?: string
  online_url?: string
  online_note?: string
  kind?: EventKind
  setup_dismissed?: boolean
  settings?: EventSettings
  /** With `starts_at`, when the date has orders. */
  move?: MoveInput
}

export function parseEventPatch(value: unknown): EventPatch | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const patch: EventPatch = {}
  const strings: [keyof EventPatch, number][] = [['title', LIMITS.title], ['category', 40], ['description', LIMITS.description], ['venue_name', LIMITS.venueName], ['venue_address', LIMITS.address], ['maps_url', LIMITS.url], ['online_url', LIMITS.url], ['online_note', LIMITS.note]]
  for (const [key, max] of strings) {
    if (value[key] === undefined) continue
    const v = text(value[key], max)
    if (v === null) return 'Ada isian yang terlalu panjang.'
    ;(patch as Record<string, unknown>)[key] = v
  }
  if (patch.title === '') return 'Nama acara wajib diisi.'
  if ((patch.maps_url && !httpUrl(patch.maps_url)) || (patch.online_url && !httpUrl(patch.online_url))) return 'Tautan harus diawali https://.'
  if (value.slug !== undefined) {
    if (typeof value.slug !== 'string' || slugify(value.slug) !== value.slug || !value.slug) return 'Alamat halaman hanya huruf kecil, angka, dan tanda hubung.'
    patch.slug = value.slug
  }
  if (value.timezone !== undefined) { if (!isTimezone(value.timezone)) return 'Zona waktu tidak valid.'; patch.timezone = value.timezone }
  if (value.location_type !== undefined) { if (value.location_type !== 'venue' && value.location_type !== 'online') return 'Jenis lokasi tidak valid.'; patch.location_type = value.location_type }
  if (value.kind !== undefined) { if (value.kind !== 'single' && value.kind !== 'recurring') return 'Jenis acara tidak valid.'; patch.kind = value.kind }
  if (value.starts_at !== undefined) {
    const range = parseRange(value.starts_at, value.ends_at)
    if (typeof range === 'string') return range
    patch.starts_at = value.starts_at as string
    patch.ends_at = (value.ends_at as string | null | undefined) || null
    const move = parseMove(value.move)
    if (typeof move === 'string') return move
    if (move) patch.move = move
  }
  if (value.setup_dismissed !== undefined) { if (typeof value.setup_dismissed !== 'boolean') return 'Data tidak valid.'; patch.setup_dismissed = value.setup_dismissed }
  if (value.settings !== undefined) { const settings = parseEventSettings(value.settings); if (typeof settings === 'string') return settings; patch.settings = settings }
  return patch
}

export type LocationInput = Venue
export function parseLocation(value: unknown): LocationInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const name = text(value.name, LIMITS.venueName)
  const address = text(value.address, LIMITS.address)
  const maps_url = text(value.maps_url, LIMITS.url)
  if (!name) return `Isi nama tempat (maks. ${LIMITS.venueName} karakter).`
  if (address === null || maps_url === null) return 'Alamat atau tautan terlalu panjang.'
  if (!httpUrl(maps_url)) return 'Tautan peta harus diawali https://.'
  return { name, address, maps_url }
}

export type DateInput = { starts_at: string; ends_at: string | null; label: string | null; capacity: number | null; move?: MoveInput | null }
export function parseDateInput(value: unknown): DateInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const range = parseRange(value.starts_at, value.ends_at)
  if (typeof range === 'string') return range
  const label = text(value.label, LIMITS.label)
  if (label === null) return `Label maks. ${LIMITS.label} karakter.`
  const capacity = value.capacity === null || value.capacity === undefined || value.capacity === '' ? null : value.capacity
  if (capacity !== null && !(Number.isInteger(capacity) && (capacity as number) >= 0 && (capacity as number) <= 1_000_000)) return 'Kapasitas harus bilangan bulat 0 atau lebih.'
  const move = parseMove(value.move)
  if (typeof move === 'string') return move
  return { starts_at: value.starts_at as string, ends_at: (value.ends_at as string) || null, label: label || null, capacity: capacity as number | null, move }
}

export type BulkDateAction =
  | { action: 'capacity'; capacity: number | null }
  | { action: 'shift'; minutes: number; move?: MoveInput | null }
  | { action: 'duration'; minutes: number; move?: MoveInput | null }
  /** `confirmed`: the organizer saw what happens to the orders. `reason` is for the buyers: required when there are orders. */
  | { action: 'cancel'; confirmed?: boolean; reason?: string }
  | { action: 'reopen' }

export function parseBulk(value: unknown): { ids: number[]; change: BulkDateAction } | string {
  if (!isRecord(value) || !Array.isArray(value.ids) || value.ids.length === 0 || value.ids.length > 500 || value.ids.some((id) => !Number.isSafeInteger(id) || (id as number) < 1)) return 'Pilih tanggal yang akan diubah.'
  const ids = value.ids as number[]
  const c = value.change
  if (!isRecord(c)) return 'Pilih perubahan.'
  if (c.action === 'capacity' && (c.capacity === null || (Number.isInteger(c.capacity) && (c.capacity as number) >= 0))) return { ids, change: { action: 'capacity', capacity: c.capacity as number | null } }
  const move = parseMove(c.move)
  if (typeof move === 'string') return move
  if (c.action === 'shift' && Number.isInteger(c.minutes) && c.minutes !== 0 && Math.abs(c.minutes as number) <= 7 * 24 * 60) return { ids, change: { action: 'shift', minutes: c.minutes as number, move } }
  if (c.action === 'duration' && Number.isInteger(c.minutes) && (c.minutes as number) > 0 && (c.minutes as number) <= 7 * 24 * 60) return { ids, change: { action: 'duration', minutes: c.minutes as number, move } }
  if (c.action === 'cancel') {
    const reason = text(c.reason, MAX_REASON)
    return reason === null ? `Alasan maks. ${MAX_REASON} karakter.` : { ids, change: { action: 'cancel', confirmed: c.confirmed === true, reason } }
  }
  if (c.action === 'reopen') return { ids, change: { action: 'reopen' } }
  return 'Perubahan tidak valid.'
}

export { parseRule }

// Tickets and products (SPEC: "Tiket & produk"). Money is integer rupiah. Sale times travel as local
// `YYYY-MM-DDTHH:MM` in the event's time zone, like dates.

export type TicketKind = 'ticket' | 'product'
export type PriceType = 'paid' | 'free' | 'donation' | 'tiered'
export const PRICE_TYPE_LABELS: Record<PriceType, string> = { paid: 'Berbayar', free: 'Gratis', donation: 'Donasi', tiered: 'Bertingkat' }

export type TicketTier = { id?: number; name: string; price: number; quantity: number | null; hidden: boolean }

export type TicketType = {
  id: number
  event_id: number
  category_id: number
  name: string
  description: string
  kind: TicketKind
  price_type: PriceType
  price: number
  min_donation: number
  quantity: number | null
  quantity_scope: 'per_date' | 'total'
  min_per_order: number
  max_per_order: number
  sale_starts_at: string | null
  sale_ends_at: string | null
  hide_before_sale: boolean
  hide_after_sale: boolean
  hide_when_sold_out: boolean
  show_remaining: boolean
  collapsed: boolean
  highlighted: boolean
  highlight_note: string
  hidden: boolean
  requires_promo: boolean
  paused: boolean
  release_tiers_in_order: boolean
  sort: number
  tiers: TicketTier[]
  /** Taxes and fees added to its price (organizer-wide rules). */
  tax_fee_ids: number[]
  /** Units in orders that hold or used them (orders arrive in phase 2). */
  sold: number
}

export type TicketCategory = { id: number; event_id: number; name: string; description: string; hidden: boolean; sort: number; tickets: TicketType[] }

export type TicketInput = Omit<TicketType, 'id' | 'event_id' | 'sort' | 'sold' | 'sale_starts_at' | 'sale_ends_at' | 'tax_fee_ids'> & {
  /** Absent: a new ticket gets the rules marked "Tambahkan otomatis", an existing one keeps its own. */
  tax_fee_ids?: number[]
  /** Local times in the event's time zone, or null. */
  sale_starts_at: string | null
  sale_ends_at: string | null
}

export const MAX_PRICE = 100_000_000
const BOOLEAN_FIELDS = ['hide_before_sale', 'hide_after_sale', 'hide_when_sold_out', 'show_remaining', 'collapsed', 'highlighted', 'hidden', 'requires_promo', 'paused', 'release_tiers_in_order'] as const
const money = (value: unknown) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_PRICE
const count = (value: unknown, min = 0) => Number.isInteger(value) && (value as number) >= min && (value as number) <= 1_000_000

/** Validates the ticket sheet. Returns an error message or the input. */
export function parseTicket(value: unknown): TicketInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const name = text(value.name, 100)
  if (!name) return 'Isi nama tiket (maks. 100 karakter).'
  const description = text(value.description, 5000)
  const highlight_note = text(value.highlight_note, 60)
  if (description === null || highlight_note === null) return 'Deskripsi atau pesan sorotan terlalu panjang.'
  if (!Number.isSafeInteger(value.category_id)) return 'Pilih kategori.'
  if (value.kind !== 'ticket' && value.kind !== 'product') return 'Pilih jenis: tiket atau produk.'
  if (!['paid', 'free', 'donation', 'tiered'].includes(value.price_type as string)) return 'Pilih jenis harga.'
  const price_type = value.price_type as PriceType
  const price = price_type === 'paid' ? value.price : 0
  if (!money(price) || (price_type === 'paid' && (price as number) < 1)) return 'Isi harga dalam rupiah (lebih dari 0).'
  const min_donation = price_type === 'donation' ? value.min_donation ?? 0 : 0
  if (!money(min_donation)) return 'Donasi minimum tidak valid.'
  const quantity = value.quantity === null || value.quantity === undefined || value.quantity === '' ? null : value.quantity
  if (quantity !== null && !count(quantity)) return 'Jumlah tersedia harus bilangan bulat 0 atau lebih.'
  if (value.quantity_scope !== 'per_date' && value.quantity_scope !== 'total') return 'Pilih berlaku per tanggal atau total.'
  if (!count(value.min_per_order, 1) || !count(value.max_per_order, 1) || (value.max_per_order as number) < (value.min_per_order as number)) return 'Batas per pesanan: minimum 1, maksimum tidak kurang dari minimum.'
  for (const key of ['sale_starts_at', 'sale_ends_at'] as const) {
    if (value[key] !== null && value[key] !== undefined && value[key] !== '' && !parseLocal(value[key])) return 'Periode penjualan tidak valid.'
  }
  const sale_starts_at = (value.sale_starts_at as string) || null
  const sale_ends_at = (value.sale_ends_at as string) || null
  if (sale_starts_at && sale_ends_at && sale_ends_at <= sale_starts_at) return 'Akhir penjualan harus setelah awal penjualan.'
  let tiers: TicketTier[] = []
  if (price_type === 'tiered') {
    if (!Array.isArray(value.tiers) || value.tiers.length < 1 || value.tiers.length > 20) return 'Tambahkan setidaknya satu tingkat harga.'
    for (const tier of value.tiers) {
      if (!isRecord(tier)) return 'Tingkat harga tidak valid.'
      const tierName = text(tier.name, 80)
      const tierQuantity = tier.quantity === null || tier.quantity === undefined || tier.quantity === '' ? null : tier.quantity
      if (!tierName || !money(tier.price) || (tierQuantity !== null && !count(tierQuantity)) || typeof (tier.hidden ?? false) !== 'boolean') return 'Setiap tingkat butuh nama, harga, dan jumlah yang valid.'
      tiers.push({ ...(Number.isSafeInteger(tier.id) ? { id: tier.id as number } : {}), name: tierName, price: tier.price as number, quantity: tierQuantity as number | null, hidden: (tier.hidden ?? false) as boolean })
    }
    if (value.release_tiers_in_order === true && tiers.slice(0, -1).some((tier) => tier.quantity === null)) return 'Jika tingkat dirilis berurutan, setiap tingkat kecuali yang terakhir butuh jumlah.'
  } else tiers = []
  const flags = Object.fromEntries(BOOLEAN_FIELDS.map((key) => [key, value[key] === true])) as Record<(typeof BOOLEAN_FIELDS)[number], boolean>
  let taxFeeIds: number[] | undefined
  if (value.tax_fee_ids !== undefined) {
    if (!Array.isArray(value.tax_fee_ids) || value.tax_fee_ids.length > 20 || value.tax_fee_ids.some((id) => !Number.isSafeInteger(id) || (id as number) < 1)) return 'Pilihan pajak & biaya tidak valid.'
    taxFeeIds = [...new Set(value.tax_fee_ids as number[])]
  }
  return {
    ...(taxFeeIds ? { tax_fee_ids: taxFeeIds } : {}),
    category_id: value.category_id as number, name, description, kind: value.kind, price_type, price: price as number, min_donation: min_donation as number,
    quantity: quantity as number | null, quantity_scope: value.quantity_scope, min_per_order: value.min_per_order as number, max_per_order: value.max_per_order as number,
    sale_starts_at, sale_ends_at, highlight_note, tiers, ...flags,
  }
}

export type CategoryInput = { name: string; description: string; hidden: boolean }
export function parseCategory(value: unknown): CategoryInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const name = text(value.name, 80)
  const description = text(value.description, 500)
  if (!name) return 'Isi nama kategori (maks. 80 karakter).'
  if (description === null) return 'Deskripsi kategori terlalu panjang.'
  return { name, description, hidden: value.hidden === true }
}

/** `{ ids: [3, 1, 2] }` in the new order. */
export function parseOrder(value: unknown): number[] | null {
  if (!isRecord(value) || !Array.isArray(value.ids) || value.ids.length === 0 || value.ids.length > 500) return null
  return value.ids.every((id) => Number.isSafeInteger(id) && (id as number) > 0) && new Set(value.ids).size === value.ids.length ? value.ids as number[] : null
}

/** A ticket on one date of a recurring event: shown or hidden, and its price or quantity for that date only. */
export type DateTicketSetting = { ticket_type_id: number; hidden: boolean; price: number | null; quantity: number | null }
export type DateTicketRow = DateTicketSetting & { name: string; price_type: PriceType; base_price: number; base_quantity: number | null; sold: number }

export function parseDateTickets(value: unknown): DateTicketSetting[] | string {
  if (!isRecord(value) || !Array.isArray(value.settings) || value.settings.length > 200) return 'Data tidak valid.'
  const settings: DateTicketSetting[] = []
  for (const s of value.settings) {
    if (!isRecord(s) || !Number.isSafeInteger(s.ticket_type_id) || typeof s.hidden !== 'boolean') return 'Data tidak valid.'
    if (s.price !== null && !money(s.price)) return 'Harga khusus tidak valid.'
    if (s.quantity !== null && !count(s.quantity)) return 'Jumlah khusus tidak valid.'
    settings.push({ ticket_type_id: s.ticket_type_id as number, hidden: s.hidden, price: s.price as number | null, quantity: s.quantity as number | null })
  }
  return settings
}

// Checkout and orders (SPEC: "Checkout", "Orders, attendees, check-ins").

export type OrderStatus = 'reserved' | 'awaiting_payment' | 'awaiting_transfer' | 'completed' | 'cancelled' | 'expired' | 'needs_refund'
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  reserved: 'Direservasi', awaiting_payment: 'Menunggu pembayaran', awaiting_transfer: 'Menunggu transfer', completed: 'Selesai',
  cancelled: 'Dibatalkan', expired: 'Kedaluwarsa', needs_refund: 'Perlu refund',
}

export type ReserveItem = { ticket_type_id: number; tier_id?: number; quantity: number; /** Donation amount per unit. */ amount?: number }
export type ReserveInput = { date_id: number; items: ReserveItem[]; /** A promo code the buyer entered. */ promo_code?: string }

export function parseReserve(value: unknown): ReserveInput | string {
  if (!isRecord(value) || !Number.isSafeInteger(value.date_id)) return 'Pilih tanggal.'
  if (!Array.isArray(value.items) || value.items.length === 0 || value.items.length > 50) return 'Pilih setidaknya satu tiket.'
  const items: ReserveItem[] = []
  for (const item of value.items) {
    if (!isRecord(item) || !Number.isSafeInteger(item.ticket_type_id) || !count(item.quantity, 1) || (item.quantity as number) > 100) return 'Jumlah tiket tidak valid.'
    if (item.tier_id !== undefined && !Number.isSafeInteger(item.tier_id)) return 'Tingkat harga tidak valid.'
    if (item.amount !== undefined && !money(item.amount)) return 'Nominal donasi tidak valid.'
    items.push({ ticket_type_id: item.ticket_type_id as number, quantity: item.quantity as number, ...(item.tier_id !== undefined ? { tier_id: item.tier_id as number } : {}), ...(item.amount !== undefined ? { amount: item.amount as number } : {}) })
  }
  const promo = value.promo_code === undefined || value.promo_code === null || value.promo_code === '' ? undefined : normalizePromo(value.promo_code)
  if (promo === null) return 'Kode promo tidak valid.'
  return { date_id: value.date_id as number, items, ...(promo ? { promo_code: promo } : {}) }
}

export type AttendeeInput = { name: string; email: string; phone: string }
/** Step 2. Answers are checked against the event's questions in the Durable Object. */
export type DetailsInput = { name: string; email: string; phone: string; attendees: (AttendeeInput & { answers?: Answers })[]; answers?: Answers }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Indonesian WhatsApp numbers: 08…, 628…, or +628…, 9 to 14 digits after the leading 0 or 62. */
export function normalizePhone(value: string): string | null {
  const digits = value.replace(/[\s\-().]/g, '')
  const match = /^(?:\+?62|0)(8\d{7,12})$/.exec(digits)
  return match ? `62${match[1]}` : null
}

export function parseDetails(value: unknown, attendeeCount: number): DetailsInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const name = text(value.name, 100)
  const email = text(value.email, 200)
  const phone = typeof value.phone === 'string' ? normalizePhone(value.phone) : null
  if (!name) return 'Isi nama pemesan.'
  if (!email || !EMAIL.test(email)) return 'Isi email yang valid.'
  if (!phone) return 'Isi nomor WhatsApp yang valid, mis. 0812xxxxxxx.'
  if (!Array.isArray(value.attendees) || value.attendees.length !== attendeeCount) return 'Lengkapi data setiap peserta.'
  const answers = parseAnswers(value.answers)
  if (answers === null) return 'Jawaban tidak valid.'
  const attendees: DetailsInput['attendees'] = []
  for (const [index, attendee] of value.attendees.entries()) {
    if (!isRecord(attendee)) return 'Data peserta tidak valid.'
    const attendeeName = text(attendee.name, 100)
    const attendeeEmail = text(attendee.email, 200)
    const rawPhone = typeof attendee.phone === 'string' ? attendee.phone.trim() : ''
    const attendeePhone = rawPhone ? normalizePhone(rawPhone) : ''
    if (!attendeeName) return `Isi nama peserta ${index + 1}.`
    if (attendeeEmail === null || (attendeeEmail && !EMAIL.test(attendeeEmail))) return `Email peserta ${index + 1} tidak valid.`
    if (attendeePhone === null) return `Nomor WhatsApp peserta ${index + 1} tidak valid.`
    const attendeeAnswers = parseAnswers(attendee.answers)
    if (attendeeAnswers === null) return `Jawaban peserta ${index + 1} tidak valid.`
    attendees.push({ name: attendeeName, email: attendeeEmail, phone: attendeePhone, answers: attendeeAnswers })
  }
  return { name, email: email.toLowerCase(), phone, attendees, answers }
}

/** The event as the public pages show it. Never carries the online link: only a completed order does. */
export type PublicEvent = {
  id: number; slug: string; title: string; description: string; category: string; kind: EventKind; status: EventStatus
  timezone: Timezone; location_type: LocationType; venue_name: string; venue_address: string; maps_url: string; cover_key: string | null
  dates: PublicDate[]
  /** A one-off event that was cancelled: the times it had. */
  cancelled: Times | null
  price_display: PriceDisplay
  design: EventDesign
  seo: { title: string; description: string; index: boolean }
}
export type PublicDate = { id: number; starts_at: string; ends_at: string; label: string | null; remaining: number | null }

export type PublicOrderItem = { id: number; ticket_type_id: number; name: string; kind: TicketKind; unit_price: number; quantity: number }
export type PublicAttendee = { code: string; name: string; ticket: string; status: 'active' | 'cancelled' }
export type PublicOrder = {
  code: string
  status: OrderStatus
  event: Pick<PublicEvent, 'title' | 'slug' | 'timezone' | 'location_type' | 'venue_name' | 'venue_address' | 'maps_url'> & { online_url: string; online_note: string }
  ticket_look: TicketLook
  date: { starts_at: string; ends_at: string; label: string | null }
  name: string; email: string; phone: string
  items: PublicOrderItem[]
  /** One per ticket unit, in order: what step 2 asks for. */
  slots: { item_id: number; ticket_type_id: number; ticket: string }[]
  /** The questions step 2 asks (not those hidden at checkout), in order. */
  questions: Question[]
  attendee_details: EventSettings['attendee_details']
  attendees: PublicAttendee[]
  subtotal: number; discount: number; total: number
  /** Taxes and fees by name, for the receipt. */
  charges: OrderCharge[]
  promo_code: string | null
  reserved_until: string | null
  created_at: string; completed_at: string | null
  /** Step 2 is done: the buyer and attendee details are saved. */
  details_done: boolean
  /** The buyer may still rename attendees (a confirmed order whose date has not started). */
  names_editable: boolean
  payment: PublicPayment
  /** The date moved since the buyer ordered: the schedule it had, and why. */
  moved: ScheduleNotice | null
  /** "Tidak bisa hadir": until when, and how much goes back (0: nothing was paid). */
  decline: { state: 'open' | 'passed' | 'checked_in'; until: string; refund: number } | null
  closed_by: ClosedBy | null
  /** The organizer's reason for cancelling the date. */
  closed_reason: string
  /** Money the organizer still has to return, and whether the buyer said where to. Never where. */
  refund_due: { amount: number; target_saved: boolean } | null
  /** Money already returned. */
  refunded: number
}
/** What ended an order besides a plain cancellation: its date was cancelled, or the buyer cannot attend the new one. */
export type ClosedBy = 'date' | 'buyer'
export type ScheduleNotice = { starts_at: string; ends_at: string; reason: string }

export type OrganizerPage = { title: string; upcoming: (Omit<EventSummary, 'ticket_count' | 'product_count' | 'cancelled'> & { prices: EntryPrices | null })[]; past: Pick<EventSummary, 'id' | 'slug' | 'title' | 'last_ends_at' | 'timezone'>[] }

// Per-event settings (Pengaturan acara > Checkout, Pembayaran), stored as JSON on the event.

export type EventSettings = {
  /** Minutes a reservation holds its tickets during checkout. */
  order_timeout_minutes: number
  /** Duitku (QRIS and other channels), when the organizer has set up Duitku. */
  duitku: boolean
  /** Transfer manual: tickets issued as unpaid, the organizer marks the order paid. */
  transfer: boolean
  /** This event's instructions; empty uses the organizer's default. */
  transfer_instructions: string
  /** Hours a transfer order holds its tickets, never past the start of its date. */
  transfer_hold_hours: number
  /** Check-in staff may let in attendees of unpaid transfer orders. */
  unpaid_checkin: boolean
  /** Ticket prices on the event page: with taxes and fees included, or the base price with them added at checkout. */
  price_display: PriceDisplay
  /** Step 2 asks each attendee's name and contact, or uses the buyer's for every ticket (faster checkout). */
  attendee_details: 'per_ticket' | 'buyer'
  /** Search engines and link previews: empty uses the event's title and description. */
  seo_title: string
  seo_description: string
  /** False adds "noindex" and leaves the event out of the sitemap. */
  seo_index: boolean
}
export type PriceDisplay = 'separate' | 'inclusive'

export const DEFAULT_EVENT_SETTINGS: EventSettings = {
  order_timeout_minutes: 15, duitku: true, transfer: false, transfer_instructions: '', transfer_hold_hours: 24, unpaid_checkin: false, price_display: 'separate', attendee_details: 'per_ticket',
  seo_title: '', seo_description: '', seo_index: true,
}

/** Saved settings over the defaults; unknown or invalid values fall back. */
export function eventSettings(json: string | null | undefined): EventSettings {
  let saved: Record<string, unknown> = {}
  try { const value: unknown = JSON.parse(json || '{}'); if (isRecord(value)) saved = value } catch { /* defaults */ }
  const merged = { ...DEFAULT_EVENT_SETTINGS }
  const parsed = parseEventSettings({ ...DEFAULT_EVENT_SETTINGS, ...saved })
  return typeof parsed === 'string' ? merged : parsed
}

export function parseEventSettings(value: unknown): EventSettings | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const { order_timeout_minutes, duitku, transfer, transfer_instructions, transfer_hold_hours, unpaid_checkin, price_display, attendee_details, seo_title, seo_description, seo_index } = value
  if (!Number.isInteger(order_timeout_minutes) || (order_timeout_minutes as number) < 5 || (order_timeout_minutes as number) > 60) return 'Batas waktu pesanan 5 sampai 60 menit.'
  if (!Number.isInteger(transfer_hold_hours) || (transfer_hold_hours as number) < 1 || (transfer_hold_hours as number) > 168) return 'Lama menahan tiket transfer 1 sampai 168 jam.'
  if (typeof duitku !== 'boolean' || typeof transfer !== 'boolean' || typeof unpaid_checkin !== 'boolean') return 'Data tidak valid.'
  const instructions = text(transfer_instructions, 2000)
  if (instructions === null) return 'Instruksi transfer maks. 2.000 karakter.'
  if (price_display !== 'separate' && price_display !== 'inclusive') return 'Pilih tampilan harga.'
  if (attendee_details !== 'per_ticket' && attendee_details !== 'buyer') return 'Pilih cara mengisi data peserta.'
  const seoTitle = text(seo_title, 70)
  const seoDescription = text(seo_description, 200)
  if (seoTitle === null || seoDescription === null) return 'Judul SEO maks. 70 karakter, deskripsi maks. 200.'
  if (typeof seo_index !== 'boolean') return 'Data tidak valid.'
  return { seo_title: seoTitle, seo_description: seoDescription, seo_index, order_timeout_minutes: order_timeout_minutes as number, duitku, transfer, transfer_instructions: instructions, transfer_hold_hours: transfer_hold_hours as number, unpaid_checkin, price_display, attendee_details }
}

export type PaymentMethod = 'qris' | 'pop' | 'transfer'
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = { qris: 'QRIS', pop: 'Transfer bank (VA) dan e-wallet', transfer: 'Transfer manual' }

/** What step 3 and the order page need about paying. Never carries credentials. */
export type PublicPayment = {
  methods: PaymentMethod[]
  /** The Duitku transaction in progress, if any. */
  current: { method: 'qris' | 'pop'; qr_string: string; reference: string; expires_at: string; pop_script: string } | null
  /** For transfer manual: the instructions, and when the buyer said they paid. */
  transfer_instructions: string
  reported_at: string | null
}

// Orders and attendees for the organizer (SPEC: "Pesanan", "Peserta").

export type RefundState = 'none' | 'partial' | 'full'
export type OrderSource = 'online' | 'manual'
export type PaidBy = 'duitku' | 'transfer' | 'cash' | 'free'
export const PAID_BY_LABELS: Record<PaidBy, string> = { duitku: 'Duitku', transfer: 'Transfer', cash: 'Tunai', free: 'Gratis' }

export type OrderSummary = {
  id: number
  code: string
  name: string
  email: string
  phone: string
  /** As it stands now: a waiting order past its time reads as expired. */
  status: OrderStatus
  subtotal: number; discount: number; tax: number; fee: number; total: number; refunded: number
  refund: RefundState
  /** Units in the order (tickets and products). */
  units: number
  payment_method: PaidBy | null
  payment_reported_at: string | null
  reserved_until: string | null
  source: OrderSource
  date_id: number
  date_starts_at: string
  created_at: string
}

export type OrderLogEntry = { id: number; action: string; actor: string; detail: string; created_at: string }
/** The emails a buyer gets about an order. */
export const ORDER_MAIL_LABELS = { completed: 'Pesanan selesai', transfer: 'Instruksi transfer', cancelled: 'Pesanan dibatalkan', refunded: 'Pengembalian dana', needs_refund: 'Dana akan dikembalikan',
  rescheduled: 'Jadwal berubah', date_cancelled: 'Acara atau tanggal dibatalkan', refund_requested: 'Permintaan refund' } as const
export type OrderMailKind = keyof typeof ORDER_MAIL_LABELS
export type OrderMail = { kind: OrderMailKind; status: 'pending' | 'sending' | 'sent' | 'failed'; attempts: number; error: string | null; created_at: string; sent_at: string | null }
/** The mail that tells the buyer where an order stands now, or null when there is nothing to tell. */
export const mailForStatus = (status: OrderStatus, closedBy: ClosedBy | null = null): OrderMailKind | null =>
  status === 'needs_refund' && closedBy ? (closedBy === 'date' ? 'date_cancelled' : 'refund_requested') : status === 'completed' || status === 'cancelled' || status === 'needs_refund' ? status : status === 'awaiting_transfer' ? 'transfer' : null

export type OrderDetail = OrderSummary & {
  /** Emails of the last 30 days, newest first. */
  mails: OrderMail[]
  token: string
  date: { id: number; starts_at: string; ends_at: string; label: string | null }
  payment_ref: string | null
  paid_at: string | null
  completed_at: string | null
  notes: string
  /** What may still be recorded as refunded: the paid amount minus earlier refunds. */
  refundable: number
  closed_by: ClosedBy | null
  items: { id: number; ticket_type_id: number; name: string; kind: TicketKind; unit_price: number; quantity: number; cancelled: number }[]
  charges: OrderCharge[]
  promo_code: string | null
  /** The order's own answers, and each attendee's by attendee id. */
  answers: AnswerView[]
  attendee_answers: Record<number, AnswerView[]>
  attendees: AttendeeSummary[]
  payments: { merchant_order_id: string; method: 'qris' | 'pop'; amount: number; status: string; reference: string; created_at: string; paid_at: string | null }[]
  log: OrderLogEntry[]
}

/** Active (paid or free), unpaid (its order waits for money), or cancelled (by itself or with its order). */
export type AttendeeStatus = 'active' | 'unpaid' | 'cancelled'
export const ATTENDEE_STATUS_LABELS: Record<AttendeeStatus, string> = { active: 'Aktif', unpaid: 'Belum lunas', cancelled: 'Dibatalkan' }

export type AttendeeSummary = {
  id: number
  code: string
  name: string
  email: string
  phone: string
  status: AttendeeStatus
  ticket: string
  ticket_type_id: number
  order_id: number
  order_code: string
  date_id: number
  date_starts_at: string
  created_at: string
  /** When checked in, if the latest check-in action on any list is a check-in. */
  checked_in_at: string | null
}
export type AttendeeDetail = AttendeeSummary & { answers: AnswerView[]; notes: string; order_status: OrderStatus; order_name: string; order_token: string; date_ends_at: string; date_label: string | null; checkins: CheckinEntry[] }

/** Buyer or attendee contact as the organizer edits it: a name, and an optional email and WhatsApp number. */
export type ContactInput = { name: string; email: string; phone: string }
export function parseContact(value: unknown, who = 'pemesan'): ContactInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const name = text(value.name, 100)
  const email = text(value.email, 200)
  const rawPhone = typeof value.phone === 'string' ? value.phone.trim() : ''
  const phone = rawPhone ? normalizePhone(rawPhone) : ''
  if (!name) return `Isi nama ${who}.`
  if (email === null || (email && !EMAIL.test(email))) return 'Email tidak valid.'
  if (phone === null) return 'Nomor WhatsApp tidak valid, mis. 0812xxxxxxx.'
  return { name, email: email.toLowerCase(), phone }
}

export const NOTES_MAX = 2000
export function parseNotes(value: unknown): string | null {
  if (!isRecord(value)) return null
  const notes = text(value.notes, NOTES_MAX)
  return notes
}

export function parseRefund(value: unknown): number | string {
  if (!isRecord(value) || !Number.isInteger(value.amount) || (value.amount as number) < 1 || (value.amount as number) > MAX_PRICE * 100) return 'Isi nominal refund.'
  return value.amount as number
}

/** How a manual order was paid: cash or transfer (paid now), not yet (tickets issued as unpaid), or free. */
export type ManualPayment = 'cash' | 'transfer' | 'unpaid' | 'free'
export const MANUAL_PAYMENT_LABELS: Record<ManualPayment, string> = { cash: 'Sudah bayar tunai', transfer: 'Sudah bayar transfer', unpaid: 'Belum bayar', free: 'Gratis (undangan)' }
export type ManualOrderInput = ContactInput & { date_id: number; items: ReserveItem[]; payment: ManualPayment; /** Add even when a ticket or the date is full. */ override: boolean }

export function parseManualOrder(value: unknown): ManualOrderInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const reserve = parseReserve(value)
  if (typeof reserve === 'string') return reserve
  const contact = parseContact(value)
  if (typeof contact === 'string') return contact
  if (!['cash', 'transfer', 'unpaid', 'free'].includes(value.payment as string)) return 'Pilih cara bayar.'
  return { ...contact, ...reserve, payment: value.payment as ManualPayment, override: value.override === true }
}

/** Tambah massal: the most people in one go. */
export const BULK_MAX = 200
/** `group`: one order by one buyer holding everyone's ticket. `each`: one order per person. */
export type BulkMode = 'group' | 'each'
export type BulkOrderInput = {
  date_id: number; ticket: Omit<ReserveItem, 'quantity'>; mode: BulkMode; people: AttendeeInput[]; buyer: ContactInput; payment: ManualPayment
  /** Add even when the ticket or the date is full. */
  override: boolean
  /** Email the tickets (or transfer instructions): to the buyer, or with `each` to everyone with an address. */
  notify: boolean
}
/** Before saving: what it costs, why it does not fit (null when it does), and which people already have a ticket for the date, by name. */
export type BulkPreview = { total: number; full: string | null; registered: number[] }
export type BulkResult = { orders: { id: number; code: string; token: string }[] }

export function parseBulkOrder(value: unknown): BulkOrderInput | string {
  if (!isRecord(value) || !isRecord(value.ticket)) return 'Data tidak valid.'
  const reserve = parseReserve({ date_id: value.date_id, items: [{ ...value.ticket, quantity: 1 }] })
  if (typeof reserve === 'string') return reserve
  if (value.mode !== 'group' && value.mode !== 'each') return 'Pilih satu rombongan atau pesanan masing-masing.'
  if (!Object.hasOwn(MANUAL_PAYMENT_LABELS, value.payment as string)) return 'Pilih cara bayar.'
  if (!Array.isArray(value.people) || value.people.length === 0) return 'Isi daftar nama.'
  if (value.people.length > BULK_MAX) return `Maksimal ${BULK_MAX} nama sekali tambah.`
  const people: AttendeeInput[] = []
  for (const [index, row] of value.people.entries()) {
    const person = parseContact(row, 'peserta')
    if (typeof person === 'string') return `Nama ke-${index + 1}: ${person}`
    people.push(person)
  }
  const buyer = value.mode === 'group' ? parseContact(value.buyer) : { name: '', email: '', phone: '' }
  if (typeof buyer === 'string') return buyer
  const { quantity: _one, ...ticket } = reserve.items[0]!
  return { date_id: reserve.date_id, ticket, mode: value.mode, people, buyer, payment: value.payment as ManualPayment, override: value.override === true, notify: value.notify === true }
}

/** The buyer renames attendees from the order page: `{ attendees: [{ code, name }] }`. */
export function parseAttendeeNames(value: unknown): { code: string; name: string }[] | string {
  if (!isRecord(value) || !Array.isArray(value.attendees) || value.attendees.length === 0 || value.attendees.length > BULK_MAX) return 'Data tidak valid.'
  const names: { code: string; name: string }[] = []
  for (const [index, attendee] of value.attendees.entries()) {
    if (!isRecord(attendee) || typeof attendee.code !== 'string' || !/^[A-Z0-9]{6,20}$/.test(attendee.code)) return 'Data tidak valid.'
    const name = text(attendee.name, 100)
    if (!name) return `Isi nama peserta ${index + 1}.`
    names.push({ code: attendee.code, name })
  }
  return names
}

// Check-in (SPEC: "Daftar check-in").

/** Whether a list takes check-ins now: within its opening window. */
export type CheckinListState = 'active' | 'not_open' | 'closed'
export const CHECKIN_STATE_LABELS: Record<CheckinListState, string> = { active: 'Aktif', not_open: 'Belum aktif', closed: 'Kedaluwarsa' }

export type CheckinList = {
  id: number
  event_id: number
  name: string
  description: string
  /** Null: every ticket (not products). */
  ticket_type_ids: number[] | null
  /** Null: every date. */
  date_id: number | null
  opens_at: string | null
  closes_at: string | null
  code: string
  access_code: string
  show_order: boolean
  show_notes: boolean
  /** Staff without an account see registration answers. */
  show_answers: boolean
  state: CheckinListState
  /** Attendees who may enter through this list, and how many of them are in now. */
  total: number
  checked_in: number
}

export type CheckinListInput = {
  name: string
  description: string
  ticket_type_ids: number[] | null
  date_id: number | null
  /** Local times in the event's time zone, or null. */
  opens_at: string | null
  closes_at: string | null
  show_order: boolean
  show_notes: boolean
  show_answers: boolean
}

export function parseCheckinList(value: unknown): CheckinListInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const name = text(value.name, 100)
  const description = text(value.description, 1000)
  if (!name) return 'Isi nama daftar check-in (maks. 100 karakter).'
  if (description === null) return 'Keterangan maks. 1.000 karakter.'
  let ticket_type_ids: number[] | null = null
  if (value.ticket_type_ids !== null && value.ticket_type_ids !== undefined) {
    if (!Array.isArray(value.ticket_type_ids) || value.ticket_type_ids.length === 0 || value.ticket_type_ids.length > 200 || value.ticket_type_ids.some((id) => !Number.isSafeInteger(id) || (id as number) < 1)) return 'Pilih setidaknya satu tiket.'
    ticket_type_ids = [...new Set(value.ticket_type_ids as number[])]
  }
  const date_id = value.date_id === null || value.date_id === undefined ? null : value.date_id
  if (date_id !== null && !(Number.isSafeInteger(date_id) && (date_id as number) > 0)) return 'Jadwal tidak valid.'
  for (const key of ['opens_at', 'closes_at'] as const) if (value[key] !== null && value[key] !== undefined && value[key] !== '' && !parseLocal(value[key])) return 'Waktu buka atau tutup tidak valid.'
  const opens_at = (value.opens_at as string) || null
  const closes_at = (value.closes_at as string) || null
  if (opens_at && closes_at && closes_at <= opens_at) return 'Waktu tutup harus setelah waktu buka.'
  return { name, description, ticket_type_ids, date_id: date_id as number | null, opens_at, closes_at, show_order: value.show_order === true, show_notes: value.show_notes === true, show_answers: value.show_answers === true }
}

/** The check-in app's view of its list. Details of attendees follow the list's visibility for staff without an account. */
export type CheckinApp = {
  list: { name: string; description: string; state: CheckinListState; opens_at: string | null; closes_at: string | null; date_id: number | null }
  event: { title: string; timezone: Timezone; kind: EventKind }
  /** The dates this list covers, for the statistics filter. */
  dates: { id: number; starts_at: string; ends_at: string; label: string | null }[]
  tickets: { id: number; name: string }[]
  /** Signed in (Pengelola or Petugas) rather than through the link's access code. */
  staff: boolean
  actor: string
}

export type CheckinAttendee = {
  id: number
  code: string
  name: string
  ticket: string
  date_starts_at: string
  status: AttendeeStatus
  /** Why this attendee may not check in through this list now, or null. */
  refusal: string | null
  /** Set while checked in through this list: when. */
  checked_in_at: string | null
  /** Shown when the list allows it (or to signed-in staff). */
  email?: string
  phone?: string
  order_code?: string
  order_name?: string
  notes?: string
  answers?: { title: string; value: string }[]
}

export type ScanResult = { result: 'in' | 'already' | 'refused' | 'out'; message: string; attendee: CheckinAttendee | null }

export type CheckinStats = {
  total: number
  checked_in: number
  tickets: { id: number; name: string; total: number; checked_in: number }[]
  /** Check-ins per minute over the last 30 minutes, oldest first. */
  per_minute: number[]
  recent: { name: string; ticket: string; action: 'in' | 'out'; actor: string; at: string }[]
}

/** A check-in or check-out, for the attendee sheet. */
export type CheckinEntry = { id: number; list: string; action: 'in' | 'out'; actor: string; created_at: string }

// Dashboards and reports (phase 6). A sale is an order that was paid or completed (free orders too), counted on the day
// it was paid or completed, even if it was cancelled or refunded later: refunds show on their own.

export const DASHBOARD_PERIODS = { 'hari-ini': 'Hari ini', '7-hari': '7 hari', '30-hari': '30 hari', '90-hari': '90 hari', 'tahun-ini': 'Tahun ini' } as const
export type DashboardPeriod = keyof typeof DASHBOARD_PERIODS
export const isDashboardPeriod = (value: unknown): value is DashboardPeriod => typeof value === 'string' && Object.hasOwn(DASHBOARD_PERIODS, value)

export const EVENT_PERIODS = {
  semua: 'Seluruh acara', 'awal-7': '7 hari pertama', 'awal-30': '30 hari pertama', 'awal-90': '90 hari pertama', 'akhir-7': '7 hari terakhir', 'akhir-30': '30 hari terakhir',
} as const
export type EventPeriod = keyof typeof EVENT_PERIODS
export const isEventPeriod = (value: unknown): value is EventPeriod => typeof value === 'string' && Object.hasOwn(EVENT_PERIODS, value)

export type SalesTotals = {
  /** Order totals (after discounts, with taxes and fees). */
  gross: number
  orders: number
  /** Ticket units sold (products not counted). */
  tickets: number
  /** Attendees of those orders who are still active. */
  attendees: number
  tax: number
  fee: number
  refunded: number
}

/** One bar of the sales chart: a local day, or the Monday of a week when the period is long. */
export type SalesPoint = { day: string; gross: number; orders: number }

export type SalesSummary = {
  /** Local days, inclusive. */
  from: string
  to: string
  bucket: 'day' | 'week'
  current: SalesTotals
  /** The same length just before (null when the period has no comparison). */
  previous: SalesTotals | null
  series: SalesPoint[]
}

export type RecentOrder = Pick<OrderSummary, 'id' | 'code' | 'name' | 'status' | 'total' | 'units' | 'created_at'> & { event_id: number; event_title: string }

export type UpcomingDate = { event_id: number; title: string; status: EventStatus; timezone: Timezone; date_id: number; starts_at: string; label: string | null; sold: number; capacity: number | null }

export type OrganizerDashboard = SalesSummary & {
  timezone: Timezone
  has_events: boolean
  /** First-run checklist. */
  setup: { profile: boolean; payments: boolean }
  upcoming: UpcomingDate[]
  recent: RecentOrder[]
}

export type EventStats = SalesSummary & { recent: RecentOrder[]; checkin: { attendees: number; checked_in: number } }

/** An event's paid orders that wait for a refund, and the money still to return. */
export type WaitingRefunds = { event_id: number; title: string; orders: number; total: number }

export const EVENT_REPORTS = {
  tiket: { title: 'Penjualan per tiket', description: 'Jumlah terjual dan penjualan tiap tiket dan produk, menurut waktu pembayaran.' },
  harian: { title: 'Penjualan harian', description: 'Penjualan, pajak, biaya, dan refund per hari pembayaran.' },
  tanggal: { title: 'Ringkasan per tanggal', description: 'Penjualan, peserta, dan check-in tiap jadwal, menurut tanggal jadwal.' },
  promo: { title: 'Kode promo', description: 'Pemakaian tiap kode promo: pesanan, diskon yang diberikan, dan penjualan, menurut waktu pembayaran.' },
} as const
export type EventReportId = keyof typeof EVENT_REPORTS

export const ORGANIZER_REPORTS = {
  pendapatan: { title: 'Ringkasan pendapatan', description: 'Pendapatan semua acara per hari pembayaran: kotor, pajak, biaya, refund, dan bersih.' },
  acara: { title: 'Performa acara', description: 'Penjualan tiap acara dalam periode, dengan peserta dan check-in sepanjang acara.' },
  checkin: { title: 'Check-in', description: 'Kehadiran tiap jadwal, menurut tanggal jadwal.' },
  pajak: { title: 'Pajak & biaya', description: 'Pajak dan biaya yang ditarik dari pesanan, per nama, menurut waktu pembayaran.' },
} as const
export type OrganizerReportId = keyof typeof ORGANIZER_REPORTS

export type ReportColumn = { key: string; label: string; type: 'text' | 'number' | 'money' | 'percent' }
export type ReportValue = string | number | null
/** A report's table: `percent` values are fractions (0.5 = 50%), null when there is nothing to divide by. */
export type Report = { title: string; description: string; columns: ReportColumn[]; rows: Record<string, ReportValue>[]; total: Record<string, ReportValue> | null }

/** A report's period: local days `dari` and `sampai` (inclusive), each optional. */
export type ReportRange = { from: string | null; to: string | null }
export function parseReportRange(params: URLSearchParams): ReportRange | string {
  const day = (name: string) => {
    const value = params.get(name)
    if (!value) return null
    return Number.isNaN(dayValue(value)) ? undefined : value
  }
  const from = day('dari')
  const to = day('sampai')
  if (from === undefined || to === undefined) return 'Tanggal periode tidak valid.'
  if (from && to && from > to) return 'Tanggal awal harus sebelum tanggal akhir.'
  return { from, to }
}

// Taxes and fees (organizer-wide; SPEC: "Pajak & biaya"). A percent rate is a percentage (11 = 11%), a fixed rate rupiah per unit.

export type OrderCharge = { name: string; kind: TaxFeeKind; amount: number }

export type TaxFee = TaxFeeRule & { description: string; auto_add: boolean; tickets: number }
export type TaxFeeInput = Omit<TaxFee, 'id' | 'tickets'>

export function parseTaxFee(value: unknown): TaxFeeInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const name = text(value.name, 60)
  if (!name) return 'Isi nama (maks. 60 karakter).'
  const description = text(value.description, 200)
  if (description === null) return 'Keterangan maks. 200 karakter.'
  if (value.kind !== 'tax' && value.kind !== 'fee') return 'Pilih pajak atau biaya.'
  if (value.calculation !== 'percent' && value.calculation !== 'fixed') return 'Pilih persen atau nominal.'
  const rate = value.rate
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return 'Isi tarif lebih dari 0.'
  if (value.calculation === 'percent' && (rate > 100 || Math.round(rate * 100) !== rate * 100)) return 'Persen antara 0 dan 100, paling banyak dua angka di belakang koma.'
  if (value.calculation === 'fixed' && (!Number.isInteger(rate) || rate > MAX_PRICE)) return 'Nominal dalam rupiah bulat.'
  return { name, description, kind: value.kind, calculation: value.calculation, rate, auto_add: value.auto_add === true }
}

// Kuota bersama (SPEC: "Kuota bersama"): a capacity per date shared by several tickets.

export type CapacityGroupSummary = { id: number; name: string; capacity: number; active: boolean; ticket_ids: number[]; used: number }
export type CapacityGroupInput = { name: string; capacity: number; active: boolean; ticket_ids: number[] }

export function parseCapacityGroup(value: unknown): CapacityGroupInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const name = text(value.name, 80)
  if (!name) return 'Isi nama kuota (maks. 80 karakter).'
  if (!count(value.capacity)) return 'Kapasitas harus bilangan bulat 0 atau lebih.'
  if (!Array.isArray(value.ticket_ids) || value.ticket_ids.length < 1 || value.ticket_ids.length > 100 || value.ticket_ids.some((id) => !Number.isSafeInteger(id) || (id as number) < 1)) return 'Pilih setidaknya satu tiket.'
  return { name, capacity: value.capacity as number, active: value.active !== false, ticket_ids: [...new Set(value.ticket_ids as number[])] }
}

// Kode promo (SPEC: "Kode promo"). Codes are case-insensitive, stored upper case. A percent amount is a whole
// percentage; a fixed amount is rupiah, per ticket unit or once per order. `none` only unlocks hidden tickets.

export type DiscountType = 'none' | 'percent' | 'fixed'
export type DiscountScope = 'per_ticket' | 'per_order'
export type Promo = { discount_type: DiscountType; discount_scope: DiscountScope; amount: number; ticket_type_ids: number[] | null }
export type PromoCode = Promo & { id: number; code: string; max_uses: number | null; expires_at: string | null; uses: number; discount_total: number }
export type PromoInput = Promo & { code: string; max_uses: number | null; /** Local `YYYY-MM-DDTHH:MM` in the event's time zone, or null. */ expires_at: string | null }
/** What the event page learns about a code the buyer typed. */
export type PublicPromo = Promo & { code: string }

/** Upper case, letters, digits, dash and underscore, 3 to 30 characters; null otherwise. */
export function normalizePromo(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const code = value.trim().toUpperCase()
  return /^[A-Z0-9_-]{3,30}$/.test(code) ? code : null
}

export function parsePromo(value: unknown): PromoInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const code = normalizePromo(value.code)
  if (!code) return 'Kode 3 sampai 30 karakter: huruf, angka, - atau _.'
  if (!['none', 'percent', 'fixed'].includes(value.discount_type as string)) return 'Pilih jenis diskon.'
  const discount_type = value.discount_type as DiscountType
  const discount_scope = value.discount_scope === 'per_order' ? 'per_order' : 'per_ticket'
  const amount = discount_type === 'none' ? 0 : value.amount
  if (discount_type === 'percent' && !(Number.isInteger(amount) && (amount as number) >= 1 && (amount as number) <= 100)) return 'Persen diskon 1 sampai 100.'
  if (discount_type === 'fixed' && !(money(amount) && (amount as number) >= 1)) return 'Isi nominal diskon dalam rupiah.'
  let ticket_type_ids: number[] | null = null
  if (value.ticket_type_ids !== null && value.ticket_type_ids !== undefined) {
    if (!Array.isArray(value.ticket_type_ids) || value.ticket_type_ids.length === 0 || value.ticket_type_ids.length > 100 || value.ticket_type_ids.some((id) => !Number.isSafeInteger(id) || (id as number) < 1)) return 'Pilih tiket, atau berlaku untuk semua tiket.'
    ticket_type_ids = [...new Set(value.ticket_type_ids as number[])]
  }
  const max_uses = value.max_uses === null || value.max_uses === undefined || value.max_uses === '' ? null : value.max_uses
  if (max_uses !== null && !count(max_uses, 1)) return 'Batas pemakaian minimal 1.'
  const expires_at = value.expires_at === null || value.expires_at === undefined || value.expires_at === '' ? null : value.expires_at
  if (expires_at !== null && !parseLocal(expires_at)) return 'Waktu kedaluwarsa tidak valid.'
  return { code, discount_type, discount_scope: discount_type === 'fixed' ? discount_scope : 'per_ticket', amount: amount as number, ticket_type_ids, max_uses: max_uses as number | null, expires_at: expires_at as string | null }
}

/** "Diskon 10%", "Potongan Rp20.000 per tiket", "Membuka tiket khusus". */
export function describePromo(promo: Promo): string {
  if (promo.discount_type === 'none') return 'Membuka tiket khusus'
  if (promo.discount_type === 'percent') return `Diskon ${promo.amount}%`
  return `Potongan Rp${new Intl.NumberFormat('id-ID').format(promo.amount)} ${promo.discount_scope === 'per_order' ? 'per pesanan' : 'per tiket'}`
}

// Pertanyaan pendaftaran (SPEC: "Pertanyaan pendaftaran"); the rules live in answers.ts.

export type QuestionInput = Omit<Question, 'id' | 'sort'>
/** An answer as the organizer sees it. */
export type AnswerView = { question_id: number; title: string; /** For display ('a, b' for several). */ value: string; /** As stored, for editing. */ raw: string; hidden_at_checkout: boolean }

/** A raw answers object: question id → text or list of texts. Null when it is not one; absent is empty. */
export function parseAnswers(value: unknown): Answers | null {
  if (value === undefined || value === null) return {}
  if (!isRecord(value) || Object.keys(value).length > 200) return null
  const answers: Answers = {}
  for (const [key, answer] of Object.entries(value)) {
    if (!/^[1-9]\d{0,9}$/.test(key)) return null
    if (typeof answer === 'string' && answer.length <= 2000) answers[key] = answer
    else if (Array.isArray(answer) && answer.length <= 50 && answer.every((v) => typeof v === 'string' && v.length <= 200)) answers[key] = answer as string[]
    else return null
  }
  return answers
}

const strings = (value: unknown, max: number, length: number): string[] | null =>
  value === undefined || value === null ? [] : Array.isArray(value) && value.length <= max && value.every((v) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= length)
    ? [...new Set((value as string[]).map((v) => v.trim()))] : null

export function parseQuestion(value: unknown): QuestionInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const title = text(value.title, 200)
  if (!title) return 'Isi pertanyaan (maks. 200 karakter).'
  const description = text(value.description, 500)
  if (description === null) return 'Keterangan maks. 500 karakter.'
  if (value.applies_to !== 'order' && value.applies_to !== 'attendee') return 'Pilih siapa yang menjawab.'
  if (!Object.hasOwn(QUESTION_TYPES, value.type as string)) return 'Pilih jenis jawaban.'
  const type = value.type as QuestionType
  const options = CHOICE_TYPES.includes(type) ? strings(value.options, 50, 100) : []
  if (options === null) return 'Setiap pilihan maks. 100 karakter, paling banyak 50 pilihan.'
  if (CHOICE_TYPES.includes(type) && options.length < 1) return 'Tambahkan setidaknya satu pilihan.'
  let ticket_type_ids: number[] | null = null
  if (value.ticket_type_ids !== null && value.ticket_type_ids !== undefined) {
    if (!Array.isArray(value.ticket_type_ids) || value.ticket_type_ids.length === 0 || value.ticket_type_ids.length > 100 || value.ticket_type_ids.some((id) => !Number.isSafeInteger(id) || (id as number) < 1)) return 'Pilih tiket, atau semua tiket.'
    ticket_type_ids = [...new Set(value.ticket_type_ids as number[])]
  }
  const parent_id = value.parent_id === null || value.parent_id === undefined ? null : value.parent_id
  if (parent_id !== null && !(Number.isSafeInteger(parent_id) && (parent_id as number) > 0)) return 'Pertanyaan induk tidak valid.'
  const show_when = strings(value.show_when, 50, 100)
  if (show_when === null || (parent_id !== null && show_when.length === 0)) return 'Pilih jawaban yang memunculkan pertanyaan ini.'
  const allowed = type === 'checkbox' ? [CHECKED] : options
  const blocking_values = CONDITION_TYPES.includes(type) ? strings(value.blocking_values, 50, 100) : []
  if (blocking_values === null || blocking_values.some((v) => !allowed.includes(v))) return 'Jawaban yang menolak pendaftaran harus salah satu pilihan.'
  const blocking_message = text(value.blocking_message, 300)
  if (blocking_message === null) return 'Pesan penolakan maks. 300 karakter.'
  return {
    applies_to: value.applies_to, ticket_type_ids, type, title, description, options, required: value.required === true, hidden_at_checkout: value.hidden_at_checkout === true,
    parent_id: parent_id as number | null, show_when: parent_id === null ? [] : show_when, blocking_values, blocking_message: blocking_values.length ? blocking_message : '',
  }
}

// Desain halaman (SPEC: "Desain halaman"). Images are R2 keys served at /media/:key.

export const DESIGN_SECTIONS = { description: 'Deskripsi', location: 'Lokasi', faq: 'FAQ', gallery: 'Galeri' } as const
export type DesignSectionId = keyof typeof DESIGN_SECTIONS
export type FaqItem = { question: string; answer: string }
export type EventDesign = {
  /** `#rrggbb`, or null for the site's own color. */
  accent: string | null
  /** Klasik: tickets beside the content on large screens. Fokus: one centered column. */
  layout: 'classic' | 'focus'
  sections: { id: DesignSectionId; visible: boolean }[]
  faq: FaqItem[]
  gallery: string[]
}
export const MAX_GALLERY = 12
export const DEFAULT_DESIGN: EventDesign = {
  accent: null, layout: 'classic', faq: [], gallery: [],
  sections: (Object.keys(DESIGN_SECTIONS) as DesignSectionId[]).map((id) => ({ id, visible: true })),
}

const ACCENT = /^#[0-9a-f]{6}$/
/** A media key as stored: `m-` and 32 hex characters, with the image's extension. */
export const MEDIA_KEY = /^m-[0-9a-f]{32}\.(webp|jpg|png)$/
export const mediaUrl = (key: string) => `/media/${key}`

/** Validates a design. With `lenient`, unknown or bad parts fall back to defaults (reading stored JSON). */
export function parseDesign(value: unknown, lenient = false): EventDesign | string {
  if (!isRecord(value)) return lenient ? DEFAULT_DESIGN : 'Data tidak valid.'
  const fail = (message: string) => lenient ? null : message
  const accent = value.accent === null || value.accent === undefined || value.accent === '' ? null : typeof value.accent === 'string' && ACCENT.test(value.accent.toLowerCase()) ? value.accent.toLowerCase() : undefined
  if (accent === undefined) { const m = fail('Warna aksen tidak valid.'); if (m) return m }
  const layout = value.layout === 'focus' ? 'focus' : value.layout === 'classic' || value.layout === undefined || lenient ? 'classic' : undefined
  if (!layout) return 'Pilih tata letak.'
  const ids = Object.keys(DESIGN_SECTIONS) as DesignSectionId[]
  const given = Array.isArray(value.sections) ? value.sections.filter((s): s is { id: DesignSectionId; visible: unknown } => isRecord(s) && ids.includes(s.id as DesignSectionId)) : []
  if (!lenient && (given.length !== ids.length || new Set(given.map((s) => s.id)).size !== ids.length)) return 'Urutan bagian tidak valid.'
  const sections = [...given.map((s) => ({ id: s.id, visible: s.visible !== false })), ...ids.filter((id) => !given.some((s) => s.id === id)).map((id) => ({ id, visible: true }))]
  const faq: FaqItem[] = []
  for (const item of Array.isArray(value.faq) ? value.faq.slice(0, 30) : []) {
    const question = isRecord(item) ? text(item.question, 200) : null
    const answer = isRecord(item) ? text(item.answer, 2000) : null
    if (!question || answer === null) { const m = fail('Setiap FAQ butuh pertanyaan (maks. 200) dan jawaban (maks. 2.000).'); if (m) return m; continue }
    faq.push({ question, answer })
  }
  if (!lenient && Array.isArray(value.faq) && value.faq.length > 30) return 'Paling banyak 30 FAQ.'
  const gallery = (Array.isArray(value.gallery) ? value.gallery : []).filter((k): k is string => typeof k === 'string' && MEDIA_KEY.test(k)).slice(0, MAX_GALLERY)
  return { accent: accent ?? null, layout, sections, faq, gallery }
}

// Desain tiket (SPEC: "Desain tiket"). Stored with the page's design but saved on its own.

/** What a ticket says about its date: start to end, only the start, or nothing. */
export const TICKET_DATES = { range: 'Mulai sampai selesai', start: 'Waktu mulai saja', hidden: 'Jangan tampilkan' } as const
export type TicketDateMode = keyof typeof TICKET_DATES
export const MAX_TICKET_NOTE = 500
export type TicketDesign = {
  /** `#rrggbb`, or null for the event page's accent, else the organizer's. */
  accent: string | null
  show_logo: boolean
  /** The event's own ticket logo; null uses the organizer's. Set by upload only. */
  logo_key: string | null
  date: TicketDateMode
  /** Plain text under the details; line breaks are kept. */
  note: string
}
export type TicketDesignInput = Omit<TicketDesign, 'logo_key'>
/** A ticket design with its fallbacks resolved: what a ticket shows. */
export type TicketLook = { accent: string | null; logo_key: string | null; date: TicketDateMode; note: string }
/** Everything a ticket card needs besides the attendee. An order has this shape; the editor's sample too. */
export type TicketSource = { code: string; status: OrderStatus; event: Pick<PublicOrder['event'], 'title' | 'timezone' | 'location_type' | 'venue_name' | 'venue_address'>; date: PublicOrder['date']; ticket_look: TicketLook }
export type TicketSample = { source: TicketSource; attendee: PublicAttendee }

export function parseTicketDesign(value: unknown): TicketDesignInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const accent = value.accent === null || value.accent === undefined || value.accent === '' ? null : typeof value.accent === 'string' && ACCENT.test(value.accent.toLowerCase()) ? value.accent.toLowerCase() : undefined
  if (accent === undefined) return 'Warna aksen tidak valid.'
  if (typeof value.date !== 'string' || !Object.hasOwn(TICKET_DATES, value.date)) return 'Pilih tampilan tanggal.'
  const note = text(typeof value.note === 'string' ? value.note.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n') : value.note, MAX_TICKET_NOTE)
  if (note === null) return `Catatan maks. ${MAX_TICKET_NOTE} karakter.`
  return { accent, show_logo: value.show_logo !== false, date: value.date as TicketDateMode, note }
}

/** The organizer's public page look (Penyelenggara > Halaman depan). */
export type OrganizerDesign = { logo_key: string | null; cover_key: string | null; accent: string | null; show_past: boolean }
export type OrganizerDesignInput = Pick<OrganizerDesign, 'accent' | 'show_past'>
export function parseOrganizerDesign(value: unknown): OrganizerDesignInput | string {
  if (!isRecord(value)) return 'Data tidak valid.'
  const accent = value.accent === null || value.accent === '' || value.accent === undefined ? null : typeof value.accent === 'string' && ACCENT.test(value.accent.toLowerCase()) ? value.accent.toLowerCase() : undefined
  if (accent === undefined) return 'Warna aksen tidak valid.'
  return { accent, show_past: value.show_past !== false }
}

/** Black or white text on an accent color, whichever reads better. */
export function accentForeground(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111111' : '#ffffff'
}
