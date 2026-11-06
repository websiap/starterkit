import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PostList } from '@/features/posts/public/PostList'

export const GET: Handler<Env> = async (c) => {
  const posts = await database(c.env).listPublishedPosts()
  return c.render(<PostList posts={posts} />)
}
