// Flash sales (SPEC 17): the form's rules, what a sale is at a moment, and the price then. Browser-safe. Cached data
// holds the sale with its times, so every page and every order asks for the price at its own moment (`atMoment`).
import { whole } from './number'

export const FLASH_LIMITS = { price: 1000, quota: 1_000_000 }
export const FLASH_MESSAGES = {
  product: 'Flash sale hanya untuk produk dengan harga tetap di atas Rp1.000.',
  minimum: 'Harga flash sale minimal Rp1.000.',
  lower: 'Harga flash sale harus lebih rendah dari harga jual.',
  times: 'Waktu mulai dan berakhir wajib diisi.',
  order: 'Waktu berakhir harus setelah waktu mulai.',
  past: 'Waktu berakhir sudah lewat.',
  quota: 'Kuota flash sale harus angka 1 sampai 1.000.000, atau kosong.',
  left: (n: number) => `Kuota flash sale tinggal ${n}.`,
  voucher: 'Voucher tidak berlaku saat flash sale.',
  none: 'Flash sale tidak ditemukan.',
} as const

export type FlashInput = { price: number; startsAt: number; endsAt: number; quota: number | null }
/** `sold`: units ordered at the sale price by orders not expired or cancelled. */
export type FlashSale = FlashInput & { id: number; sold: number }

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Reads the form's flash sale; null or nothing means the product has none. */
export function readFlashSale(raw: unknown, product: { priceType: 'fixed' | 'pwyw'; price: number }, now: number):
  { ok: true; value: FlashInput | null } | { ok: false; error: string } {
  const M = FLASH_MESSAGES
  const fail = (error: string) => ({ ok: false, error }) as const
  if (!isRecord(raw)) return { ok: true, value: null }
  if (product.priceType !== 'fixed' || product.price <= FLASH_LIMITS.price) return fail(M.product)
  const price = whole(raw.price), startsAt = whole(raw.startsAt), endsAt = whole(raw.endsAt), quota = whole(raw.quota)
  if (price === null || Number.isNaN(price) || price < FLASH_LIMITS.price) return fail(M.minimum)
  if (price >= product.price) return fail(M.lower)
  if (!startsAt || !endsAt) return fail(M.times)
  if (endsAt <= startsAt) return fail(M.order)
  if (endsAt <= now) return fail(M.past)
  if (quota !== null && (Number.isNaN(quota) || quota < 1 || quota > FLASH_LIMITS.quota)) return fail(M.quota)
  return { ok: true, value: { price, startsAt, endsAt, quota } }
}

export type FlashState = 'scheduled' | 'running' | 'soldout' | 'ended'
export const FLASH_STATES: Record<FlashState, string> = { scheduled: 'Terjadwal', running: 'Berjalan', soldout: 'Kuota habis', ended: 'Berakhir' }

export function flashState(sale: FlashSale, now: number): FlashState {
  if (now >= sale.endsAt) return 'ended'
  if (now < sale.startsAt) return 'scheduled'
  return sale.quota !== null && sale.sold >= sale.quota ? 'soldout' : 'running'
}

/** What a buyer may know of a running sale: when it ends, the units left (null: no quota), and the price it replaces. */
export type RunningSale = { id: number; endsAt: number; left: number | null; normalPrice: number }

/** A product as it sells at a moment: while its sale runs, the sale price, with the selling price as the compare price. */
export function atMoment<T extends { price: number; comparePrice: number | null; flash: FlashSale | null }>(product: T, now: number): Omit<T, 'flash'> & { sale: RunningSale | null } {
  const { flash, ...rest } = product
  if (!flash || flashState(flash, now) !== 'running') return { ...rest, sale: null }
  return {
    ...rest, price: flash.price, comparePrice: product.price,
    sale: { id: flash.id, endsAt: flash.endsAt, left: flash.quota === null ? null : flash.quota - flash.sold, normalPrice: product.price },
  }
}

/** The next moment, after `now`, at which one of these sales changes a price; null when none does. */
export function nextFlashChange(sales: (FlashSale | null | undefined)[], now: number): number | null {
  const times = sales.flatMap((s) => (s ? [s.startsAt, s.endsAt] : [])).filter((t) => t > now)
  return times.length ? Math.min(...times) : null
}

/** "02:14:09", with whole days in front from one day up. */
export function countdownText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000)), days = Math.floor(s / 86_400)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${days ? `${days} hari ` : ''}${two(Math.floor((s % 86_400) / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`
}
