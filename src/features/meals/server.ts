// Meal data: recipes, meal plan, groceries, pantry, and file records. Runs inside the MealHelperDb Durable Object.
// Every function is scoped to one user. Rows owned by someone else behave like missing rows: they throw
// NotFoundError, so their existence does not leak. SQL here is synchronous, so a check followed by a write
// cannot be interleaved with another request.

import type {
  FileRecord, GroceryItem, GroceryList, GroceryListSummary, Ingredient, MealPlanEntry, PantryItem, Recipe, RecipeLinks, RecipeSummary,
} from '@/shared/types'
import type { GroceryItemInput, GroceryItemPatch, MealPlanInput, PantryInput, RecipeInput } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = Record<string, any>

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"

/** Messages end in "not found". Over Durable Object RPC only the message survives, so routes use `isNotFound`. */
export class NotFoundError extends Error {
  constructor(kind: string, id: string) { super(`${kind} ${id} not found`) }
}
export const isNotFound = (error: unknown) => error instanceof Error && / not found$/.test(error.message)

/** Builds `column = ?` assignments for the keys present in `patch`. JSON columns are stringified, booleans become 0/1. */
function assignments(columns: Record<string, string>, patch: Record<string, unknown>) {
  const sets: string[] = []
  const values: unknown[] = []
  for (const [key, column] of Object.entries(columns)) {
    const value = patch[key]
    if (value === undefined) continue
    values.push(typeof value === 'boolean' ? Number(value) : Array.isArray(value) ? JSON.stringify(value) : value)
    sets.push(`${column} = ?`)
  }
  return { sets, values }
}

const like = (query: string) => `%${query.replace(/[\\%_]/g, '\\$&')}%`

// ---------------------------------------------------------------- recipes

const recipeColumns = {
  title: 'title', description: 'description', servings: 'servings', prepMinutes: 'prep_minutes', cookMinutes: 'cook_minutes',
  ingredients: 'ingredients', steps: 'steps', tags: 'tags', source: 'source', notes: 'notes',
}

const toRecipeSummary = (r: Row): RecipeSummary => ({
  id: r.id, title: r.title, description: r.description, servings: r.servings, tags: JSON.parse(r.tags), updatedAt: r.updated_at,
})
const toRecipe = (r: Row): Recipe => ({
  ...toRecipeSummary(r), prepMinutes: r.prep_minutes, cookMinutes: r.cook_minutes, ingredients: JSON.parse(r.ingredients) as Ingredient[],
  steps: JSON.parse(r.steps), source: r.source, notes: r.notes, createdAt: r.created_at,
})

export function listRecipes(storage: Storage, userId: number, query?: string): RecipeSummary[] {
  const q = query?.trim()
  const rows = q
    ? storage.sql.exec<Row>(
      `SELECT * FROM recipes WHERE user_id = ? AND (title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\' OR ingredients LIKE ? ESCAPE '\\') ORDER BY updated_at DESC`,
      userId, like(q), like(q), like(q), like(q)).toArray()
    : storage.sql.exec<Row>('SELECT * FROM recipes WHERE user_id = ? ORDER BY updated_at DESC', userId).toArray()
  return rows.map(toRecipeSummary)
}

export function getRecipe(storage: Storage, userId: number, id: string): Recipe {
  const row = storage.sql.exec<Row>('SELECT * FROM recipes WHERE user_id = ? AND id = ?', userId, id).toArray()[0]
  if (!row) throw new NotFoundError('Recipe', id)
  return toRecipe(row)
}

export function getRecipeLinks(storage: Storage, userId: number, id: string): RecipeLinks {
  getRecipe(storage, userId, id)
  const sql = storage.sql
  return {
    mealPlanEntries: sql.exec<Row>('SELECT * FROM meal_plan_entries WHERE user_id = ? AND recipe_id = ? ORDER BY date, ' + MEAL_ORDER, userId, id).toArray().map(toMealPlanEntry),
    groceryLists: sql.exec<Row>(
      `SELECT l.id, l.name, COUNT(*) AS item_count FROM grocery_lists l JOIN grocery_items i ON i.list_id = l.id
       WHERE l.user_id = ? AND i.recipe_id = ? GROUP BY l.id ORDER BY l.updated_at DESC`, userId, id,
    ).toArray().map((r) => ({ id: r.id, name: r.name, itemCount: r.item_count })),
    files: sql.exec<Row>('SELECT * FROM files WHERE user_id = ? AND recipe_id = ? ORDER BY created_at DESC', userId, id).toArray().map(toFile),
  }
}

export function createRecipe(storage: Storage, userId: number, input: RecipeInput): Recipe {
  const row = storage.sql.exec<Row>(
    `INSERT INTO recipes (user_id, title, description, servings, prep_minutes, cook_minutes, ingredients, steps, tags, source, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    userId, input.title, input.description ?? '', input.servings ?? null, input.prepMinutes ?? null, input.cookMinutes ?? null,
    JSON.stringify(input.ingredients ?? []), JSON.stringify(input.steps ?? []), JSON.stringify(input.tags ?? []), input.source ?? '', input.notes ?? '',
  ).one()
  return toRecipe(row)
}

export function updateRecipe(storage: Storage, userId: number, id: string, patch: Partial<RecipeInput>): Recipe {
  const { sets, values } = assignments(recipeColumns, patch)
  const row = storage.sql.exec<Row>(
    `UPDATE recipes SET ${[...sets, `updated_at = ${NOW}`].join(', ')} WHERE user_id = ? AND id = ? RETURNING *`, ...values, userId, id,
  ).toArray()[0]
  if (!row) throw new NotFoundError('Recipe', id)
  return toRecipe(row)
}

export function deleteRecipe(storage: Storage, userId: number, id: string): void {
  if (!storage.sql.exec('DELETE FROM recipes WHERE user_id = ? AND id = ? RETURNING id', userId, id).toArray().length) throw new NotFoundError('Recipe', id)
}

// -------------------------------------------------------------- meal plan

const MEAL_ORDER = "CASE meal WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1 WHEN 'dinner' THEN 2 ELSE 3 END, created_at"

const toMealPlanEntry = (r: Row): MealPlanEntry => ({
  id: r.id, date: r.date, meal: r.meal, recipeId: r.recipe_id, title: r.title, servings: r.servings, notes: r.notes,
})

export function listMealPlan(storage: Storage, userId: number, from: string, to: string): MealPlanEntry[] {
  return storage.sql.exec<Row>(
    `SELECT * FROM meal_plan_entries WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date, ${MEAL_ORDER}`, userId, from, to,
  ).toArray().map(toMealPlanEntry)
}

export function createMealPlanEntries(storage: Storage, userId: number, entries: MealPlanInput[]): MealPlanEntry[] {
  return storage.transactionSync(() => entries.map((entry) => {
    const recipe = entry.recipeId ? getRecipe(storage, userId, entry.recipeId) : null
    const title = entry.title ?? recipe?.title
    if (!title) throw new Error('A planned meal needs a recipeId or a title')
    return toMealPlanEntry(storage.sql.exec<Row>(
      `INSERT INTO meal_plan_entries (user_id, date, meal, recipe_id, title, servings, notes) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      userId, entry.date, entry.meal, recipe?.id ?? null, title, entry.servings ?? null, entry.notes ?? '',
    ).one())
  }))
}

export function updateMealPlanEntry(storage: Storage, userId: number, id: string, patch: Partial<MealPlanInput>): MealPlanEntry {
  if (patch.recipeId) getRecipe(storage, userId, patch.recipeId)
  const { sets, values } = assignments({ date: 'date', meal: 'meal', recipeId: 'recipe_id', title: 'title', servings: 'servings', notes: 'notes' }, patch)
  if (sets.length === 0) throw new Error('Nothing to update')
  const row = storage.sql.exec<Row>(`UPDATE meal_plan_entries SET ${sets.join(', ')} WHERE user_id = ? AND id = ? RETURNING *`, ...values, userId, id).toArray()[0]
  if (!row) throw new NotFoundError('Meal plan entry', id)
  return toMealPlanEntry(row)
}

export function deleteMealPlanEntries(storage: Storage, userId: number, ids: string[]): number {
  return deleteMany(storage, 'DELETE FROM meal_plan_entries WHERE user_id = ? AND id = ? RETURNING id', userId, ids)
}

/** Runs a one-row delete per id inside one transaction and counts the rows removed. */
function deleteMany(storage: Storage, statement: string, userId: number, ids: string[]): number {
  return storage.transactionSync(() => ids.reduce((count, id) => count + storage.sql.exec(statement, userId, id).toArray().length, 0))
}

// -------------------------------------------------------------- groceries

const toGroceryListSummary = (r: Row): GroceryListSummary => ({
  id: r.id, name: r.name, itemCount: r.item_count, checkedCount: r.checked_count, updatedAt: r.updated_at,
})
const toGroceryItem = (r: Row): GroceryItem => ({
  id: r.id, listId: r.list_id, name: r.name, quantity: r.quantity, unit: r.unit, category: r.category,
  checked: r.checked === 1, recipeId: r.recipe_id, recipeTitle: r.recipe_title ?? null,
})

const LIST_SUMMARY = `SELECT l.id, l.name, l.updated_at, COUNT(i.id) AS item_count, COALESCE(SUM(i.checked), 0) AS checked_count
  FROM grocery_lists l LEFT JOIN grocery_items i ON i.list_id = l.id WHERE l.user_id = ?`

export function listGroceryLists(storage: Storage, userId: number): GroceryListSummary[] {
  return storage.sql.exec<Row>(`${LIST_SUMMARY} GROUP BY l.id ORDER BY l.updated_at DESC`, userId).toArray().map(toGroceryListSummary)
}

export function getGroceryList(storage: Storage, userId: number, id: string): GroceryList {
  const row = storage.sql.exec<Row>(`${LIST_SUMMARY} AND l.id = ? GROUP BY l.id`, userId, id).toArray()[0]
  if (!row) throw new NotFoundError('Grocery list', id)
  const items = storage.sql.exec<Row>(
    `SELECT i.*, r.title AS recipe_title FROM grocery_items i LEFT JOIN recipes r ON r.id = i.recipe_id
     WHERE i.list_id = ? ORDER BY i.checked, i.category, i.created_at, i.rowid`, id,
  ).toArray()
  return { ...toGroceryListSummary(row), items: items.map(toGroceryItem) }
}

export function createGroceryList(storage: Storage, userId: number, name: string): GroceryList {
  const { id } = storage.sql.exec<{ id: string }>('INSERT INTO grocery_lists (user_id, name) VALUES (?, ?) RETURNING id', userId, name).one()
  return getGroceryList(storage, userId, id)
}

export function renameGroceryList(storage: Storage, userId: number, id: string, name: string): GroceryList {
  touchGroceryList(storage, userId, id, name)
  return getGroceryList(storage, userId, id)
}

export function deleteGroceryList(storage: Storage, userId: number, id: string): void {
  if (!storage.sql.exec('DELETE FROM grocery_lists WHERE user_id = ? AND id = ? RETURNING id', userId, id).toArray().length) throw new NotFoundError('Grocery list', id)
}

function touchGroceryList(storage: Storage, userId: number, id: string, name?: string) {
  const row = storage.sql.exec(
    `UPDATE grocery_lists SET ${name === undefined ? '' : 'name = ?, '}updated_at = ${NOW} WHERE user_id = ? AND id = ? RETURNING id`,
    ...(name === undefined ? [] : [name]), userId, id,
  ).toArray()[0]
  if (!row) throw new NotFoundError('Grocery list', id)
}

export function addGroceryItems(storage: Storage, userId: number, listId: string, items: GroceryItemInput[]): GroceryItem[] {
  return storage.transactionSync(() => {
    touchGroceryList(storage, userId, listId)
    for (const recipeId of new Set(items.map((i) => i.recipeId).filter((v): v is string => v != null))) getRecipe(storage, userId, recipeId)
    return items.map((item) => {
      const { id } = storage.sql.exec<{ id: string }>(
        'INSERT INTO grocery_items (list_id, name, quantity, unit, category, recipe_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
        listId, item.name, item.quantity ?? null, item.unit ?? '', item.category ?? '', item.recipeId ?? null,
      ).one()
      return groceryItemById(storage, id)!
    })
  })
}

const groceryItemById = (storage: Storage, id: string) => {
  const row = storage.sql.exec<Row>('SELECT i.*, r.title AS recipe_title FROM grocery_items i LEFT JOIN recipes r ON r.id = i.recipe_id WHERE i.id = ?', id).toArray()[0]
  return row ? toGroceryItem(row) : null
}

/** Adds a recipe's ingredients to a list, scaled to `servings` when both counts are known. */
export function addRecipeToGroceryList(storage: Storage, userId: number, listId: string, recipeId: string, servings?: number | null): GroceryItem[] {
  const recipe = getRecipe(storage, userId, recipeId)
  const factor = servings && recipe.servings ? servings / recipe.servings : 1
  return addGroceryItems(storage, userId, listId, recipe.ingredients.map((ingredient) => ({
    name: ingredient.name,
    quantity: ingredient.quantity == null ? null : Math.round(ingredient.quantity * factor * 100) / 100,
    unit: ingredient.unit,
    recipeId,
  })))
}

export function updateGroceryItem(storage: Storage, userId: number, id: string, patch: GroceryItemPatch): GroceryItem {
  const { sets, values } = assignments({ name: 'name', quantity: 'quantity', unit: 'unit', category: 'category', checked: 'checked' }, patch as Record<string, unknown>)
  if (sets.length === 0) throw new Error('Nothing to update')
  return storage.transactionSync(() => {
    const row = storage.sql.exec<{ list_id: string }>(
      `UPDATE grocery_items SET ${sets.join(', ')} WHERE id = ? AND list_id IN (SELECT id FROM grocery_lists WHERE user_id = ?) RETURNING list_id`,
      ...values, id, userId,
    ).toArray()[0]
    if (!row) throw new NotFoundError('Grocery item', id)
    touchGroceryList(storage, userId, row.list_id)
    return groceryItemById(storage, id)!
  })
}

export function deleteGroceryItems(storage: Storage, userId: number, ids: string[]): number {
  return storage.transactionSync(() => ids.reduce((count, id) => count + storage.sql.exec(
    'DELETE FROM grocery_items WHERE id = ? AND list_id IN (SELECT id FROM grocery_lists WHERE user_id = ?) RETURNING id', id, userId,
  ).toArray().length, 0))
}

// ----------------------------------------------------------------- pantry

const pantryColumns = { name: 'name', quantity: 'quantity', unit: 'unit', category: 'category', expiresOn: 'expires_on', notes: 'notes' }

const toPantryItem = (r: Row): PantryItem => ({
  id: r.id, name: r.name, quantity: r.quantity, unit: r.unit, category: r.category, expiresOn: r.expires_on, notes: r.notes, updatedAt: r.updated_at,
})

export function listPantry(storage: Storage, userId: number): PantryItem[] {
  return storage.sql.exec<Row>('SELECT * FROM pantry_items WHERE user_id = ? ORDER BY category, name', userId).toArray().map(toPantryItem)
}

/** Inserts items, or updates the existing item with the same name (case-insensitive). On update only the fields present change. */
export function upsertPantryItems(storage: Storage, userId: number, items: PantryInput[]): PantryItem[] {
  return storage.transactionSync(() => items.map((item) => {
    const updates = Object.entries(pantryColumns)
      .filter(([key]) => key !== 'name' && item[key as keyof PantryInput] !== undefined)
      .map(([, column]) => `${column} = excluded.${column}`)
    return toPantryItem(storage.sql.exec<Row>(
      `INSERT INTO pantry_items (user_id, name, quantity, unit, category, expires_on, notes) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, lower(name)) DO UPDATE SET ${[...updates, `updated_at = ${NOW}`].join(', ')} RETURNING *`,
      userId, item.name, item.quantity ?? null, item.unit ?? '', item.category ?? '', item.expiresOn ?? null, item.notes ?? '',
    ).one())
  }))
}

export function updatePantryItem(storage: Storage, userId: number, id: string, patch: Partial<PantryInput>): PantryItem {
  const { sets, values } = assignments(pantryColumns, patch)
  const row = storage.sql.exec<Row>(`UPDATE pantry_items SET ${[...sets, `updated_at = ${NOW}`].join(', ')} WHERE user_id = ? AND id = ? RETURNING *`, ...values, userId, id).toArray()[0]
  if (!row) throw new NotFoundError('Pantry item', id)
  return toPantryItem(row)
}

export function deletePantryItems(storage: Storage, userId: number, ids: string[]): number {
  return deleteMany(storage, 'DELETE FROM pantry_items WHERE user_id = ? AND id = ? RETURNING id', userId, ids)
}

// ------------------------------------------------------------------ files

const toFile = (r: Row): FileRecord => ({
  id: r.id, recipeId: r.recipe_id, name: r.name, contentType: r.content_type, sizeBytes: r.size_bytes, createdAt: r.created_at,
})

/** Storage keys of every file a user uploaded, read before the account is deleted so the objects can be removed too. */
export function fileKeysOf(storage: Storage, userId: number): string[] {
  return storage.sql.exec<{ storage_key: string }>('SELECT storage_key FROM files WHERE user_id = ?', userId).toArray().map((r) => r.storage_key)
}

export function listFiles(storage: Storage, userId: number): FileRecord[] {
  return storage.sql.exec<Row>('SELECT * FROM files WHERE user_id = ? ORDER BY created_at DESC', userId).toArray().map(toFile)
}

export function getFile(storage: Storage, userId: number, id: string): FileRecord & { storageKey: string } {
  const row = storage.sql.exec<Row>('SELECT * FROM files WHERE user_id = ? AND id = ?', userId, id).toArray()[0]
  if (!row) throw new NotFoundError('File', id)
  return { ...toFile(row), storageKey: row.storage_key }
}

export function createFile(storage: Storage, userId: number, file: { id: string; name: string; contentType: string; sizeBytes: number; storageKey: string }): FileRecord {
  return toFile(storage.sql.exec<Row>(
    'INSERT INTO files (id, user_id, name, content_type, size_bytes, storage_key) VALUES (?, ?, ?, ?, ?, ?) RETURNING *',
    file.id, userId, file.name, file.contentType, file.sizeBytes, file.storageKey,
  ).one())
}

export function linkFile(storage: Storage, userId: number, id: string, recipeId: string | null): FileRecord {
  if (recipeId) getRecipe(storage, userId, recipeId)
  const row = storage.sql.exec<Row>('UPDATE files SET recipe_id = ? WHERE user_id = ? AND id = ? RETURNING *', recipeId, userId, id).toArray()[0]
  if (!row) throw new NotFoundError('File', id)
  return toFile(row)
}

/** Removes the record and returns its storage key so the caller can delete the object. */
export function deleteFileRow(storage: Storage, userId: number, id: string): string {
  const row = storage.sql.exec<{ storage_key: string }>('DELETE FROM files WHERE user_id = ? AND id = ? RETURNING storage_key', userId, id).toArray()[0]
  if (!row) throw new NotFoundError('File', id)
  return row.storage_key
}
