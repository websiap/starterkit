// Area Pembeli (SPEC 11): what the browser and the Durable Object share. Pure, browser-safe.
import { isAddress } from '@/features/mail/contract'
import type { OrderStatus } from './order'
import type { ReviewInput } from './review'

export const BUYER_MESSAGES = {
  email: 'Email tidak valid.',
  // Neither may depend on whether the email has an order (SPEC 11, 27).
  sent: 'Jika email ini punya pesanan, kode sedang dikirim. Tunggu beberapa menit dan periksa juga folder spam. Jika tetap tidak ada, hubungi penjual.',
  trouble: 'Toko ini sedang bermasalah mengirim email, jadi kode mungkin tidak sampai. Coba lagi nanti atau hubungi penjual.',
  code: 'Kode salah atau kedaluwarsa.',
} as const

/** A code lives 10 minutes and takes 5 wrong tries; a session lasts 30 days (SPEC 11). */
export const BUYER_LIMITS = { codeMinutes: 10, codeTries: 5, sessionDays: 30 }
/** Code requests per email and per client, and sign-in tries per client, in the attempts window (15 minutes). */
export const BUYER_ATTEMPTS = { codeEmail: 3, codeClient: 10, signInClient: 30 }

export const readBuyerEmail = (value: unknown): string | null => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return email.length <= 254 && isAddress(email) ? email : null
}
export const readBuyerCode = (value: unknown): string | null => {
  const code = typeof value === 'string' ? value.replace(/\s/g, '') : ''
  return /^\d{6}$/.test(code) ? code : null
}

export type BuyerFile = { id: number; kind: 'upload' | 'link'; name: string; url: string | null; size: number | null }
/** An add-on bought: without files, it is something the creator delivers by hand. */
export type BuyerAddon = { name: string; description: string; files: BuyerFile[] }
export type BuyerProduct = { title: string; quantity: number; successMessage: string; files: BuyerFile[]; addons: BuyerAddon[]
  /** The product's code, when it takes reviews (SPEC 19), and the one this buyer wrote. */
  reviewCode: string | null; review: ReviewInput | null }
export type BuyerOrder = { number: string; name: string; status: OrderStatus; total: number; createdAt: number; paidAt: number | null; url: string; products: BuyerProduct[] }
export type BuyerArea = { email: string; paid: BuyerOrder[]; unpaid: BuyerOrder[] }
