// Small helpers shared by the kios routes (Worker side).
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { removeUnused } from './media'
import type { Written } from './contract'
import { forgetStorefront } from './public-cache'
import { database } from '@/server/db'

/** A positive integer id from a route parameter or a JSON value, or null. */
export function idOf(value: unknown): number | null {
  const n = typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value) ? Number(value) : value
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null
}

export const invalidId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
export const pageMissing = (c: Context<Env>) => c.json({ error: 'Halaman tidak ditemukan.' }, 404)
export const blockMissing = (c: Context<Env>) => c.json({ error: 'Blok tidak ditemukan.' }, 404)

/**
 * Answers a write: 404 for null, 422 with the rule's message, or the value. Deletes the images it left unused and
 * forgets this isolate's cached storefront.
 */
export async function answer<T>(c: Context<Env>, result: Written<T> | null, missing: (c: Context<Env>) => Response, status: 200 | 201 = 200) {
  if (!result) return missing(c)
  if (!result.ok) return c.json({ error: result.error }, 422)
  forgetStorefront()
  if (result.unusedKeys.length) c.executionCtx.waitUntil(removeUnused(c.env, result.unusedKeys))
  return c.json(result.value as object, status)
}

/** The site's origin, for links in emails. */
export const originOf = (c: Context<Env>) => new URL(c.req.url).origin

/** Sends the mail a write just queued, after the answer (the alarm retries what fails). */
export const deliverMailSoon = (c: Context<Env>) => c.executionCtx.waitUntil(database(c.env).mailDeliver().catch(() => undefined))

/** Answers an order write: 404 for null, the failure's status and message, or the value. Forgets cached stock. */
export function orderAnswer<T>(c: Context<Env>, result: { ok: true; value: T } | { ok: false; error: string; status: 404 | 409 | 422 | 429 | 502 } | null, status: 200 | 201 = 200) {
  if (!result) return c.json({ error: 'Tidak ditemukan.' }, 404)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  forgetStorefront()
  deliverMailSoon(c)
  return c.json(result.value as object, status)
}
