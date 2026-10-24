import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { Post } from '@/posts'
export { save as POST } from '@/server/posts'

export const GET: Handler<Env> = async (c) => {
const { results } = await c.env.DB.prepare('SELECT * FROM posts ORDER BY updated_at DESC, id DESC').all<Post>()
  return c.json(results)

}
