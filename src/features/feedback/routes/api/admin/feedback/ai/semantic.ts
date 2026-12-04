import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { bad } from '@/features/feedback/http'

/** `{ enabled }`: turns semantic search on (the help is embedded in the background) or off (the index is emptied). */
export const PUT: Handler<Env> = async (c) => {
  const input = await jsonInput(c) as { enabled?: unknown } | null
  if (typeof input?.enabled !== 'boolean') return bad(c, 'Nilai enabled harus true atau false.')
  return c.json(await database(c.env).feedbackSetSemantic(input.enabled))
}

/** Embeds every chunk again (after restoring a backup). */
export const POST: Handler<Env> = async (c) => c.json(await database(c.env).feedbackRebuildSemantic())
