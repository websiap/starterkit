import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { Post } from '@/posts'
import { PublicLayout } from '@/public/layout'

const date = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })

export const GET: Handler<Env> = async (c) => {
const post = await c.env.DB.prepare("SELECT * FROM posts WHERE slug = ? AND status = 'published'").bind(c.req.param('slug')!).first<Post>()
  if (!post) return c.notFound()
  return c.render(<PublicLayout><main class="post-page"><a class="back-link" href="/">← Semua catatan</a><p class="eyebrow">CATATAN & CERITA</p><h1>{post.title}</h1><time datetime={post.created_at}>{date.format(new Date(post.created_at))}</time><div class="post-content">{post.content}</div></main></PublicLayout>)

}
