// Pure types, validators, reserved query params, code rules, and active check for Paket B Stage 3 (16k/16l: Afiliasi).
import type { FieldErrors } from './contract'
import { cleanBankNumber } from './points-contract'
import { CHOICE_KEY, CHOICE_LIFE } from './tracking'

export const AFFILIATE_STORAGE_KEY = 'shopkit.afiliasi'
export const AFFILIATE_CLICKS_MAX = 3
/** Max combined coupon input: DISCOUNT_LIMITS.code (30) + separator (1) + AFFILIATE_CODE_MAX (20). */
export const COUPON_INPUT_MAX = 51

export type AffiliateClick = { code: string; at: number }
export type AffiliateNoCommissionReason = 'own_purchase' | 'reseller'
export type OrderAffiliateView = {
  code: string
  /** Null when the affiliate's customer account was deleted (UI shows "Akun pelanggan dihapus"). */
  name: string | null
  customerCode: string | null
  rate: number
  source: 'link' | 'coupon'
  couponCode: string | null
  noCommissionReason: AffiliateNoCommissionReason | null
}

export type AffiliateStatus = 'waiting' | 'pending_terms' | 'active' | 'rejected' | 'stopped'
export type AffiliateSeparator = '-' | '_' | '.'
export type AffiliatePayoutMode = 'bank' | 'balance' | 'both'
export type AffiliatePayoutMethod = 'bank' | 'balance'

export const AFFILIATE_STATUS_LABELS: Record<AffiliateStatus, string> = {
  waiting: 'Menunggu persetujuan',
  pending_terms: 'Belum setuju syarat',
  active: 'Aktif',
  rejected: 'Ditolak',
  stopped: 'Dihentikan',
}

export const AFFILIATE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const AFFILIATE_CODE_MIN = 3
export const AFFILIATE_CODE_MAX = 20
export const AFFILIATE_REASON_MIN = 5
export const AFFILIATE_REASON_MAX = 200
export const AFFILIATE_TERMS_MAX = 50_000
export const AFFILIATE_JOIN_LIMIT_PER_15M = 10
export const AFFILIATE_PAGE_MAX = 100_000

/** Clamps untrusted `?page=` query values to `[1, AFFILIATE_PAGE_MAX]` so huge numbers never overflow SQLite OFFSET. */
export function parseAffiliatePage(raw: unknown): number {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!/^\d+$/.test(trimmed)) return 1
    if (trimmed.length > 9) return AFFILIATE_PAGE_MAX
    const n = Number(trimmed)
    return n < 1 ? 1 : Math.min(AFFILIATE_PAGE_MAX, n)
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw < 1 ? 1 : Math.min(AFFILIATE_PAGE_MAX, Math.floor(raw))
  }
  return 1
}

/**
 * Every query parameter name used by Shopkit's storefront pages, checkout links, and tracking/ad networks.
 * Any name starting with `utm_` is also refused.
 */
export const RESERVED_QUERY_CODES = [
  // Storefront & account pages
  'q', 'urut', 'hal', 'v', 'sebelum', 's', 'bayar', 'next', 'token', 'page', 'rpage',
  // Checkout links (checkout-link.ts)
  'p', 'd',
  // Duitku return address
  'reference', 'resultcode', 'merchantorderid',
  // Google sign-in
  'code', 'state', 'scope', 'error', 'authuser', 'prompt', 'hd',
  // Misc store/app params
  'type', 'format', 'auto', 'kupon', 'coupon', 'ref', 'preview', 'id',
  // Ad/analytics networks
  'utm', 'gclid', 'gbraid', 'wbraid', 'dclid', 'gad_source', 'gad_campaignid',
  'fbclid', 'fb_action_ids', 'fb_action_types', 'fb_source',
  'ttclid', 'msclkid', 'yclid', 'mc_cid', 'mc_eid', 'twclid', 'li_fat_id', 'sclid',
] as const

const RESERVED_SET = new Set<string>(RESERVED_QUERY_CODES)

export function isReservedQueryCode(value: string): boolean {
  const lower = value.toLowerCase()
  return lower.startsWith('utm_') || RESERVED_SET.has(lower)
}

/** Single shared function saying whether an affiliate code is active right now (reused by 16l). */
export const isAffiliateCodeActive = (
  programEnabled: boolean,
  status: AffiliateStatus,
  agreedVersion: number | null,
): boolean => programEnabled && status === 'active' && agreedVersion !== null

/** Generates an 8-character uppercase alphanumeric code without look-alikes (`0/O/1/I`). */
export function generateAffiliateCode(rng: () => number = () => {
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return buf[0]! / 2 ** 32
}): string {
  let out = ''
  for (let i = 0; i < 8; i++) {
    out += AFFILIATE_CODE_ALPHABET[Math.floor(rng() * AFFILIATE_CODE_ALPHABET.length)]!
  }
  return out
}

/** Normalizes and validates a staff-edited affiliate code (3–20 uppercase letters/digits, no separators). */
export function normalizeAffiliateCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const upper = value.trim().toUpperCase()
  return /^[A-Z0-9]{3,20}$/.test(upper) ? upper : null
}

/** Normalizes Indonesian phone numbers for equality checks (`08…`, `628…`, `+628…`, spaces/dashes ignored). */
export function normalizePhoneId(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('620')) return '0' + digits.slice(3)
  if (digits.startsWith('62')) return '0' + digits.slice(2)
  if (digits.startsWith('8')) return '0' + digits
  return digits
}

/**
 * Parses untrusted browser-submitted affiliate clicks. Invalid entries are silently ignored, future timestamps are
 * clamped to `now`, duplicates keep their latest time, and at most the last 3 clicks BY TIME are returned. Never throws.
 */
export function parseAffiliateClicks(raw: unknown, now = Date.now()): AffiliateClick[] {
  if (!Array.isArray(raw)) return []
  const latest = new Map<string, number>()
  for (const item of raw.slice(-20)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    const code = normalizeAffiliateCode(rec.code)
    const at = rec.at
    if (!code || typeof at !== 'number' || !Number.isFinite(at) || at < 0) continue
    const clamped = Math.min(at, now)
    const prev = latest.get(code)
    if (prev === undefined || clamped > prev) latest.set(code, clamped)
  }
  return [...latest.entries()]
    .map(([code, at]) => ({ code, at }))
    .sort((a, b) => a.at - b.at)
    .slice(-AFFILIATE_CLICKS_MAX)
}

/** Merges raw stored entries (`{ c, t }`) from `localStorage` and `sessionStorage` by latest time per code (max 3). */
export function mergeAffiliateClicks(localRaw: unknown, sessionRaw: unknown, now = Date.now()): AffiliateClick[] {
  const toWire = (raw: unknown) =>
    Array.isArray(raw)
      ? raw.map((x) => (x && typeof x === 'object' ? { code: (x as { c?: unknown }).c, at: (x as { t?: unknown }).t } : null))
      : []
  return parseAffiliateClicks([...toWire(localRaw), ...toWire(sessionRaw)], now)
}

/**
 * Classic synchronous `<head>` script emitted only while affiliates are enabled. Captures the query parameter into
 * `sessionStorage` (always, so pressing Tolak on this page keeps this visit's code) and `localStorage` (unless
 * Pelacakan consent was refused, in which case any kept `localStorage` value is removed), keeps the last 3
 * deduplicated codes by time, and strips the parameter via `history.replaceState` before any tag runs.
 */
export function affiliateHeadScript(queryCode: string): string {
  const q = JSON.stringify(queryCode.toLowerCase())
  const key = JSON.stringify(AFFILIATE_STORAGE_KEY)
  const choiceKey = JSON.stringify(CHOICE_KEY)
  const choiceLife = CHOICE_LIFE
  return `(function(){var q=${q},k=${key},ck=${choiceKey},cl=${choiceLife},now=Date.now(),no=false;` +
    `try{var cv=JSON.parse(localStorage.getItem(ck)||'null');no=!!(cv&&cv.choice==='no'&&typeof cv.at==='number'&&now-cv.at<cl);}catch(e){}` +
    `if(no){try{localStorage.removeItem(k);}catch(e){}}` +
    `var s=location.search;if(!s||s.length<2)return;` +
    `var p=s.slice(1).split('&'),keep=[],code=null;` +
    `for(var i=0;i<p.length;i++){var seg=p[i];if(!seg)continue;var eq=seg.indexOf('='),rk=eq<0?seg:seg.slice(0,eq),rv=eq<0?'':seg.slice(eq+1),dk=rk;` +
    `try{dk=decodeURIComponent(rk.replace(/\\+/g,' '));}catch(e){}` +
    `if(dk.toLowerCase()===q){try{code=decodeURIComponent(rv.replace(/\\+/g,' '));}catch(e){code=rv;}}else{keep.push(seg);}}` +
    `if(code===null)return;` +
    `try{history.replaceState(history.state,'',location.pathname+(keep.length?'?'+keep.join('&'):'')+location.hash);}catch(e){}` +
    `var c=String(code).trim().toUpperCase();if(!/^[A-Z0-9]{3,20}$/.test(c))return;` +
    `var targets=no?[sessionStorage]:[sessionStorage,localStorage];` +
    `for(var ti=0;ti<targets.length;ti++){try{var st=targets[ti],arr=[];try{arr=JSON.parse(st.getItem(k)||'[]');}catch(e){}if(!Array.isArray(arr))arr=[];` +
    `var out=[];for(var j=0;j<arr.length;j++){var x=arr[j];if(x&&typeof x.c==='string'&&/^[A-Z0-9]{3,20}$/.test(x.c)&&typeof x.t==='number'&&isFinite(x.t)&&x.t>=0&&x.c!==c)out.push({c:x.c,t:x.t});}` +
    `out.push({c:c,t:now});out.sort(function(a,b){return a.t-b.t;});st.setItem(k,JSON.stringify(out.slice(-${AFFILIATE_CLICKS_MAX})));}catch(e){}}` +
    `})();`
}

export type AffiliateSettingsInput = {
  enabled: boolean
  queryCode: string
  separator: AffiliateSeparator
  name: string
  days: number
  rate: number
  countReseller: boolean
  minPayout: number
  payoutDay: number
  payoutMode: AffiliatePayoutMode
  signupOpen: boolean
  autoApprove: boolean
  terms: string
}

export type AffiliateTermsVersion = {
  version: number
  body: string
  createdAt: number
}

export type AffiliateSettingsView = AffiliateSettingsInput & {
  termsVersion: number | null
  balanceEnabled: boolean
  memberCount: number
  waitDays: number
  arrivalDays: number
}

export function parseAffiliateSettings(value: unknown): { value: AffiliateSettingsInput } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const errors: Record<string, string> = {}

  const enabled = v.enabled === true
  const queryCode = typeof v.queryCode === 'string' ? v.queryCode.trim().toLowerCase() : ''
  if (!/^[a-z0-9_]{2,20}$/.test(queryCode)) {
    errors.queryCode = 'Query Code hanya huruf kecil, angka, dan garis bawah (2–20 karakter).'
  } else if (isReservedQueryCode(queryCode)) {
    errors.queryCode = `"${queryCode}" sudah dipakai halaman toko atau pelacakan. Pilih nama lain.`
  }

  const separator = (v.separator === '-' || v.separator === '_' || v.separator === '.') ? v.separator : null
  if (!separator) errors.separator = 'Pilih pemisah kode kupon (-, _, atau .).'

  const name = typeof v.name === 'string' ? v.name.trim() : ''
  if (!name || name.length > 80) errors.name = 'Isi nama program (1–80 karakter).'

  const days = v.days
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 365) {
    errors.days = 'Masa aktif harus bilangan bulat 1 sampai 365 hari.'
  }

  const rate = v.rate
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0.1 || rate > 90 || Math.round(rate * 10) !== rate * 10) {
    errors.rate = 'Komisi harus antara 0,1% sampai 90% (maksimal 1 angka di belakang koma).'
  }

  const minPayout = v.minPayout
  if (typeof minPayout !== 'number' || !Number.isInteger(minPayout) || minPayout < 1 || minPayout > 100_000_000) {
    errors.minPayout = 'Pembayaran minimal antara Rp1 sampai Rp100.000.000.'
  }

  const payoutDay = v.payoutDay
  if (typeof payoutDay !== 'number' || !Number.isInteger(payoutDay) || payoutDay < 0 || payoutDay > 31) {
    errors.payoutDay = 'Tanggal pencairan harus 0 (Tidak Ada) atau 1 sampai 31.'
  }

  const payoutMode = (v.payoutMode === 'bank' || v.payoutMode === 'balance' || v.payoutMode === 'both') ? v.payoutMode : null
  if (!payoutMode) errors.payoutMode = 'Pilih cara pencairan komisi.'

  const terms = typeof v.terms === 'string' ? v.terms.replace(/\r\n/g, '\n').trim() : ''
  if (terms.length > AFFILIATE_TERMS_MAX) {
    errors.terms = `Syarat terlalu panjang (maks. ${AFFILIATE_TERMS_MAX.toLocaleString('id-ID')} karakter).`
  } else if (enabled && !terms) {
    errors.terms = 'Isi syarat program sebelum mengaktifkan Afiliasi.'
  }

  if (Object.keys(errors).length) return { errors }
  return {
    value: {
      enabled,
      queryCode,
      separator: separator!,
      name,
      days: days as number,
      rate: Math.round((rate as number) * 10) / 10,
      countReseller: v.countReseller === true,
      minPayout: minPayout as number,
      payoutDay: payoutDay as number,
      payoutMode: payoutMode!,
      signupOpen: v.signupOpen === true,
      autoApprove: v.autoApprove === true,
      terms,
    },
  }
}

export type AffiliatePayoutInput = {
  payoutMethod: AffiliatePayoutMethod
  bankName: string
  bankNumber: string
  bankOwner: string
}

export function parseAffiliatePayout(value: unknown, requireBank: boolean): { value: AffiliatePayoutInput } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const payoutMethod = v.payoutMethod === 'bank' || v.payoutMethod === 'balance' ? v.payoutMethod : null
  if (!payoutMethod) return null
  const errors: Record<string, string> = {}
  const bankName = typeof v.bankName === 'string' ? v.bankName.trim() : ''
  const bankOwner = typeof v.bankOwner === 'string' ? v.bankOwner.trim() : ''
  const cleaned = typeof v.bankNumber === 'string' ? cleanBankNumber(v.bankNumber) : null
  if (payoutMethod === 'bank' && requireBank) {
    if (bankName.length < 2 || bankName.length > 40) errors.bankName = 'Isi nama bank (2–40 karakter).'
    if (!cleaned) errors.bankNumber = 'Isi nomor rekening yang valid (5–30 digit).'
    if (bankOwner.length < 2 || bankOwner.length > 80) errors.bankOwner = 'Isi nama pemilik rekening (2–80 karakter).'
  }
  if (Object.keys(errors).length) return { errors }
  return {
    value: {
      payoutMethod,
      bankName: payoutMethod === 'bank' ? bankName : '',
      bankNumber: payoutMethod === 'bank' ? (cleaned ?? '') : '',
      bankOwner: payoutMethod === 'bank' ? bankOwner : '',
    },
  }
}

export type AffiliateJoinInput = AffiliatePayoutInput & { agreed: boolean; termsVersion: number }

export function parseAffiliateJoin(value: unknown): { value: AffiliateJoinInput } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  if (typeof v.termsVersion !== 'number' || !Number.isInteger(v.termsVersion) || v.termsVersion < 1) return null
  if (v.agreed !== true) return { errors: { agreed: 'Centang persetujuan syarat terlebih dahulu.' } }
  const payout = parseAffiliatePayout(v, true)
  if (!payout) return null
  if ('errors' in payout) return payout
  return { value: { ...payout.value, agreed: true, termsVersion: v.termsVersion } }
}

export type AffiliateAction =
  | { action: 'approve' }
  | { action: 'reject'; reason: string }
  | { action: 'stop'; reason: string }
  | { action: 'restart' }
  | { action: 'code'; code: string }

export function parseAffiliateAction(value: unknown): { value: AffiliateAction } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  if (v.action === 'approve') return { value: { action: 'approve' } }
  if (v.action === 'restart') return { value: { action: 'restart' } }
  if (v.action === 'reject' || v.action === 'stop') {
    const reason = typeof v.reason === 'string' ? v.reason.trim() : ''
    if (reason.length < AFFILIATE_REASON_MIN || reason.length > AFFILIATE_REASON_MAX) {
      return { errors: { reason: `Isi alasan (${AFFILIATE_REASON_MIN}–${AFFILIATE_REASON_MAX} karakter).` } }
    }
    return { value: { action: v.action, reason } }
  }
  if (v.action === 'code') {
    const code = normalizeAffiliateCode(v.code)
    if (!code) {
      return { errors: { code: `Kode harus ${AFFILIATE_CODE_MIN}–${AFFILIATE_CODE_MAX} huruf besar atau angka tanpa pemisah.` } }
    }
    return { value: { action: 'code', code } }
  }
  return null
}

export type AffiliateSummaryView = {
  id: number
  code: string
  status: AffiliateStatus
  payoutMethod: AffiliatePayoutMethod
  bankName: string | null
  bankNumber: string | null
  bankOwner: string | null
  reason: string
  agreedVersion: number | null
  agreedAt: number | null
  createdAt: number
  updatedAt: number
  customer: { code: string; name: string; email: string } | null
}

export type AffiliateSignupPageView = {
  program: {
    name: string
    rate: number
    days: number
    minPayout: number
    payoutDay: number
    payoutMode: AffiliatePayoutMode
    autoApprove: boolean
    signupOpen: boolean
  }
  balanceEnabled: boolean
  latestTerms: AffiliateTermsVersion | null
  account: { name: string; email: string; type: 'login' | 'manual'; isStaffSession: boolean } | null
  membership: { status: AffiliateStatus; code: string; reason: string } | null
}

export type AffiliateSummaryMini = {
  code: string
  status: AffiliateStatus
}

export type StoreAffiliateCoupon = {
  code: string
  combinedCode: string
  name: string
}

export type StoreAffiliateProduct = {
  name: string
  slug: string
}

export type StoreAffiliateRules = {
  queryCode: string
  separator: AffiliateSeparator
  days: number
  rate: number
  waitDays: number
  arrivalDays: number
  minPayout: number
  payoutDay: number
  countReseller: boolean
  origin: string
}

export type StoreAffiliateBalance = {
  total: number
  pending: number
  paid: number
}

export type StoreAffiliateCommissionItem = {
  date: string
  source: 'link' | 'coupon'
  couponCode: string | null
  rate: number
  net: number
  amount: number
  state: CommissionState
  cancelReason: string | null
}

export type StoreAffiliateAdjustmentItem = {
  date: string
  delta: number
  after: number
  reason: string
}

export type StoreAffiliatePayoutItem = {
  paidDate: string
  method: AffiliatePayoutMethod
  grossAmount: number
  taxAmount: number
  netAmount: number
  months: string[]
  status: PayoutStatus
  cancelReason: string | null
  bankName: string | null
  bankNumber: string | null
}

export type StoreAffiliateView = {
  programEnabled: boolean
  programName: string
  payoutMode: AffiliatePayoutMode
  balanceEnabled: boolean
  isStaffSession: boolean
  code: string
  status: AffiliateStatus
  payoutMethod: AffiliatePayoutMethod
  bankName: string | null
  bankNumber: string | null
  bankOwner: string | null
  reason: string
  agreedVersion: number | null
  agreedAt: number | null
  agreedTerms: AffiliateTermsVersion | null
  latestTerms: AffiliateTermsVersion | null
  needsAgreement: boolean
  rules?: StoreAffiliateRules
  balance?: StoreAffiliateBalance
  coupons?: StoreAffiliateCoupon[]
  products?: StoreAffiliateProduct[]
}

/**
 * Builds a safe affiliate link for `/akun/afiliasi`. Accepts only addresses belonging to `storeOrigin`
 * (relative `/...` or full URL matching `storeOrigin`), refuses other hosts/schemes/protocol-relative paths,
 * replaces any existing `queryCode` param (case-insensitive), and preserves other params and `#hash`.
 */
export function buildAffiliateLink(
  rawInput: string,
  storeOrigin: string,
  queryCode: string,
  affiliateCode: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const input = rawInput.trim()
  if (!input) return { ok: false, error: 'Masukkan alamat halaman toko terlebih dahulu.' }
  if (input.startsWith('//') || input.includes('\\')) {
    return { ok: false, error: 'Gunakan alamat halaman toko ini saja.' }
  }
  let base: URL
  try {
    base = new URL(storeOrigin)
  } catch {
    return { ok: false, error: 'Alamat toko belum valid.' }
  }
  let target: URL
  try {
    if (input.startsWith('/')) {
      target = new URL(input, base.origin)
    } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(input)) {
      // Explicit scheme (http:, https:, javascript:, etc.) — reject non-http(s) below.
      // Wait: treat `localhost:5198/...` as host:port when matching base.host!
      if (input.toLowerCase().startsWith(`${base.host.toLowerCase()}/`) || input.toLowerCase() === base.host.toLowerCase()) {
        target = new URL(`${base.protocol}//${input}`)
      } else {
        target = new URL(input)
      }
    } else {
      // Host without scheme (e.g. `toko.com/produk/x` or `127.0.0.1:5198/produk/x`).
      target = new URL(`${base.protocol}//${input}`)
    }
  } catch {
    return { ok: false, error: 'Alamat tidak valid.' }
  }
  if ((target.protocol !== 'http:' && target.protocol !== 'https:') || target.origin !== base.origin) {
    return { ok: false, error: 'Hanya alamat dari toko ini yang bisa dibuatkan tautan afiliasi.' }
  }
  const qLower = queryCode.toLowerCase()
  const params = new URLSearchParams(target.search)
  for (const key of [...params.keys()]) {
    if (key.toLowerCase() === qLower) params.delete(key)
  }
  params.set(queryCode, affiliateCode.toUpperCase())
  const search = params.toString()
  return { ok: true, url: `${target.origin}${target.pathname}${search ? `?${search}` : ''}${target.hash}` }
}

// --- 16m Part 1: commissions, states, integer math, and Ubah Komisi ---

export type CommissionState = 'waiting_payment' | 'pending' | 'ready' | 'paid' | 'cancelled'
export type CommissionEntryKind = 'order' | 'order_adjust' | 'staff' | 'payout' | 'payout_cancel'

export const COMMISSION_STATE_LABELS: Record<CommissionState, string> = {
  waiting_payment: 'Menunggu pembayaran',
  pending: 'Tertunda',
  ready: 'Siap Dicairkan',
  paid: 'Dicairkan',
  cancelled: 'Batal',
}

export const COMMISSION_ENTRY_KIND_LABELS: Record<CommissionEntryKind, string> = {
  order: 'Komisi order',
  order_adjust: 'Perubahan order',
  staff: 'Penyesuaian',
  payout: 'Pencairan',
  payout_cancel: 'Batal pencairan',
}
export const AFFILIATE_ENTRY_LABELS = COMMISSION_ENTRY_KIND_LABELS

export const COMMISSION_ADJUST_MAX = 10_000_000

/** Computes commission = floor(net * rate / 100) using integer tenths (zero floating point drift). */
export function commissionAmountOf(net: number, ratePercent: number): number {
  if (!Number.isFinite(net) || net <= 0 || !Number.isFinite(ratePercent) || ratePercent <= 0) return 0
  const tenths = Math.round(ratePercent * 10)
  if (tenths <= 0) return 0
  return Math.floor((Math.trunc(net) * tenths) / 1000)
}

const UNPAID_CLOSED = new Set(['cancelled', 'expired', 'rejected', 'failed'])

/** Single pure function deriving a commission's state and cancel reason from order facts. */
export function commissionStateOf(facts: {
  noCommissionReason: AffiliateNoCommissionReason | null
  staffCancelled: boolean
  staffCancelReason: string | null
  paidAt: number | null
  paymentStatus: string
  paidPayoutId: number | null
  ready: boolean
  everReady: boolean
  net: number
}): { state: CommissionState; cancelReason: string | null } {
  if (facts.noCommissionReason === 'own_purchase') return { state: 'cancelled', cancelReason: 'Pembelian sendiri' }
  if (facts.noCommissionReason === 'reseller') return { state: 'cancelled', cancelReason: 'Pembelian reseller' }
  if (facts.staffCancelled) return { state: 'cancelled', cancelReason: facts.staffCancelReason ?? 'Ditolak staf' }
  if (facts.paidAt === null) {
    if (UNPAID_CLOSED.has(facts.paymentStatus)) return { state: 'cancelled', cancelReason: 'Pesanan dibatalkan' }
    return { state: 'waiting_payment', cancelReason: null }
  }
  if (facts.paidPayoutId !== null) return { state: 'paid', cancelReason: null }
  if (facts.paymentStatus === 'refunded' && facts.net <= 0) {
    return { state: 'cancelled', cancelReason: 'Pesanan direfund penuh' }
  }
  if (facts.ready || facts.everReady) return { state: 'ready', cancelReason: null }
  return { state: 'pending', cancelReason: null }
}

export type CommissionAdjustInput = {
  delta: number
  reason: string
  seenBalance: number
  idempotencyKey?: string
}

export function parseCommissionAdjust(value: unknown): { value: CommissionAdjustInput } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const delta = v.delta
  if (typeof delta !== 'number' || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > COMMISSION_ADJUST_MAX) {
    errors.delta = `Isi perubahan bukan nol, maksimal Rp${COMMISSION_ADJUST_MAX.toLocaleString('id-ID')}.`
  }
  const reason = typeof v.reason === 'string' ? v.reason.trim() : ''
  if (reason.length < AFFILIATE_REASON_MIN || reason.length > AFFILIATE_REASON_MAX) {
    errors.reason = `Isi alasan (${AFFILIATE_REASON_MIN}–${AFFILIATE_REASON_MAX} karakter).`
  }
  const seenBalance = v.seenBalance
  if (typeof seenBalance !== 'number' || !Number.isInteger(seenBalance)) return null
  const idempotencyKey = typeof v.idempotencyKey === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(v.idempotencyKey)
    ? v.idempotencyKey
    : undefined
  if (Object.keys(errors).length) return { errors }
  return {
    value: {
      delta: delta as number,
      reason,
      seenBalance,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
  }
}

export type CommissionBalanceView = {
  total: number
  pending: number
  paid: number
}

export type CommissionItemView = {
  orderId: number
  orderNumber: string
  affiliateId: number
  affiliateCode: string
  affiliateName: string | null
  rate: number
  source: 'link' | 'coupon'
  couponCode: string | null
  net: number
  amount: number
  state: CommissionState
  cancelReason: string | null
  readyDay: string | null
  updatedAt: number
  /** Included ONLY when caller also has `order.view`. */
  buyerName?: string
  /** Included ONLY when caller also has `order.view`. */
  buyerRegion?: string
  /** True when the order was adjusted/refunded after being marked Dicairkan (lowers next payout). */
  adjustedAfterPayout?: boolean
}

export type CommissionEntryView = {
  id: number
  orderId: number | null
  orderNumber: string | null
  delta: number
  after: number
  kind: CommissionEntryKind
  effectiveDay: string
  baseDay: string | null
  reason: string
  actor: string | null
  at: number
}

// --- 16m Part 2: affiliate payouts, optional Potongan pajak (Rp), and Batalkan Pencairan ---

export const AFFILIATE_PAYOUT_BATCH_MAX = 25
export const AFFILIATE_PAYOUT_NOTE_MAX = 200

export type PayoutStatus = 'paid' | 'cancelled'
export const PAYOUT_STATUS_LABELS: Record<PayoutStatus, string> = {
  paid: 'Dibayar',
  cancelled: 'Dibatalkan',
}

export type PayoutIneligibleReason = 'below_min' | 'balance_off' | 'no_customer' | 'no_bank'

export type AffiliatePayoutCandidateView = {
  affiliateId: number
  code: string
  name: string | null
  customerCode: string | null
  status: AffiliateStatus
  payoutMethod: AffiliatePayoutMethod
  bankName: string | null
  bankNumber: string | null
  bankOwner: string | null
  totalBalance: number
  payableAmount: number
  holdbackAmount: number
  minPayout: number
  eligible: boolean
  reason: PayoutIneligibleReason | null
  orderCount: number
  months: string[]
}

export type AffiliatePayoutView = {
  id: number
  affiliateId: number
  affiliateCode: string
  affiliateName: string | null
  method: AffiliatePayoutMethod
  grossAmount: number
  taxAmount: number
  netAmount: number
  months: string[]
  cutoffDay: string
  paidDate: string
  note: string
  bankName: string | null
  bankNumber: string | null
  bankOwner: string | null
  status: PayoutStatus
  cancelReason: string | null
  cancelledAt: number | null
  actor: string | null
  cancelledBy: string | null
  createdAt: number
}

export type PayoutBatchItemInput = {
  affiliateId: number
  seenAmount: number
  taxAmount: number
  seenMethod: AffiliatePayoutMethod
  seenBankName?: string
  seenBankNumber?: string
  seenBankOwner?: string
}

export type PayoutBatchInput = {
  items: PayoutBatchItemInput[]
  paidDate: string
  note: string
  idempotencyKey: string
}

const VALID_DAY = /^\d{4}-\d{2}-\d{2}$/
const isRealCalendarDay = (d: string) => VALID_DAY.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d

/** Formats `YYYY-MM-DD` as Indonesian short date (`31 Des 2026`). */
export function formatShortDate(day: string): string {
  if (!VALID_DAY.test(day)) return day
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/** Formats `YYYY-MM` list into short Indonesian month labels (`Des 2026, Jan 2027`). */
export function formatPayoutMonths(months: string[]): string {
  return months
    .map((m) => {
      if (!/^\d{4}-\d{2}$/.test(m)) return m
      return new Date(`${m}-01T00:00:00Z`).toLocaleDateString('id-ID', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    })
    .join(', ')
}

export function parsePayoutBatch(value: unknown, today: string): { value: PayoutBatchInput } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const errors: Record<string, string> = {}

  const paidDate = typeof v.paidDate === 'string' ? v.paidDate.trim() : ''
  if (!isRealCalendarDay(paidDate)) {
    errors.paidDate = 'Isi tanggal pencairan yang valid.'
  } else if (paidDate > today) {
    errors.paidDate = 'Tanggal pencairan tidak boleh di masa depan.'
  }

  const note = typeof v.note === 'string' ? v.note.trim() : ''
  if (note.length > AFFILIATE_PAYOUT_NOTE_MAX) {
    errors.note = `Catatan maksimal ${AFFILIATE_PAYOUT_NOTE_MAX} karakter.`
  }

  const idempotencyKey = typeof v.idempotencyKey === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(v.idempotencyKey)
    ? v.idempotencyKey
    : ''
  if (!idempotencyKey) return null

  if (!Array.isArray(v.items) || v.items.length < 1) {
    errors.items = 'Pilih minimal satu afiliasi.'
  } else if (v.items.length > AFFILIATE_PAYOUT_BATCH_MAX) {
    errors.items = `Maksimal ${AFFILIATE_PAYOUT_BATCH_MAX} afiliasi per pencairan sekaligus.`
  }

  const items: PayoutBatchItemInput[] = []
  const seen = new Set<number>()
  if (Array.isArray(v.items)) {
    for (let i = 0; i < v.items.length; i++) {
      const raw = v.items[i]
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
      const r = raw as Record<string, unknown>
      const affiliateId = r.affiliateId
      const seenAmount = r.seenAmount
      if (typeof affiliateId !== 'number' || !Number.isInteger(affiliateId) || affiliateId < 1) return null
      if (seen.has(affiliateId)) continue
      seen.add(affiliateId)
      if (typeof seenAmount !== 'number' || !Number.isInteger(seenAmount) || seenAmount < 1) return null
      // P1: require method (and bank account snapshot when method is 'bank') as shown on screen.
      const seenMethod = r.seenMethod === 'bank' || r.seenMethod === 'balance' ? r.seenMethod : null
      if (!seenMethod) return null
      let seenBankName: string | undefined
      let seenBankNumber: string | undefined
      let seenBankOwner: string | undefined
      if (seenMethod === 'bank') {
        if (typeof r.seenBankName !== 'string' || typeof r.seenBankNumber !== 'string' || typeof r.seenBankOwner !== 'string') return null
        seenBankName = r.seenBankName
        seenBankNumber = r.seenBankNumber
        seenBankOwner = r.seenBankOwner
      }
      const taxRaw = r.taxAmount === undefined || r.taxAmount === null || r.taxAmount === '' ? 0 : r.taxAmount
      if (typeof taxRaw !== 'number' || !Number.isInteger(taxRaw) || taxRaw < 0) {
        errors[`tax_${affiliateId}`] = 'Potongan pajak harus bilangan bulat minimal Rp0.'
      }
      items.push({
        affiliateId,
        seenAmount,
        taxAmount: typeof taxRaw === 'number' && Number.isInteger(taxRaw) && taxRaw >= 0 ? taxRaw : 0,
        seenMethod,
        ...(seenMethod === 'bank' ? { seenBankName, seenBankNumber, seenBankOwner } : {}),
      })
    }
  }
  if (Object.keys(errors).length) return { errors }
  return { value: { items, paidDate, note, idempotencyKey } }
}

export function parsePayoutCancel(value: unknown): { value: { reason: string } } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const reason = typeof v.reason === 'string' ? v.reason.trim() : ''
  if (reason.length < AFFILIATE_REASON_MIN || reason.length > AFFILIATE_REASON_MAX) {
    return { errors: { reason: `Isi alasan (${AFFILIATE_REASON_MIN}–${AFFILIATE_REASON_MAX} karakter).` } }
  }
  return { value: { reason } }
}
