import type { Post, PostInput } from './contract'

export type PublishedPostSummary = Pick<Post, 'id' | 'title' | 'slug' | 'content' | 'created_at'>
export type SavePostResult = { post: Post } | { error: 'not_found' | 'slug_conflict' | 'category_missing' }

export function listPosts(sql: SqlStorage): Post[] {
  return sql.exec<Post>('SELECT * FROM posts ORDER BY updated_at DESC, id DESC').toArray()
}

export function listPublishedPosts(sql: SqlStorage): PublishedPostSummary[] {
  return sql.exec<PublishedPostSummary>("SELECT id, title, slug, substr(content, 1, 220) AS content, created_at FROM posts WHERE status = 'published' ORDER BY created_at DESC, id DESC").toArray()
}

export function findPublishedPost(sql: SqlStorage, slug: string): Post | null {
  return sql.exec<Post>("SELECT * FROM posts WHERE slug = ? AND status = 'published'", slug).toArray()[0] ?? null
}

export function savePost(sql: SqlStorage, input: PostInput, id?: number): SavePostResult {
  if (input.category_id !== null && !sql.exec('SELECT id FROM categories WHERE id = ?', input.category_id).toArray()[0]) {
    return { error: 'category_missing' }
  }
  try {
    const query = id !== undefined
      ? sql.exec<Post>("UPDATE posts SET title = ?, slug = ?, content = ?, status = ?, category_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? RETURNING *", input.title, input.slug, input.content, input.status, input.category_id, id)
      : sql.exec<Post>('INSERT INTO posts (title, slug, content, status, category_id) VALUES (?, ?, ?, ?, ?) RETURNING *', input.title, input.slug, input.content, input.status, input.category_id)
    const post = query.toArray()[0]
    return post ? { post } : { error: 'not_found' }
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed: posts.slug')) return { error: 'slug_conflict' }
    if (error instanceof Error && error.message.includes('FOREIGN KEY constraint failed')) return { error: 'category_missing' }
    throw error
  }
}

export function deletePost(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM posts WHERE id = ? RETURNING id', id).toArray().length !== 0
}
