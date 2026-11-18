// The comment routes of an item (`/api/ruangtim/<items>/:id/comments`): the same two handlers for cards,
// announcements, and documents.
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import type { CommentTarget } from './comments'
import { commentInput } from './contract-tasks'
import { answer, idParam, invalid, userIdOf } from './http'

export function commentRoutes(type: CommentTarget, missing: string): { GET: Handler<Env>; POST: Handler<Env> } {
  return {
    /** Comments with their replies, oldest first. */
    GET: async c => {
      const id = idParam(c)
      if (!id) return c.json({ error: missing }, 404)
      return answer(c, await database(c.env).ruangtimComments(userIdOf(c), type, id))
    },
    /** `{ content, parentId? }` (TipTap JSON). */
    POST: async c => {
      const id = idParam(c)
      if (!id) return c.json({ error: missing }, 404)
      const body = await jsonInput(c)
      if (!body) return invalid(c)
      const input = commentInput(body)
      if ('error' in input) return answer(c, input)
      return answer(c, await database(c.env).ruangtimCreateComment(userIdOf(c), type, id, input), 201)
    },
  }
}
