import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { POST_LIMITS, POST_STATUSES, type PostStatus } from '@/features/feedback/contract'
import { bad, positiveId, postFailed } from '@/features/feedback/http'

/** `{ productId, ids, status?, boardId? }`: several posts to one status or board. */
export const PUT: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  const ids = Array.isArray(body?.ids) && body.ids.length <= POST_LIMITS.bulk ? body.ids.map(positiveId) : null
  if (!body || productId === null || !ids?.length || ids.includes(null)) return bad(c, 'Pilih masukannya.')
  const change: { status?: PostStatus; boardId?: number } = {}
  if (body.status !== undefined) {
    if (!POST_STATUSES.includes(body.status as PostStatus)) return bad(c, 'Status tidak valid.')
    change.status = body.status as PostStatus
  }
  if (body.boardId !== undefined) {
    const boardId = positiveId(body.boardId)
    if (boardId === null) return bad(c, 'Pilih papannya.')
    change.boardId = boardId
  }
  if (!Object.keys(change).length) return bad(c, 'Tidak ada yang diubah.')
  const result = await database(c.env).feedbackBulkUpdatePosts(productId, ids as number[], change)
  return 'error' in result ? postFailed(c, result.error) : c.json(result)
}
