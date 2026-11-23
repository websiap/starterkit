import type { Context } from 'hono'
import type { Env } from '@/server/types'

/**
 * The help line for the floating WhatsApp button on the public pages: the CS number (`donations.csWhatsapp`) and its
 * caption. A page without a number shows no button.
 */
export function helpLine(c: Context<Env>): { number: string; text: string } {
  const settings = c.get('publicSettings')
  return {
    number: String(settings?.['donations.csWhatsapp'] ?? ''),
    text: String(settings?.['donations.whatsappButtonText'] ?? ''),
  }
}
