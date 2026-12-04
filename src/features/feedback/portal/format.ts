// Shared by the portal's server pages and its client entry: no React, Hono, or database imports.
import type { PostStatus } from '../contract'

const relative = new Intl.RelativeTimeFormat('id', { numeric: 'auto' })
const STEPS: [number, Intl.RelativeTimeFormatUnit][] = [[60, 'second'], [60, 'minute'], [24, 'hour'], [7, 'day'], [4.35, 'week'], [12, 'month'], [Infinity, 'year']]

/** "3 hari yang lalu" for a time in ms. A time ahead of this device's clock (a skewed clock) reads as "sekarang". */
export function ago(ms: number, now = Date.now()): string {
  let value = Math.min(ms - now, 0) / 1000
  for (const [size, unit] of STEPS) {
    if (Math.abs(value) < size) return relative.format(Math.round(value), unit)
    value /= size
  }
  return ''
}

/** Classes of a status badge (Tailwind). */
export const STATUS_CLASSES: Record<PostStatus, string> = {
  review: 'bg-muted text-muted-foreground',
  planned: 'bg-sky-100 text-sky-900',
  progress: 'bg-amber-100 text-amber-900',
  done: 'bg-emerald-100 text-emerald-900',
  closed: 'bg-zinc-200 text-zinc-700',
}

/** Where a portal page of a product lives: `/p/<slug>` for its home (a trailing slash redirects there). */
export const portalPath = (slug: string, path = '/') => path === '/' ? `/p/${slug}` : `/p/${slug}${path}`

/** The key of a product's visitor token in `localStorage` (docs/feedback/SPEC.md, "Visitor identity"). */
export const tokenKey = (slug: string) => `fb:v:${slug}`

const longDateFormat = new Intl.DateTimeFormat('id', { dateStyle: 'long', timeZone: 'Asia/Jakarta' })
/** "12 November 2026" for a time in ms (Jakarta time). */
export const longDate = (ms: number) => longDateFormat.format(new Date(ms))
