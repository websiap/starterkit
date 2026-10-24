import type { Post, PostInput } from './contract'

export type PublishedPostSummary = Pick<Post, 'id' | 'title' | 'slug' | 'content' | 'created_at'>
export type SavePostResult = { post: Post } | { error: 'not_found' | 'slug_conflict' | 'category_missing' }

export async function listPosts(db: D1Database): Promise<Post[]> {
  const { results } = await db.prepare('SELECT * FROM posts ORDER BY updated_at DESC, id DESC').all<Post>()
  return results
}

export async function listPublishedPosts(db: D1Database): Promise<PublishedPostSummary[]> {
  const { results } = await db.prepare("SELECT id, title, slug, substr(content, 1, 220) AS content, created_at FROM posts WHERE status = 'published' ORDER BY created_at DESC, id DESC").all<PublishedPostSummary>()
  return results
}

export async function findPublishedPost(db: D1Database, slug: string): Promise<Post | null> {
  return db.prepare("SELECT * FROM posts WHERE slug = ? AND status = 'published'").bind(slug).first<Post>()
}

export async function savePost(db: D1Database, input: PostInput, id?: number): Promise<SavePostResult> {
  if (input.category_id !== null && !await db.prepare('SELECT id FROM categories WHERE id = ?').bind(input.category_id).first()) {
    return { error: 'category_missing' }
  }
  try {
    const query = id !== undefined
      ? db.prepare("UPDATE posts SET title = ?, slug = ?, content = ?, status = ?, category_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? RETURNING *").bind(input.title, input.slug, input.content, input.status, input.category_id, id)
      : db.prepare('INSERT INTO posts (title, slug, content, status, category_id) VALUES (?, ?, ?, ?, ?) RETURNING *').bind(input.title, input.slug, input.content, input.status, input.category_id)
    const post = await query.first<Post>()
    return post ? { post } : { error: 'not_found' }
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed: posts.slug')) {
      return { error: 'slug_conflict' }
    }
    if (error instanceof Error && error.message.includes('FOREIGN KEY constraint failed')) {
      return { error: 'category_missing' }
    }
    throw error
  }
}

export async function deletePost(db: D1Database, id: number): Promise<boolean> {
  const deleted = await db.prepare('DELETE FROM posts WHERE id = ? RETURNING id').bind(id).first()
  return deleted !== null
}
