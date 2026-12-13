// Small helpers the routes share. Runs in the Worker.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { UUID } from './contract'

/** The `:id` parameter when it is a UUID. */
export const idParam = (c: Context<Env>) => {
  const id = c.req.param('id')
  return id && UUID.test(id) ? id.toLowerCase() : null
}
export const missing = (c: Context<Env>) => c.json({ error: 'Data tidak ditemukan.' }, 404)
export const searchOf = (c: Context<Env>) => new URL(c.req.url).search
/** The answer of a change that the rules may refuse. */
export const outcome = (c: Context<Env>, result: { ok: true } | { ok: false; error: string }) => result.ok ? c.json({ ok: true }) : c.json({ error: result.error }, 409)
/**
 * Refuses work made by another account than the one signed in (a shared phone, where someone else signed in meanwhile).
 * The device keeps it until its owner signs in again.
 */
export const otherAccount = (c: Context<Env>, userId: unknown) =>
  Number(userId) === c.get('user').id ? null : c.json({ error: 'Data ini milik akun lain. Masuk dengan akun tersebut untuk mengirimnya.', code: 'account' }, 409)
