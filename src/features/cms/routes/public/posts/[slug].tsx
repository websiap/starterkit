import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PostDetail } from '@/features/cms/posts/public/PostDetail'

export const GET: Handler<Env> = async (c) => {
  const post = await database(c.env).cmsFindPublishedPost(c.req.param('slug')!)
  if (!post) return c.notFound()
  return c.render(<PostDetail post={post} />)
}
