import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { Category } from '@/posts'
export { save as POST } from '@/server/categories'

export const GET: Handler<Env> = async (c) => {
const { results } = await c.env.DB.prepare('SELECT categories.*, count(posts.id) AS post_count FROM categories LEFT JOIN posts ON posts.category_id = categories.id GROUP BY categories.id ORDER BY categories.name, categories.id').all<Category>()
  return c.json(results)

}
