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

export type PostInput = Pick<Post, 'title' | 'slug' | 'content' | 'status' | 'category_id'>

export type Category = { id: number; name: string; slug: string; post_count: number }

export function parseCategory(value: unknown): Pick<Category, 'name' | 'slug'> | null {
  if (!value || typeof value !== 'object') return null
  const { name, slug } = value as Record<string, unknown>
  if (typeof name !== 'string' || typeof slug !== 'string') return null
  const category = { name: name.trim(), slug: slug.trim() }
  if (!category.name || category.name.length > 80 || category.slug.length > 160 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(category.slug)) return null
  return category
}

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
