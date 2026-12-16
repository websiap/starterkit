import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseNote } from '@/features/notes/contract'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { t } from '@/locale'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).listNotes(c.get('user').id, new URL(c.req.url).search))

/** Shared by POST (create) and PUT /api/notes/:id (update). */
export async function save(c: Context<Env>, id?: number) {
  const input = parseNote(await jsonInput(c))
  if (!input) return c.json({ error: t('Isi judul (maks. 200 karakter), isi catatan (maks. 100.000 karakter), dan status draf atau terbit.') }, 400)
  const note = await database(c.env).saveNote(c.get('user').id, input, id)
  if (!note) return c.json({ error: t('Catatan tidak ditemukan.') }, 404)
  return c.json(note, id === undefined ? 201 : 200)
}

export const POST: Handler<Env> = (c) => save(c)
