// Template WhatsApp (pure): named messages staff open in WhatsApp from an order (`wa.me`, no API), filled with the
// same `{{ variables }}` as emails.
import type { FieldErrors } from './contract'

export type WhatsappTemplate = { id: number; name: string; body: string }
export type WhatsappTemplateInput = { name: string; body: string }
/** An order's templates, filled, and who they can go to. */
export type OrderWhatsapp = {
  buyer: { name: string; phone: string }
  dropshipper: { name: string; phone: string } | null
  messages: { id: number; name: string; text: string }[]
}
export const WHATSAPP_LIMITS = { name: 60, body: 4000, templates: 50 } as const

export function parseWhatsappTemplate(value: unknown): { value: WhatsappTemplateInput } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  if (typeof v.name !== 'string' || typeof v.body !== 'string') return null
  const name = v.name.trim(), body = v.body.replace(/\r\n/g, '\n').trim()
  const errors: Record<string, string> = {}
  if (!name || name.length > WHATSAPP_LIMITS.name) errors.name = `Isi nama template (maks. ${WHATSAPP_LIMITS.name} karakter).`
  if (!body || body.length > WHATSAPP_LIMITS.body) errors.body = `Isi pesan (maks. ${WHATSAPP_LIMITS.body.toLocaleString('id-ID')} karakter).`
  if (Object.keys(errors).length) return { errors }
  return { value: { name, body } }
}
