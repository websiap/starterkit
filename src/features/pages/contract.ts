export type Page = {
  id: number
  title: string
  slug: string
  content: string
  status: 'draft' | 'published'
  parent_id: number | null
  created_at: string
  updated_at: string
  path: string
  effective_published: boolean
}

export type PageInput = Pick<Page, 'title' | 'slug' | 'content' | 'status' | 'parent_id'>

export type PublishedPage = Page & { ancestors: Pick<Page, 'title' | 'path'>[] }

export function parsePage(value: unknown): PageInput | null {
  if (!value || typeof value !== 'object') return null
  const { title, slug, content, status, parent_id = null } = value as Record<string, unknown>
  if (typeof title !== 'string' || typeof slug !== 'string' || typeof content !== 'string') return null
  if (parent_id !== null && (typeof parent_id !== 'number' || !Number.isSafeInteger(parent_id) || parent_id <= 0)) return null
  const page = { title: title.trim(), slug: slug.trim(), content: content.trim(), status, parent_id }
  if (!page.title || page.title.length > 200 || !page.content || page.content.length > 100000 ||
      page.slug.length > 160 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(page.slug) ||
      (status !== 'draft' && status !== 'published')) return null
  return { ...page, status }
}
