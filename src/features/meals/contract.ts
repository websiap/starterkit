// Input shapes and validation for the meal features. Safe on client and server: no SQL, no Hono.
// Every `parse*` returns null for invalid input; the route turns that into a 400.

import { MEALS, type Ingredient, type Meal } from '@/features/meals/types'

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const isSupportedUpload = (contentType: string) => contentType.startsWith('image/') || contentType.startsWith('text/')

export interface RecipeInput {
  title: string
  description?: string
  servings?: number | null
  prepMinutes?: number | null
  cookMinutes?: number | null
  ingredients?: Ingredient[]
  steps?: string[]
  tags?: string[]
  source?: string
  notes?: string
}

export interface MealPlanInput {
  date: string
  meal: Meal
  recipeId?: string | null
  title?: string
  servings?: number | null
  notes?: string
}

export interface GroceryItemInput {
  name: string
  quantity?: number | null
  unit?: string
  category?: string
  recipeId?: string | null
}

export interface GroceryItemPatch {
  name?: string
  quantity?: number | null
  unit?: string
  category?: string
  checked?: boolean
}

export interface PantryInput {
  name: string
  quantity?: number | null
  unit?: string
  category?: string
  expiresOn?: string | null
  notes?: string
}

type Rule = (value: unknown) => boolean
const nullable = (rule: Rule): Rule => (v) => v === null || rule(v)
const str = (max: number, min = 0): Rule => (v) => typeof v === 'string' && v.length >= min && v.length <= max
const num: Rule = (v) => typeof v === 'number' && Number.isFinite(v)
const int: Rule = (v) => Number.isInteger(v)
const bool: Rule = (v) => typeof v === 'boolean'
const id: Rule = str(64, 1)
const arrayOf = (rule: Rule, max: number): Rule => (v) => Array.isArray(v) && v.length <= max && v.every(rule)
const date: Rule = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
const meal: Rule = (v) => (MEALS as readonly unknown[]).includes(v)

const object = (rules: Record<string, Rule>, required: string[] = []): Rule => (v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  if (required.some((key) => (v as Record<string, unknown>)[key] === undefined)) return false
  return Object.entries(rules).every(([key, rule]) => (v as Record<string, unknown>)[key] === undefined || rule((v as Record<string, unknown>)[key]))
}

/** Keeps only the keys named in `rules`, or returns null when a present key is invalid or a required key is missing. */
function pick<T>(body: unknown, rules: Record<string, Rule>, required: string[] = []): T | null {
  if (!object(rules, required)(body)) return null
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(rules)) if ((body as Record<string, unknown>)[key] !== undefined) out[key] = (body as Record<string, unknown>)[key]
  return out as T
}

const ingredient = object({ name: str(200, 1), quantity: nullable(num), unit: str(40), note: str(200) }, ['name', 'quantity', 'unit', 'note'])

const recipeRules: Record<string, Rule> = {
  title: str(200, 1), description: str(2000), servings: nullable(int), prepMinutes: nullable(int), cookMinutes: nullable(int),
  ingredients: arrayOf(ingredient, 200), steps: arrayOf(str(2000), 200), tags: arrayOf(str(40), 30), source: str(500), notes: str(5000),
}
export const parseRecipe = (body: unknown) => pick<RecipeInput>(body, recipeRules, ['title'])
export const parseRecipePatch = (body: unknown) => pick<Partial<RecipeInput>>(body, recipeRules)

const mealRules: Record<string, Rule> = { date, meal, recipeId: nullable(id), title: str(200, 1), servings: nullable(int), notes: str(2000) }
export const parseMealEntry = (body: unknown) => pick<MealPlanInput>(body, mealRules, ['date', 'meal'])
export const parseMealEntryPatch = (body: unknown) => pick<Partial<MealPlanInput>>(body, mealRules)

export const parseName = (body: unknown) => pick<{ name: string }>(body, { name: str(200, 1) }, ['name'])

const groceryRules: Record<string, Rule> = { name: str(200, 1), quantity: nullable(num), unit: str(40), category: str(80), recipeId: nullable(id) }
export const parseGroceryItems = (body: unknown) => {
  const items = (body as { items?: unknown } | null)?.items
  if (!Array.isArray(items) || items.length === 0 || items.length > 200) return null
  const parsed = items.map((item) => pick<GroceryItemInput>(item, groceryRules, ['name']))
  return parsed.every((item) => item !== null) ? parsed : null
}
export const parseGroceryItemPatch = (body: unknown) => pick<GroceryItemPatch>(body, { name: str(200, 1), quantity: nullable(num), unit: str(40), category: str(80), checked: bool })
export const parseRecipeToList = (body: unknown) => pick<{ recipeId: string; servings?: number | null }>(body, { recipeId: id, servings: nullable(int) }, ['recipeId'])

const pantryRules: Record<string, Rule> = { name: str(200, 1), quantity: nullable(num), unit: str(40), category: str(80), expiresOn: nullable(date), notes: str(500) }
export const parsePantryItem = (body: unknown) => pick<PantryInput>(body, pantryRules, ['name'])
export const parsePantryPatch = (body: unknown) => pick<Partial<PantryInput>>(body, pantryRules)

export const parseFileLink = (body: unknown) => pick<{ recipeId: string | null }>(body, { recipeId: nullable(id) }, ['recipeId'])
