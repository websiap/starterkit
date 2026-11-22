import type { Context } from 'hono'
import type { Env } from '@/server/types'

// Who may frame what (PLAN phase 8 item 2, DESIGN §6). An embed fragment is meant to sit inside someone else's page,
// so it carries a `frame-ancestors` allowlist instead of refusing to be framed at all: this site, plus the origins an
// administrator lists in `donations.embedOrigins`. Every other page refuses foreign frames outright — the campaign
// page takes money and the workspace holds a session, and neither should be clickjackable.

/** The longest allowlist read from the setting: a bounded header, not a scrape target. */
const MAX_ORIGINS = 10

/**
 * The origins of `donations.embedOrigins`, cleaned: one per line or comma, an absolute `scheme://host[:port]` with no
 * path, query or fragment. Anything else is dropped rather than quoted into a header. `http://localhost` stays
 * allowed so an embed can be tried from a local page before it is pasted into a real site.
 */
export function embedOrigins(value: unknown): string[] {
  if (typeof value !== 'string') return []
  const found: string[] = []
  for (const entry of value.split(/[\s,]+/)) {
    const text = entry.trim().toLowerCase()
    if (!text) continue
    // A scheme, a host, and an optional port — no trailing slash, no glob, no wildcard.
    if (!/^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/.test(text)) continue
    if (text.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(text)) continue
    if (!found.includes(text)) found.push(text)
    if (found.length === MAX_ORIGINS) break
  }
  return found
}

/** The `frame-ancestors` value for an embed fragment: this site first, then the allowed origins. */
export const embedPolicy = (origins: string[]) => ["'self'", ...origins].join(' ')

/** The same policy, read from the request's public settings. */
export const embedPolicyOf = (c: Context<Env>) => embedPolicy(embedOrigins(c.get('publicSettings')?.['donations.embedOrigins']))

/**
 * Sets the framing headers of an embed fragment: only this site and the allowed origins may frame it. The app's own
 * pages use `denyFraming` instead.
 */
export function allowFraming(c: Context<Env>): string {
  const policy = embedPolicyOf(c)
  c.header('Content-Security-Policy', `frame-ancestors ${policy}`)
  return policy
}

/** Refuses every frame: an account page, the campaign page, the receipt, the listing. */
export function denyFraming(c: Context<Env>): void {
  c.header('Content-Security-Policy', "frame-ancestors 'none'")
}
