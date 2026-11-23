import type { Context } from 'hono'
import type { Env } from '@/server/types'

/** Refuses every frame: the campaign page takes money and the invoice is private, so neither is ever framed by another
 *  site (clickjacking). */
export function denyFraming(c: Context<Env>): void {
  c.header('Content-Security-Policy', "frame-ancestors 'none'")
}
