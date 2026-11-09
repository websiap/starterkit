import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as auth from '@/features/auth/server'
import * as meals from '@/features/meals/server'
import type { GroceryItemInput, GroceryItemPatch, MealPlanInput, PantryInput, RecipeInput } from '@/features/meals/contract'
import * as settings from '@/features/settings/server'
import * as ai from '@/features/ai/server'

/**
 * Owns the app's SQLite database. Each feature operation is one typed RPC method that delegates to
 * `features/<name>/server.ts`. Keep logic out of this class.
 */
export class MealHelperDb extends DurableObject<Cloudflare.Env> {
  protected sql: SqlStorage

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    applyMigrations(ctx.storage)
  }

  authStatus(token: string | null) { return auth.authStatus(this.ctx.storage, token) }
  register(username: unknown, password: unknown, clientKey: unknown) { return auth.register(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey) }
  login(username: unknown, password: unknown, clientKey: unknown) { return auth.login(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey) }
  logout(token: string | null) { return auth.logout(this.ctx.storage, token) }
  changePassword(token: string | null, currentPassword: unknown, newPassword: unknown) { return auth.changePassword(this.ctx.storage, this.env.AUTH_PEPPER, token, currentPassword, newPassword) }
  listUsers(token: string | null, search: string) { return auth.listUsers(this.ctx.storage, token, search) }
  userStats(token: string | null) { return auth.userStats(this.ctx.storage, token) }
  createUser(token: string | null, input: unknown) { return auth.createUser(this.ctx.storage, this.env.AUTH_PEPPER, token, input) }
  updateUser(token: string | null, id: unknown, input: unknown) { return auth.updateUser(this.ctx.storage, this.env.AUTH_PEPPER, token, id, input) }
  deleteUser(token: string | null, id: unknown) { return auth.deleteUser(this.ctx.storage, token, id) }
  recoverAdmin(username: unknown, password: unknown) { return auth.recoverAdmin(this.ctx.storage, this.env.AUTH_PEPPER, username, password) }

  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes) }
  publicSettings() { return settings.publicSettings(this.sql) }
  /** The AI connection settings, with the API key decrypted. Called by the Chat object only; no route returns it. */
  aiConfig() { return ai.aiConfig(this.ctx.storage, this.env) }

  // Meals. Every method takes the signed-in user's id; the feature code scopes each query to it.
  listRecipes(userId: number, query?: string) { return meals.listRecipes(this.ctx.storage, userId, query) }
  getRecipe(userId: number, id: string) { return meals.getRecipe(this.ctx.storage, userId, id) }
  getRecipeLinks(userId: number, id: string) { return meals.getRecipeLinks(this.ctx.storage, userId, id) }
  createRecipe(userId: number, input: RecipeInput) { return meals.createRecipe(this.ctx.storage, userId, input) }
  updateRecipe(userId: number, id: string, patch: Partial<RecipeInput>) { return meals.updateRecipe(this.ctx.storage, userId, id, patch) }
  deleteRecipe(userId: number, id: string) { return meals.deleteRecipe(this.ctx.storage, userId, id) }

  listMealPlan(userId: number, from: string, to: string) { return meals.listMealPlan(this.ctx.storage, userId, from, to) }
  createMealPlanEntries(userId: number, entries: MealPlanInput[]) { return meals.createMealPlanEntries(this.ctx.storage, userId, entries) }
  updateMealPlanEntry(userId: number, id: string, patch: Partial<MealPlanInput>) { return meals.updateMealPlanEntry(this.ctx.storage, userId, id, patch) }
  deleteMealPlanEntries(userId: number, ids: string[]) { return meals.deleteMealPlanEntries(this.ctx.storage, userId, ids) }

  listGroceryLists(userId: number) { return meals.listGroceryLists(this.ctx.storage, userId) }
  getGroceryList(userId: number, id: string) { return meals.getGroceryList(this.ctx.storage, userId, id) }
  createGroceryList(userId: number, name: string) { return meals.createGroceryList(this.ctx.storage, userId, name) }
  renameGroceryList(userId: number, id: string, name: string) { return meals.renameGroceryList(this.ctx.storage, userId, id, name) }
  deleteGroceryList(userId: number, id: string) { return meals.deleteGroceryList(this.ctx.storage, userId, id) }
  addGroceryItems(userId: number, listId: string, items: GroceryItemInput[]) { return meals.addGroceryItems(this.ctx.storage, userId, listId, items) }
  addRecipeToGroceryList(userId: number, listId: string, recipeId: string, servings?: number | null) { return meals.addRecipeToGroceryList(this.ctx.storage, userId, listId, recipeId, servings) }
  updateGroceryItem(userId: number, id: string, patch: GroceryItemPatch) { return meals.updateGroceryItem(this.ctx.storage, userId, id, patch) }
  deleteGroceryItems(userId: number, ids: string[]) { return meals.deleteGroceryItems(this.ctx.storage, userId, ids) }

  listPantry(userId: number) { return meals.listPantry(this.ctx.storage, userId) }
  upsertPantryItems(userId: number, items: PantryInput[]) { return meals.upsertPantryItems(this.ctx.storage, userId, items) }
  updatePantryItem(userId: number, id: string, patch: Partial<PantryInput>) { return meals.updatePantryItem(this.ctx.storage, userId, id, patch) }
  deletePantryItems(userId: number, ids: string[]) { return meals.deletePantryItems(this.ctx.storage, userId, ids) }

  fileKeysOf(userId: number) { return meals.fileKeysOf(this.ctx.storage, userId) }
  listFiles(userId: number) { return meals.listFiles(this.ctx.storage, userId) }
  getFile(userId: number, id: string) { return meals.getFile(this.ctx.storage, userId, id) }
  createFile(userId: number, file: Parameters<typeof meals.createFile>[2]) { return meals.createFile(this.ctx.storage, userId, file) }
  linkFile(userId: number, id: string, recipeId: string | null) { return meals.linkFile(this.ctx.storage, userId, id, recipeId) }
  deleteFileRow(userId: number, id: string) { return meals.deleteFileRow(this.ctx.storage, userId, id) }
}

/**
 * The only place that chooses a MealHelperDb object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
