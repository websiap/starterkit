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

