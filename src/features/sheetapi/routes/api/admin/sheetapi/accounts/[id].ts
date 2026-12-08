import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseAccountPatch, parseId } from '@/features/sheetapi/contract'

export const GET: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID akun Google tidak valid.' }, 400)
  const row = await database(c.env).sheetapiGetAccount(id)
  return row ? c.json(row) : c.json({ error: 'Akun Google tidak ditemukan.' }, 404)
}

export const PATCH: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  const patch = parseAccountPatch(await c.req.json().catch(() => null))
  if (!id || !patch) return c.json({ error: 'Perubahan akun Google tidak valid.' }, 400)
  const row = await database(c.env).sheetapiUpdateAccount(id, patch)
  return row ? c.json(row) : c.json({ error: 'Akun Google tidak ditemukan.' }, 404)
}

export const DELETE: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID akun Google tidak valid.' }, 400)
  const result = await database(c.env).sheetapiDeleteAccount(id)
  if (result === 'in-use') return c.json({ error: 'Pindahkan atau hapus semua token yang memakai akun Google ini terlebih dahulu.' }, 409)
  return result === 'deleted' ? c.json({ deleted: true }) : c.json({ error: 'Akun Google tidak ditemukan.' }, 404)
}
