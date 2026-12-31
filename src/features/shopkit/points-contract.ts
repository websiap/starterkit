// Paket B Stage 1 admin contract (pure: no database, no Hono, no React).
// Shared by routes/api/admin/shopkit/*, plugin RPCs, and (in Part 2) the admin screens.
import { MEDIA_KEY, type FieldErrors } from './contract'
import { dateLabel, formatNumber } from './format'

export const REDEMPTION_CODE = /^RD-[A-Z0-9]{6}$/
export const REDEMPTION_STATUSES = ['waiting', 'approved', 'done', 'rejected', 'cancelled'] as const
export type RedemptionStatusParam = (typeof REDEMPTION_STATUSES)[number]

export type RewardUnavailableReason = 'window_closed' | 'year_limit' | 'window_limit' | 'out_of_stock' | 'insufficient_points'
export type RewardAvailability = {
  canRedeem: boolean
  reason: RewardUnavailableReason | null
  message: string | null
  missingPoints: number
}

/** Points still needed for `needed` given the customer's signed balance (e.g. -1 for cost 2 needs 3). */
export const missingPointsFor = (needed: number, balance: number) => Math.max(0, needed - balance)

/** Keeps only digits from a bank account number (5–30 digits; spaces, dots, and dashes allowed on input). */
export function cleanBankNumber(raw: string): string | null {
  const trimmed = raw.trim()
  if (!/^[\d\s.\-]+$/.test(trimmed)) return null
  const digits = trimmed.replace(/\D/g, '')
  return digits.length >= 5 && digits.length <= 30 ? digits : null
}

/**
 * Single source of truth shared by `/akun/poin` display and `redeemReward` validation.
 * Priority matches SPEC: schedule closed -> yearly limit -> window limit -> stock -> points.
 */
export function rewardAvailability(params: {
  scheduleMode: 'always' | 'windows'
  window: { maxPerCustomer: number | null } | null
  nextWindow: { firstDay: string; lastDay: string } | null
  yearMax: number
  yearUsed: number
  limitYear?: string
  windowUsed: number
  rewardPoints: number
  rewardStock: number | null
  qty: number
  usable: number
  balance?: number
}): RewardAvailability {
  if (params.yearMax > 0 && params.yearUsed >= params.yearMax) {
    return {
      canRedeem: false,
      reason: 'year_limit',
      message: params.limitYear
        ? `Batas penukaran tahun ${params.limitYear} sudah tercapai.`
        : 'Batas penukaran tahun ini sudah tercapai.',
      missingPoints: 0,
    }
  }
  if (params.scheduleMode === 'windows' && !params.window) {
    return {
      canRedeem: false,
      reason: 'window_closed',
      message: params.nextWindow
        ? `Penukaran dibuka ${dateLabel(params.nextWindow.firstDay)} sampai ${dateLabel(params.nextWindow.lastDay)}.`
        : 'Belum ada jadwal penukaran yang dibuka.',
      missingPoints: 0,
    }
  }
  if (params.window && params.window.maxPerCustomer !== null && params.windowUsed >= params.window.maxPerCustomer) {
    return {
      canRedeem: false,
      reason: 'window_limit',
      message: `Kamu sudah menukar ${params.windowUsed} kali di jadwal ini.`,
      missingPoints: 0,
    }
  }
  if (params.rewardStock !== null && params.rewardStock < params.qty) {
    return {
      canRedeem: false,
      reason: 'out_of_stock',
      message: params.rewardStock === 0
        ? 'Stok hadiah ini habis.'
        : `Stok tersisa ${formatNumber(params.rewardStock)}.`,
      missingPoints: 0,
    }
  }
  const needed = params.rewardPoints * params.qty
  if (params.usable < needed) {
    return {
      canRedeem: false,
      reason: 'insufficient_points',
      message: 'Poinmu belum cukup untuk hadiah ini.',
      missingPoints: missingPointsFor(needed, params.balance ?? params.usable),
    }
  }
  return { canRedeem: true, reason: null, message: null, missingPoints: 0 }
}

/**
 * Shared reminder sentence for `/akun/poin` and the `Poin Akan Hangus` email, reusing `rewardAvailability`:
 * - open now (always or inside a window) and limits allow: "Tukarkan paling lambat <min(window.lastDay, usableUntil)>."
 * - closed now, next window starts on or before usableUntil and year limit allows: "Penukaran dibuka <first> sampai <last>."
 * - otherwise (no timely window, year limit or window limit reached): null (no call to redeem).
 */
export function expiringRedeemNote(params: {
  usableUntil: string
  scheduleMode: 'always' | 'windows'
  window: { lastDay: string; maxPerCustomer: number | null } | null
  nextWindow: { firstDay: string; lastDay: string } | null
  yearMax: number
  yearUsed: number
  limitYear?: string
  windowUsed: number
  usable: number
}): string | null {
  const check = rewardAvailability({
    scheduleMode: params.scheduleMode,
    window: params.window ? { maxPerCustomer: params.window.maxPerCustomer } : null,
    nextWindow: params.nextWindow,
    yearMax: params.yearMax,
    yearUsed: params.yearUsed,
    limitYear: params.limitYear,
    windowUsed: params.windowUsed,
    rewardPoints: 1,
    rewardStock: null,
    qty: 1,
    usable: params.usable,
  })
  if (check.reason === 'year_limit' || check.reason === 'window_limit' || check.reason === 'insufficient_points') {
    return null
  }
  if (check.reason === 'window_closed') {
    if (!params.nextWindow || params.nextWindow.firstDay > params.usableUntil) return null
    const afterOpen = rewardAvailability({
      scheduleMode: 'always',
      window: null,
      nextWindow: null,
      yearMax: params.yearMax,
      yearUsed: params.yearUsed,
      limitYear: params.limitYear,
      windowUsed: 0,
      rewardPoints: 1,
      rewardStock: null,
      qty: 1,
      usable: params.usable,
    })
    if (!afterOpen.canRedeem) return null
    return `Penukaran dibuka ${dateLabel(params.nextWindow.firstDay)} sampai ${dateLabel(params.nextWindow.lastDay)}.`
  }
  const last = params.window && params.window.lastDay < params.usableUntil
    ? params.window.lastDay
    : params.usableUntil
  return `Tukarkan paling lambat ${dateLabel(last)}.`
}

/** Validates a customer redemption payload (`POST /api/shopkit/points`). */
export function parseRedeemPayload(value: unknown): {
  value: {
    rewardId: number
    qty: number
    seen: number
    seenPoints: number
    seenRequires: 'none' | 'bank' | 'address'
    idempotencyKey?: string
    bankName?: string
    bankNumber?: string
    bankOwner?: string
    addressId?: number
  }
} | FieldErrors | null {
  if (!isRecord(value)) return null
  const errors: Record<string, string> = {}
  if (typeof value.rewardId !== 'number' || !Number.isInteger(value.rewardId) || value.rewardId < 1) return null
  if (typeof value.qty !== 'number' || !Number.isInteger(value.qty) || value.qty < 1) {
    errors.qty = 'Jumlah harus bilangan bulat minimal 1.'
  } else if (value.qty > 1000) {
    errors.qty = 'Jumlah maksimal 1.000 per penukaran.'
  }
  if (typeof value.seen !== 'number' || !Number.isInteger(value.seen)) {
    errors.seen = 'Muat ulang halaman.'
  }
  if (typeof value.seenPoints !== 'number' || !Number.isInteger(value.seenPoints) || value.seenPoints < 1) {
    errors.seenPoints = 'Muat ulang halaman.'
  }
  if (value.seenRequires !== 'none' && value.seenRequires !== 'bank' && value.seenRequires !== 'address') {
    errors.seenRequires = 'Muat ulang halaman.'
  }
  if (value.addressId !== undefined && value.addressId !== null && (typeof value.addressId !== 'number' || !Number.isInteger(value.addressId) || value.addressId < 1)) {
    errors.addressId = 'Pilih alamat pengiriman.'
  }
  if (Object.keys(errors).length) return { errors }
  return {
    value: {
      rewardId: value.rewardId,
      qty: value.qty as number,
      seen: value.seen as number,
      seenPoints: value.seenPoints as number,
      seenRequires: value.seenRequires as 'none' | 'bank' | 'address',
      ...(typeof value.idempotencyKey === 'string' && value.idempotencyKey.trim() ? { idempotencyKey: value.idempotencyKey.trim().slice(0, 80) } : {}),
      ...(typeof value.bankName === 'string' ? { bankName: value.bankName.trim() } : {}),
      ...(typeof value.bankNumber === 'string' ? { bankNumber: value.bankNumber.trim() } : {}),
      ...(typeof value.bankOwner === 'string' ? { bankOwner: value.bankOwner.trim() } : {}),
      ...(typeof value.addressId === 'number' ? { addressId: value.addressId } : {}),
    },
  }
}

export type CountJobProgress = {
  fromDay: string
  doneTotal: number
  total: number | null
  doneToday: number
  dailyLimit: number
  nextAt: number | null
}

export type CountStoppedInfo = {
  fromDay: string
  doneTotal: number
  total: number | null
}

export type CountPreview = {
  from: string
  orders: number
  estimatedRowsWritten: number
  dailyLimit: number
  estimatedDays: number
}

export type RewardOrderInput = { ids: number[] }

export type ParsedRedemptionAction =
  | { action: 'approve'; seenStatus: 'waiting' }
  | { action: 'done'; note?: string; seenStatus: 'approved' }
  | { action: 'reject'; reason: string; seenStatus: 'waiting' | 'approved' }

export type RefundPreviewInput =
  | { mode: 'total' | 'minus_shipping' | 'custom'; amount?: number }
  | { position: number; amount: number }

export type PointsUse = 'rewards' | 'balance' | 'both'

export type RefundPreview = {
  pointsLost: number
  pendingLost: number
  currentBalance: number
  nextBalance: number
  pointsMinus: number
  periodClosed: boolean
  ready: boolean
  toBalance: number
  toMoney: number
  customerDeleted: boolean
  balanceUntouched?: boolean
}

export function parseConvertPointsPayload(value: unknown): {
  value: { points: number; seen: number; seenPointValue: number; idempotencyKey?: string }
} | FieldErrors | null {
  if (!isRecord(value)) return null
  const errors: Record<string, string> = {}
  if (typeof value.points !== 'number' || !Number.isInteger(value.points) || value.points < 1) {
    errors.points = 'Jumlah poin harus bilangan bulat minimal 1.'
  } else if (value.points > 1_000_000) {
    errors.points = 'Jumlah maksimal 1.000.000 poin sekali ubah.'
  }
  if (typeof value.seen !== 'number' || !Number.isInteger(value.seen)) {
    errors.seen = 'Muat ulang halaman.'
  }
  if (typeof value.seenPointValue !== 'number' || !Number.isInteger(value.seenPointValue) || value.seenPointValue < 1) {
    errors.seenPointValue = 'Muat ulang halaman.'
  }
  if (Object.keys(errors).length) return { errors }
  return {
    value: {
      points: value.points as number,
      seen: value.seen as number,
      seenPointValue: value.seenPointValue as number,
      ...(typeof value.idempotencyKey === 'string' && value.idempotencyKey.trim() ? { idempotencyKey: value.idempotencyKey.trim().slice(0, 80) } : {}),
    },
  }
}

export type CustomerDeleteInfo = {
  canDelete: boolean
  reason: string | null
  waitingRedemptions: number
  pointsLost: number
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => typeof v === 'string' ? v.trim() : ''
const DAY = /^\d{4}-\d{2}-\d{2}$/
export const isValidIsoDay = (day: string) => DAY.test(day) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day

/** Validates a reward create/update payload. `requireSeenStock` is true on PUT /rewards/:id. */
export function parseRewardPayload(value: unknown, opts: { requireSeenStock: boolean }): { value: Record<string, unknown> } | FieldErrors | null {
  if (!isRecord(value)) return null
  const errors: Record<string, string> = {}
  const name = text(value.name)
  if (!name || name.length > 120) errors.name = 'Isi nama hadiah (maks. 120 karakter).'
  if (typeof value.points !== 'number' || !Number.isInteger(value.points) || value.points < 1 || value.points > 1_000_000) {
    errors.points = 'Poin hadiah harus bilangan bulat minimal 1.'
  }
  const stock = value.stock === null || value.stock === undefined ? null : value.stock
  if (stock !== null && (typeof stock !== 'number' || !Number.isInteger(stock) || stock < 0)) {
    errors.stock = 'Stok harus kosong (tak terbatas) atau bilangan bulat >= 0.'
  }
  if (opts.requireSeenStock) {
    const hasSeen = Object.hasOwn(value, 'seenStock')
    const seen = value.seenStock
    if (!hasSeen || (seen !== null && (typeof seen !== 'number' || !Number.isInteger(seen) || seen < 0))) {
      errors.seenStock = 'Muat ulang halaman sebelum mengubah hadiah.'
    }
  }
  if (value.requires !== undefined && value.requires !== 'none' && value.requires !== 'bank' && value.requires !== 'address') {
    errors.requires = 'Pilihan data penerima tidak valid.'
  }
  const rawImage = value.image
  const image = rawImage === null || rawImage === undefined || rawImage === ''
    ? null
    : typeof rawImage === 'string' && MEDIA_KEY.test(rawImage)
      ? rawImage
      : undefined
  if (image === undefined) errors.image = 'Gambar hadiah tidak valid.'
  if (Object.keys(errors).length) return { errors }
  return {
    value: {
      name,
      points: value.points,
      description: text(value.description).slice(0, 2000),
      image: image as string | null,
      stock,
      visible: value.visible !== false,
      requires: value.requires === 'bank' || value.requires === 'address' ? value.requires : 'none',
      ...(opts.requireSeenStock ? { seenStock: value.seenStock } : {}),
    },
  }
}

export function parseRewardsOrder(value: unknown): { value: RewardOrderInput } | FieldErrors | null {
  if (!isRecord(value) || !Array.isArray(value.ids)) return null
  if (!value.ids.length || value.ids.length > 500) return { errors: { ids: 'Urutan hadiah tidak valid.' } }
  const seen = new Set<number>()
  const ids: number[] = []
  for (const raw of value.ids) {
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || seen.has(raw)) return { errors: { ids: 'Urutan hadiah tidak valid.' } }
    seen.add(raw)
    ids.push(raw)
  }
  return { value: { ids } }
}

export function parseRedemptionAction(value: unknown): { value: ParsedRedemptionAction } | FieldErrors | null {
  if (!isRecord(value)) return null
  const seenStatus = value.seenStatus
  if (value.action === 'approve') {
    if (seenStatus !== 'waiting') return null
    return { value: { action: 'approve', seenStatus } }
  }
  if (value.action === 'done') {
    if (seenStatus !== 'approved') return null
    const note = text(value.note)
    if (note.length > 300) return { errors: { note: 'Catatan maksimal 300 karakter.' } }
    return { value: { action: 'done', note, seenStatus } }
  }
  if (value.action === 'reject') {
    if (seenStatus !== 'waiting' && seenStatus !== 'approved') return null
    const reason = text(value.reason)
    if (reason.length < 5 || reason.length > 200) return { errors: { reason: 'Isi alasan (5 sampai 200 karakter).' } }
    return { value: { action: 'reject', reason, seenStatus } }
  }
  return null
}

export function parseAdjustPointsPayload(value: unknown): { value: { periodId: number | null; delta: number; seen: number; reason: string } } | FieldErrors | null {
  if (!isRecord(value)) return null
  const periodId = value.periodId === null || value.periodId === undefined ? null : value.periodId
  if (periodId !== null && (typeof periodId !== 'number' || !Number.isInteger(periodId) || periodId < 1)) return null
  const errors: Record<string, string> = {}
  const delta = value.delta
  if (typeof delta !== 'number' || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) {
    errors.delta = 'Jumlah poin maksimal 1.000.000 (bukan 0).'
  }
  const seen = value.seen
  if (typeof seen !== 'number' || !Number.isInteger(seen)) {
    errors.seen = 'Muat ulang halaman.'
  }
  const reason = text(value.reason)
  if (reason.length < 5 || reason.length > 200) {
    errors.reason = 'Isi alasan (5 sampai 200 karakter).'
  }
  if (Object.keys(errors).length) return { errors }
  return { value: { periodId: periodId as number | null, delta: delta as number, seen: seen as number, reason } }
}

export function parseRefundPreview(value: unknown): { value: RefundPreviewInput } | FieldErrors | null {
  if (!isRecord(value)) return null
  if (Object.hasOwn(value, 'position')) {
    if (typeof value.position !== 'number' || !Number.isInteger(value.position) || value.position < 0) return null
    if (typeof value.amount !== 'number' || !Number.isInteger(value.amount) || value.amount < 0) return { errors: { amount: 'Isi nilai refund yang benar.' } }
    return { value: { position: value.position, amount: value.amount } }
  }
  const mode = value.mode
  if (mode !== 'total' && mode !== 'minus_shipping' && mode !== 'custom') return null
  if (mode === 'custom') {
    if (typeof value.amount !== 'number' || !Number.isInteger(value.amount) || value.amount < 0) return { errors: { amount: 'Isi nilai refund yang benar.' } }
    return { value: { mode, amount: value.amount } }
  }
  return { value: { mode } }
}
