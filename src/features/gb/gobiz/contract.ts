// Shared by client and server.
import { inspectStaticQris } from '@/features/gb/qris/emv'

/** How often outlets with pending invoices are polled. The reference used 1 minute; kriskris updates every 5 s. */
export const POLL_INTERVAL_MS = 10_000

export type GobizStatus = 'active' | 'expired'

export type GobizOutlet = { id: string; name: string }

/** The bridge's GoBiz login as the dashboard shows it. Tokens never leave the server. */
export type GobizConnection = {
  /** The login identity: an email, or a masked phone number for OTP logins. */
  account: string
  status: GobizStatus
  outlets: GobizOutlet[]
  last_error: string | null
  last_polled_at: number | null
  connected_at: number
}

/**
 * Everything the bridge needs to receive payments, one for the whole bridge: the login, the chosen outlet and
 * the outlet's static QRIS payload. Merchants (websites) share it.
 */
export type GobizSetup = {
  connection: GobizConnection | null
  outlet_id: string | null
  outlet_name: string | null
  qris_payload: string | null
}

/** True when invoices can be created: a QRIS payload, a chosen outlet and a live session. */
export const setupReady = (setup: GobizSetup | undefined) => !!setup && !!setup.qris_payload && !!setup.outlet_id && setup.connection?.status === 'active'

/** Validates the static QRIS payload; an empty value clears it. */
export function parseQris(value: unknown): { qris_payload: string | null } | { error: string } {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>).qris_payload : undefined
  const text = typeof raw === 'string' ? raw.trim() : raw ?? null
  if (text === null || text === '') return { qris_payload: null }
  if (typeof text !== 'string' || text.length > 512) return { error: 'Payload QRIS tidak valid.' }
  const checked = inspectStaticQris(text)
  return 'error' in checked ? checked : { qris_payload: text }
}

export type GobizLogin = { email: string; password: string }

/** Validates the login form. The password is passed to GoBiz once and never stored. */
export function parseGobizLogin(value: unknown): GobizLogin | { error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data login tidak valid.' }
  const { email, password } = value as Record<string, unknown>
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.length > 200) return { error: 'Isi email akun GoBiz yang valid.' }
  if (typeof password !== 'string' || !password || password.length > 200) return { error: 'Isi password akun GoBiz.' }
  return { email: email.trim().toLowerCase(), password }
}

/**
 * Normalizes an Indonesian phone number to the bare national format the portal sends (812…): strips
 * spaces, dashes, dots, and parentheses, then a leading +, 62, or 0. Null when fewer than 7 digits remain.
 */
export function normalizePhone(input: string): string | null {
  let phone = input.trim().replace(/[\s\-.()]/g, '').replace(/^\+/, '')
  if (phone.startsWith('62') && phone.length > 7) phone = phone.slice(2)
  phone = phone.replace(/^0/, '')
  return /^\d{7,15}$/.test(phone) ? phone : null
}

/** How an OTP login is shown later: +62 812•••7890. */
export const maskPhone = (phone: string) => `+62 ${phone.slice(0, 3)}•••${phone.slice(-4)}`

export function parseOtpRequest(value: unknown): { phone: string } | { error: string } {
  const phone = value && typeof value === 'object' && typeof (value as Record<string, unknown>).phone === 'string'
    ? normalizePhone((value as Record<string, string>).phone) : null
  return phone ? { phone } : { error: 'Isi nomor HP akun GoBiz, misalnya 0812 3456 7890.' }
}

export function parseOtpCode(value: unknown): { otp: string } | { error: string } {
  const otp = value && typeof value === 'object' ? (value as Record<string, unknown>).otp : undefined
  return typeof otp === 'string' && /^\d{4,8}$/.test(otp.trim()) ? { otp: otp.trim() } : { error: 'Isi kode OTP dari SMS.' }
}

/** What the dashboard needs after a code was sent. The otp_token itself stays on the server. */
export type OtpSent = { phone: string; length: number; expires_at: number; resend_at: number | null }
