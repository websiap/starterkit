import type { Category } from './contract'

export async function listCategories(db: D1Database): Promise<Category[]> {
  const { results } = await db.prepare('SELECT categories.*, count(posts.id) AS post_count FROM categories LEFT JOIN posts ON posts.category_id = categories.id GROUP BY categories.id ORDER BY categories.name, categories.id').all<Category>()
  return results
}

export async function saveCategory(db: D1Database, category: Pick<Category, 'name' | 'slug'>, id?: number): Promise<{ category: Category } | { error: 'not_found' | 'conflict' }> {
  try {
    const query = id !== undefined
      ? db.prepare('UPDATE categories SET name = ?, slug = ? WHERE id = ? RETURNING *').bind(category.name, category.slug, id)
      : db.prepare('INSERT INTO categories (name, slug) VALUES (?, ?) RETURNING *').bind(category.name, category.slug)
    const saved = await query.first<Omit<Category, 'post_count'>>()
    if (!saved) return { error: 'not_found' }
    const count = await db.prepare('SELECT count(*) AS post_count FROM posts WHERE category_id = ?').bind(saved.id).first<{ post_count: number }>()
    return { category: { ...saved, post_count: count!.post_count } }
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed: categories\.(name|slug)/.test(error.message)) {
      return { error: 'conflict' }
    }
    throw error
  }
}

export async function deleteCategory(db: D1Database, id: number): Promise<boolean> {
  const deleted = await db.prepare('DELETE FROM categories WHERE id = ? RETURNING id').bind(id).first()
  return deleted !== null
}
