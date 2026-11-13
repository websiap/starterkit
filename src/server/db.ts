import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import { WriteLock } from './lock'
import * as auth from '@/features/auth/server'
import * as meals from '@/features/meals/server'
import type { GroceryItemInput, GroceryItemPatch, MealPlanInput, PantryInput, RecipeInput } from '@/features/meals/contract'
import * as backup from '@/features/backup/server'
import { BackupTickets } from '@/features/backup/tickets'
import type { BackupMode } from '@/features/backup/contract'
import * as settings from '@/features/settings/server'
import * as ai from '@/features/ai/server'

/**
 * Owns the app's SQLite database. Each feature operation is one typed RPC method that delegates to
 * `features/<name>/server.ts`. Keep logic out of this class.
 *
 * Every method that writes (INSERT, UPDATE, DELETE, DDL; also only to short-lived tables) wraps its
 * body in `this.#lock.write(...)`, so a database backup sees a consistent snapshot. Methods that only
 * read must not. List every method in `METHOD_KINDS` below: tests/backup-lock.test.ts fails for a
 * method that is not listed, and checks that each `write` waits for a backup and each `read` does not
 * (docs/backup/SPEC.md, "Consistency").
 */
export class Db extends DurableObject<Cloudflare.Env> {
  protected sql: SqlStorage
  readonly #lock = new WriteLock()
  readonly #tickets = new BackupTickets()

  /** The instance's write lock, for the backup and for tests. Static, so it is not an RPC method. */
  static lockOf(db: Db) { return db.#lock }

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    applyMigrations(ctx.storage)
  }

  authStatus(token: string | null) { return auth.authStatus(this.ctx.storage, token) }
  register(username: unknown, password: unknown, clientKey: unknown) { return this.#lock.write(() => auth.register(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey)) }
  login(username: unknown, password: unknown, clientKey: unknown) { return this.#lock.write(() => auth.login(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey)) }
  logout(token: string | null) { return this.#lock.write(() => auth.logout(this.ctx.storage, token)) }
  changePassword(token: string | null, currentPassword: unknown, newPassword: unknown) { return this.#lock.write(() => auth.changePassword(this.ctx.storage, this.env.AUTH_PEPPER, token, currentPassword, newPassword)) }
  listUsers(token: string | null, search: string) { return auth.listUsers(this.ctx.storage, token, search) }
  userStats(token: string | null) { return auth.userStats(this.ctx.storage, token) }
  createUser(token: string | null, input: unknown) { return this.#lock.write(() => auth.createUser(this.ctx.storage, this.env.AUTH_PEPPER, token, input)) }
  updateUser(token: string | null, id: unknown, input: unknown) { return this.#lock.write(() => auth.updateUser(this.ctx.storage, this.env.AUTH_PEPPER, token, id, input)) }
  deleteUser(token: string | null, id: unknown) { return this.#lock.write(() => auth.deleteUser(this.ctx.storage, token, id)) }
  recoverAdmin(username: unknown, password: unknown) { return this.#lock.write(() => auth.recoverAdmin(this.ctx.storage, this.env.AUTH_PEPPER, username, password)) }

  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return this.#lock.write(() => settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes)) }
  publicSettings() { return settings.publicSettings(this.sql) }
  /** The AI connection settings, with the API key decrypted. Called by the Chat object only; no route returns it. */
  aiConfig() { return ai.aiConfig(this.ctx.storage, this.env) }

  backupInfo(token: string | null) { return backup.backupInfo(this.ctx.storage, token) }
  createBackupTicket(token: string | null, password: unknown) { return this.#lock.write(() => backup.createBackupTicket(this.ctx.storage, this.env.AUTH_PEPPER, this.#tickets, token, password)) }
  /** Takes the write lock as the backup; not wrapped in `write`. */
  startBackup(token: string | null, ticket: unknown, mode?: BackupMode) { return backup.startBackup(this.ctx.storage, this.#lock, this.#tickets, token, ticket, mode) }

  // Meals. Every method takes the signed-in user's id; the feature code scopes each query to it.
  listRecipes(userId: number, query?: string) { return meals.listRecipes(this.ctx.storage, userId, query) }
  getRecipe(userId: number, id: string) { return meals.getRecipe(this.ctx.storage, userId, id) }
  getRecipeLinks(userId: number, id: string) { return meals.getRecipeLinks(this.ctx.storage, userId, id) }
  createRecipe(userId: number, input: RecipeInput) { return this.#lock.write(() => meals.createRecipe(this.ctx.storage, userId, input)) }
  updateRecipe(userId: number, id: string, patch: Partial<RecipeInput>) { return this.#lock.write(() => meals.updateRecipe(this.ctx.storage, userId, id, patch)) }
  deleteRecipe(userId: number, id: string) { return this.#lock.write(() => meals.deleteRecipe(this.ctx.storage, userId, id)) }

  listMealPlan(userId: number, from: string, to: string) { return meals.listMealPlan(this.ctx.storage, userId, from, to) }
  createMealPlanEntries(userId: number, entries: MealPlanInput[]) { return this.#lock.write(() => meals.createMealPlanEntries(this.ctx.storage, userId, entries)) }
  updateMealPlanEntry(userId: number, id: string, patch: Partial<MealPlanInput>) { return this.#lock.write(() => meals.updateMealPlanEntry(this.ctx.storage, userId, id, patch)) }
  deleteMealPlanEntries(userId: number, ids: string[]) { return this.#lock.write(() => meals.deleteMealPlanEntries(this.ctx.storage, userId, ids)) }

  listGroceryLists(userId: number) { return meals.listGroceryLists(this.ctx.storage, userId) }
  getGroceryList(userId: number, id: string) { return meals.getGroceryList(this.ctx.storage, userId, id) }
  createGroceryList(userId: number, name: string) { return this.#lock.write(() => meals.createGroceryList(this.ctx.storage, userId, name)) }
  renameGroceryList(userId: number, id: string, name: string) { return this.#lock.write(() => meals.renameGroceryList(this.ctx.storage, userId, id, name)) }
  deleteGroceryList(userId: number, id: string) { return this.#lock.write(() => meals.deleteGroceryList(this.ctx.storage, userId, id)) }
  addGroceryItems(userId: number, listId: string, items: GroceryItemInput[]) { return this.#lock.write(() => meals.addGroceryItems(this.ctx.storage, userId, listId, items)) }
  addRecipeToGroceryList(userId: number, listId: string, recipeId: string, servings?: number | null) { return this.#lock.write(() => meals.addRecipeToGroceryList(this.ctx.storage, userId, listId, recipeId, servings)) }
  updateGroceryItem(userId: number, id: string, patch: GroceryItemPatch) { return this.#lock.write(() => meals.updateGroceryItem(this.ctx.storage, userId, id, patch)) }
  deleteGroceryItems(userId: number, ids: string[]) { return this.#lock.write(() => meals.deleteGroceryItems(this.ctx.storage, userId, ids)) }

  listPantry(userId: number) { return meals.listPantry(this.ctx.storage, userId) }
  upsertPantryItems(userId: number, items: PantryInput[]) { return this.#lock.write(() => meals.upsertPantryItems(this.ctx.storage, userId, items)) }
  updatePantryItem(userId: number, id: string, patch: Partial<PantryInput>) { return this.#lock.write(() => meals.updatePantryItem(this.ctx.storage, userId, id, patch)) }
  deletePantryItems(userId: number, ids: string[]) { return this.#lock.write(() => meals.deletePantryItems(this.ctx.storage, userId, ids)) }

  fileKeysOf(userId: number) { return meals.fileKeysOf(this.ctx.storage, userId) }
  listFiles(userId: number) { return meals.listFiles(this.ctx.storage, userId) }
  getFile(userId: number, id: string) { return meals.getFile(this.ctx.storage, userId, id) }
  createFile(userId: number, file: Parameters<typeof meals.createFile>[2]) { return this.#lock.write(() => meals.createFile(this.ctx.storage, userId, file)) }
  linkFile(userId: number, id: string, recipeId: string | null) { return this.#lock.write(() => meals.linkFile(this.ctx.storage, userId, id, recipeId)) }
  deleteFileRow(userId: number, id: string) { return this.#lock.write(() => meals.deleteFileRow(this.ctx.storage, userId, id)) }
}

/**
 * Every RPC method of the class above, by kind. A project adds its own methods here; the backup tests
 * read this list, so they never need editing.
 */
export const METHOD_KINDS = {
  read: ['authStatus', 'listUsers', 'userStats', 'adminSettings', 'publicSettings', 'backupInfo',
    // Takes the lock itself as the backup; it does not wait for it like a write.
    'startBackup',
    // Meal Helper (aiConfig is called by the Chat object at the start of every turn)
    'aiConfig', 'listRecipes', 'getRecipe', 'getRecipeLinks', 'listMealPlan', 'listGroceryLists', 'getGroceryList',
    'listPantry', 'fileKeysOf', 'listFiles', 'getFile'],
  write: ['register', 'login', 'logout', 'changePassword', 'createUser', 'updateUser', 'deleteUser', 'recoverAdmin', 'saveSettings',
    // Updates auth_attempts.
    'createBackupTicket',
    // Meal Helper (renameGroceryList and addRecipeToGroceryList write through touchGroceryList / addGroceryItems)
    'createRecipe', 'updateRecipe', 'deleteRecipe', 'createMealPlanEntries', 'updateMealPlanEntry',
    'deleteMealPlanEntries', 'createGroceryList', 'renameGroceryList', 'deleteGroceryList', 'addGroceryItems',
    'addRecipeToGroceryList', 'updateGroceryItem', 'deleteGroceryItems', 'upsertPantryItems', 'updatePantryItem',
    'deletePantryItems', 'createFile', 'linkFile', 'deleteFileRow'],
} as const

/** The RPC method names of the class above. For the backup tests, which never name the class (projects rename it). */
export const rpcMethods = () => Object.getOwnPropertyNames(Db.prototype).filter(name => name !== 'constructor')

/** The write lock of a `Db` instance (from `runInDurableObject`). For tests, which never name the class. */
export const lockOf = (instance: unknown) => Db.lockOf(instance as Db)

/**
 * The only place that chooses a Db object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
