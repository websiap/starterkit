import type { Post } from '@/features/cms/posts/contract'
import { PublicLayout } from '@/public/layout'

const date = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })

export function PostDetail({ post }: { post: Post }) {
  return <PublicLayout><main class="post-page"><a class="back-link" href="/">← Semua catatan</a><p class="eyebrow">CATATAN & CERITA</p><h1>{post.title}</h1><time datetime={post.created_at}>{date.format(new Date(post.created_at))}</time><div class="post-content">{post.content}</div></main></PublicLayout>
}
