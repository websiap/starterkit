import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { parseImportedBookmarks } from '@/features/keepit/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** One batch of an import file. */
export const POST: Handler<Env> = async c => {
  let items: ReturnType<typeof parseImportedBookmarks>
  try { items = parseImportedBookmarks(await jsonInput(c)) } catch { return c.json({ error: 'Bookmark dalam berkas tidak bisa dibaca.' }, 400) }
  return c.json(await database(c.env).keepitImportBookmarks(c.get('user').id, items))
}
