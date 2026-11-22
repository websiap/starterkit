import type { Context } from 'hono'
import type { Env } from '@/server/types'

/**
 * What every public page of the feature needs from the institution's settings (PLAN phase 8 item 3): the help line for
 * the floating WhatsApp button, and the number as the `wa.me` link wants it. A page without a number shows no button.
 */
export function helpLine(c: Context<Env>): { number: string; text: string } {
  const settings = c.get('publicSettings')
  return {
    number: String(settings?.['donations.whatsappButton'] ?? ''),
    text: String(settings?.['donations.whatsappButtonText'] ?? ''),
  }
}
