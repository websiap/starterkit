export type Post = {
  id: number
  title: string
  slug: string
  content: string
  status: 'draft' | 'published'
  category_id: number | null
  created_at: string
  updated_at: string
}

/** What the list shows; the (large) content is fetched with the single post. */
export type PostSummary = Omit<Post, 'content'>
export type PostStats = { total: number; published: number; draft: number }

export type PostInput = Pick<Post, 'title' | 'slug' | 'content' | 'status' | 'category_id'>

export function parsePost(value: unknown): PostInput | null {
  if (!value || typeof value !== 'object') return null
  const { title, slug, content, status, category_id = null } = value as Record<string, unknown>
  if (typeof title !== 'string' || typeof slug !== 'string' || typeof content !== 'string') return null
  if (category_id !== null && (typeof category_id !== 'number' || !Number.isSafeInteger(category_id) || category_id <= 0)) return null
  const post = { title: title.trim(), slug: slug.trim(), content: content.trim(), status, category_id }
  if (!post.title || post.title.length > 200 || !post.content || post.content.length > 100000 ||
      post.slug.length > 160 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.slug) ||
      (status !== 'draft' && status !== 'published')) return null
  return { ...post, status }
}
