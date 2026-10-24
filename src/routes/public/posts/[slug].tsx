import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { findPublishedPost } from '@/features/posts/server'
import { PostDetail } from '@/features/posts/public/PostDetail'

export const GET: Handler<Env> = async (c) => {
  const post = await findPublishedPost(c.env.DB, c.req.param('slug')!)
  if (!post) return c.notFound()
  return c.render(<PostDetail post={post} />)
}
