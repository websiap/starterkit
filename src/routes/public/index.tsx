import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { Post } from '@/posts'
import { PublicLayout } from '@/public/layout'

const date = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })

export const GET: Handler<Env> = async (c) => {
const { results } = await c.env.DB.prepare("SELECT id, title, slug, substr(content, 1, 220) AS content, created_at FROM posts WHERE status = 'published' ORDER BY created_at DESC, id DESC").all<Post>()
  return c.render(<PublicLayout><main><section class="hero"><p class="eyebrow">CATATAN & CERITA</p><h1>Ide yang tumbuh.<br />Cerita yang <em>tinggal.</em></h1><p>Tempat sederhana untuk menyimpan pemikiran,<br class="desktop-break" /> berbagi pengalaman, dan menemukan perspektif baru.</p><div class="hero-line"><span>Ditulis dengan rasa ingin tahu</span><span aria-hidden="true">↓</span></div></section><section class="articles"><div class="section-heading"><h2>Catatan terbaru</h2><span>{results.length} artikel</span></div>{results.length ? <div class="article-grid">{results.map((post, index) => <a class="article-card" href={`/posts/${post.slug}`} key={post.id}><span class="article-number">{String(index + 1).padStart(2, '0')}</span><time datetime={post.created_at}>{date.format(new Date(post.created_at))}</time><h3>{post.title}</h3><p>{post.content}{post.content.length >= 220 ? '…' : ''}</p><span class="read-link">Baca cerita <span aria-hidden="true">↗</span></span></a>)}</div> : <div class="empty-public"><span aria-hidden="true">✳</span><h3>Semua cerita berawal dari satu kata.</h3><p>Belum ada artikel yang diterbitkan. Mulai cerita pertama dari ruang admin.</p><a class="button" href="/admin">Tulis artikel pertama <span aria-hidden="true">↗</span></a></div>}</section></main></PublicLayout>)

}
