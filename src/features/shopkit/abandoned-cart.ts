// Checkout Tertinggal (pure): a checkout the buyer started (email or phone given) without ordering. The checkout page
// records it under a random token kept in the browser; ordering removes it. One reminder email after a delay.
import { isAddress } from '@/features/mail/contract'
import { parseCartLines, type CartInputLine } from './cart-pricing'
import type { FieldErrors } from './contract'

export type AbandonedInput = { token: string | null; email: string; name: string; phone: string; lines: CartInputLine[] }
export type AbandonedItem = { name: string; variant: string; qty: number }
export type AbandonedCheckout = {
  id: number; email: string; name: string; phone: string
  items: AbandonedItem[]; subtotal: number
  customer: { code: string; name: string } | null
  createdAt: number; updatedAt: number; remindedAt: number | null
  /** The page that puts the cart back and opens Checkout. */
  recoverUrl: string
}

/** Records older than this are dropped; checkout tells the buyer so. */
export const ABANDONED_KEEP_DAYS = 30
export const ABANDONED_TOKEN = /^[0-9a-f]{32}$/

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export function parseAbandoned(value: unknown): { value: AbandonedInput } | FieldErrors | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const lines = parseCartLines(v)
  if (!lines || !lines.length) return null
  const token = v.token === null || v.token === undefined || v.token === '' ? null : typeof v.token === 'string' && ABANDONED_TOKEN.test(v.token) ? v.token : undefined
  if (token === undefined) return null
  const email = text(v.email, 254).toLowerCase()
  const phone = text(v.phone, 30)
  const validEmail = isAddress(email)
  if (!validEmail && phone.replace(/\D/g, '').length < 9) return { errors: { email: 'Isi email atau nomor telepon.' } }
  return { value: { token, email: validEmail ? email : '', name: text(v.name, 100), phone, lines } }
}

export const recoverPath = (token: string) => `/checkout/pulihkan/${token}`
