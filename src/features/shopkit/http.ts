// Small helpers shared by Shopkit's API routes.
import type { Context } from 'hono'
import type { Env } from '@/server/types'

export const PRODUCT_CODE = /^P-[A-Za-z0-9]{5}$/

/** A positive integer path parameter, or null. */
export function idParam(c: Context<Env>, name = 'id'): number | null {
  const id = c.req.param(name)
  return id && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null
}

export const productMissing = (c: Context<Env>) => c.json({ error: 'Produk tidak ditemukan.' }, 404)
export const notFound = (c: Context<Env>, what: string) => c.json({ error: `${what} tidak ditemukan.` }, 404)
export const invalidRequest = (c: Context<Env>) => c.json({ error: 'Permintaan tidak valid.' }, 400)
