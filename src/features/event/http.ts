import type { Context } from 'hono'
import type { Env } from '@/server/types'

/** A positive integer path parameter, or null. */
export function idParam(c: Context<Env>, name = 'id'): number | null {
  const value = c.req.param(name)
  return value && /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null
}

export const invalidId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
export const bad = (c: Context<Env>, error: string) => c.json({ error }, 400)
export const eventMissing = (c: Context<Env>) => c.json({ error: 'Acara tidak ditemukan.' }, 404)
export const dateMissing = (c: Context<Env>) => c.json({ error: 'Jadwal tidak ditemukan.' }, 404)
