import type { Category } from './contract'

export function listCategories(sql: SqlStorage): Category[] {
  return sql.exec<Category>('SELECT categories.*, count(posts.id) AS post_count FROM categories LEFT JOIN posts ON posts.category_id = categories.id GROUP BY categories.id ORDER BY categories.name, categories.id').toArray()
}

export function saveCategory(sql: SqlStorage, category: Pick<Category, 'name' | 'slug'>, id?: number): { category: Category } | { error: 'not_found' | 'conflict' } {
  try {
    const query = id !== undefined
      ? sql.exec<Omit<Category, 'post_count'>>('UPDATE categories SET name = ?, slug = ? WHERE id = ? RETURNING *', category.name, category.slug, id)
      : sql.exec<Omit<Category, 'post_count'>>('INSERT INTO categories (name, slug) VALUES (?, ?) RETURNING *', category.name, category.slug)
    const saved = query.toArray()[0]
    if (!saved) return { error: 'not_found' }
    const count = sql.exec<{ post_count: number }>('SELECT count(*) AS post_count FROM posts WHERE category_id = ?', saved.id).one()
    return { category: { ...saved, post_count: count.post_count } }
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed: categories\.(name|slug)/.test(error.message)) return { error: 'conflict' }
    throw error
  }
}

export function deleteCategory(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM categories WHERE id = ? RETURNING id', id).toArray().length !== 0
}
