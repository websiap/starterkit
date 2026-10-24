import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { listPublishedPosts } from '@/features/posts/server'
import { PostList } from '@/features/posts/public/PostList'

export const GET: Handler<Env> = async (c) => {
  const posts = await listPublishedPosts(c.env.DB)
  return c.render(<PostList posts={posts} />)
}
