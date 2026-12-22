import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { PAGE_SIZE, parseBookmarkQuery, parseNewBookmark, parseSearch, summaryOf, type BookmarkSummaries, type NewBookmark } from '@/features/keepit/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** `q`: what the app's search takes too. `cursor`: the `next` of the page before. */
export const GET: Handler<Env> = async c => {
  const q = c.req.query('q')?.trim()
  const cursor = c.req.query('cursor')
  const db = database(c.env)
  const userId = c.get('user').id
  if (q) {
    let query
    try {
      query = parseSearch({ text: q, limit: PAGE_SIZE, cursor: cursor ? { offset: Number(cursor) } : null })
    } catch { return c.json({ error: 'Pencarian terlalu panjang.' }, 400) }
    const { bookmarks, nextCursor } = await db.keepitSearchBookmarks(userId, query)
    return c.json({ bookmarks: bookmarks.map(summaryOf), next: nextCursor && String(nextCursor.offset) } satisfies BookmarkSummaries)
  }
  let query
  try {
    const [createdAt, id] = cursor?.split('_') ?? []
    query = parseBookmarkQuery({ limit: PAGE_SIZE, cursor: cursor ? { createdAt, id } : null })
  } catch { return c.json({ error: 'Halaman tidak ditemukan.' }, 400) }
  const page = await db.keepitGetBookmarks(userId, query)
  if ('error' in page) return c.json({ error: 'Halaman tidak ditemukan.' }, 404)
  const { bookmarks, nextCursor } = page
  return c.json({ bookmarks: bookmarks.map(summaryOf), next: nextCursor && `${nextCursor.createdAt.toISOString()}_${nextCursor.id}` } satisfies BookmarkSummaries)
}

/** Saves a link. */
export const POST: Handler<Env> = async c => {
  let input: NewBookmark
  try {
    input = parseNewBookmark({ type: 'link', url: (await jsonInput(c))?.url, source: 'web' })
  } catch { return c.json({ error: 'Isi alamat yang diawali http:// atau https://.' }, 400) }
  const saved = await database(c.env).keepitCreateBookmark(c.get('user').id, input)
  if ('error' in saved) return c.json({ error: 'Tautan gagal disimpan.' }, 400)
  return c.json({ id: saved.id, alreadyExists: saved.alreadyExists }, saved.alreadyExists ? 200 : 201)
}
