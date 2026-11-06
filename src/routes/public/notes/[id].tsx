import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { NoteDetail } from '@/features/notes/public/NoteDetail'

export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id')!
  const note = /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? await database(c.env).findPublishedNote(Number(id)) : null
  if (!note) return c.notFound()
  return c.render(<NoteDetail note={note} />)
}
