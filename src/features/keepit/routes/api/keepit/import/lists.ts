import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { parseImportedLists, type ImportedList } from '@/features/keepit/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** The lists of an import file, before its bookmarks. */
export const POST: Handler<Env> = async c => {
  let lists: ImportedList[]
  try { lists = parseImportedLists(await jsonInput(c)) } catch { return c.json({ error: 'Daftar dalam berkas tidak bisa dibaca.' }, 400) }
  return c.json(await database(c.env).keepitImportLists(c.get('user').id, lists))
}
