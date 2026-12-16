import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { save } from './index'
import { t } from '@/locale'

const noteId = (c: Context<Env>) => {
  const id = c.req.param('id')
  return id && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null
}
const invalid = (c: Context<Env>) => c.json({ error: t('ID tidak valid.') }, 400)
const missing = (c: Context<Env>) => c.json({ error: t('Catatan tidak ditemukan.') }, 404)

export const GET: Handler<Env> = async (c) => {
  const id = noteId(c)
  if (id === null) return invalid(c)
  const note = await database(c.env).getNote(c.get('user').id, id)
  return note ? c.json(note) : missing(c)
}

export const PUT: Handler<Env> = (c) => {
  const id = noteId(c)
  return id === null ? invalid(c) : save(c, id)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = noteId(c)
  if (id === null) return invalid(c)
  return await database(c.env).deleteNote(c.get('user').id, id) ? c.json({ deleted: true }) : missing(c)
}
