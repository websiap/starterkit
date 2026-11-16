// Meal Helper: recipes, meal plan, grocery lists, pantry, and uploaded files of each user, the per-user Chat object
// (chat.ts) whose agent edits them through these methods, and the /app layout (client.ts).
import { definePlugin, read, write, type RpcOf } from '@/server/plugin'
import type { GroceryItemInput, GroceryItemPatch, MealPlanInput, PantryInput, RecipeInput } from './contract'
import * as meals from './server'

const plugin = definePlugin({
  name: 'meals',
  after: ['auth'],
  migrations: [
    {
      name: 'meals_0001_tables',
      sql: `CREATE TABLE recipes (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    servings INTEGER,
    prep_minutes INTEGER,
    cook_minutes INTEGER,
    ingredients TEXT NOT NULL DEFAULT '[]',
    steps TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX recipes_user ON recipes(user_id, updated_at DESC);
  CREATE TABLE files (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipe_id TEXT REFERENCES recipes(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    storage_key TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX files_user ON files(user_id, created_at DESC);
  CREATE INDEX files_recipe ON files(recipe_id);
  CREATE TABLE meal_plan_entries (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    meal TEXT NOT NULL CHECK(meal IN ('breakfast', 'lunch', 'dinner', 'snack')),
    recipe_id TEXT REFERENCES recipes(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    servings INTEGER,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX meal_plan_user_date ON meal_plan_entries(user_id, date);
  CREATE INDEX meal_plan_recipe ON meal_plan_entries(recipe_id);
  CREATE TABLE grocery_lists (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX grocery_lists_user ON grocery_lists(user_id, updated_at DESC);
  CREATE TABLE grocery_items (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    list_id TEXT NOT NULL REFERENCES grocery_lists(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    quantity REAL,
    unit TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    checked INTEGER NOT NULL DEFAULT 0 CHECK(checked IN (0, 1)),
    recipe_id TEXT REFERENCES recipes(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX grocery_items_list ON grocery_items(list_id, created_at);
  CREATE INDEX grocery_items_recipe ON grocery_items(recipe_id);
  CREATE TABLE pantry_items (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    quantity REAL,
    unit TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    expires_on TEXT,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE UNIQUE INDEX pantry_user_name ON pantry_items(user_id, lower(name));`,
    },
  ],
  // Every method takes the signed-in user's id; server.ts scopes each query to it. renameGroceryList and
  // addRecipeToGroceryList write through touchGroceryList / addGroceryItems.
  rpc: {
    mealsListRecipes: read(({ storage }, userId: number, query?: string) => meals.listRecipes(storage, userId, query)),
    mealsGetRecipe: read(({ storage }, userId: number, id: string) => meals.getRecipe(storage, userId, id)),
    mealsGetRecipeLinks: read(({ storage }, userId: number, id: string) => meals.getRecipeLinks(storage, userId, id)),
    mealsCreateRecipe: write(({ storage }, userId: number, input: RecipeInput) => meals.createRecipe(storage, userId, input)),
    mealsUpdateRecipe: write(({ storage }, userId: number, id: string, patch: Partial<RecipeInput>) => meals.updateRecipe(storage, userId, id, patch)),
    mealsDeleteRecipe: write(({ storage }, userId: number, id: string) => meals.deleteRecipe(storage, userId, id)),
    mealsListMealPlan: read(({ storage }, userId: number, from: string, to: string) => meals.listMealPlan(storage, userId, from, to)),
    mealsCreateMealPlanEntries: write(({ storage }, userId: number, entries: MealPlanInput[]) => meals.createMealPlanEntries(storage, userId, entries)),
    mealsUpdateMealPlanEntry: write(({ storage }, userId: number, id: string, patch: Partial<MealPlanInput>) => meals.updateMealPlanEntry(storage, userId, id, patch)),
    mealsDeleteMealPlanEntries: write(({ storage }, userId: number, ids: string[]) => meals.deleteMealPlanEntries(storage, userId, ids)),
    mealsListGroceryLists: read(({ storage }, userId: number) => meals.listGroceryLists(storage, userId)),
    mealsGetGroceryList: read(({ storage }, userId: number, id: string) => meals.getGroceryList(storage, userId, id)),
    mealsCreateGroceryList: write(({ storage }, userId: number, name: string) => meals.createGroceryList(storage, userId, name)),
    mealsRenameGroceryList: write(({ storage }, userId: number, id: string, name: string) => meals.renameGroceryList(storage, userId, id, name)),
    mealsDeleteGroceryList: write(({ storage }, userId: number, id: string) => meals.deleteGroceryList(storage, userId, id)),
    mealsAddGroceryItems: write(({ storage }, userId: number, listId: string, items: GroceryItemInput[]) => meals.addGroceryItems(storage, userId, listId, items)),
    mealsAddRecipeToGroceryList: write(({ storage }, userId: number, listId: string, recipeId: string, servings?: number | null) => meals.addRecipeToGroceryList(storage, userId, listId, recipeId, servings)),
    mealsUpdateGroceryItem: write(({ storage }, userId: number, id: string, patch: GroceryItemPatch) => meals.updateGroceryItem(storage, userId, id, patch)),
    mealsDeleteGroceryItems: write(({ storage }, userId: number, ids: string[]) => meals.deleteGroceryItems(storage, userId, ids)),
    mealsListPantry: read(({ storage }, userId: number) => meals.listPantry(storage, userId)),
    mealsUpsertPantryItems: write(({ storage }, userId: number, items: PantryInput[]) => meals.upsertPantryItems(storage, userId, items)),
    mealsUpdatePantryItem: write(({ storage }, userId: number, id: string, patch: Partial<PantryInput>) => meals.updatePantryItem(storage, userId, id, patch)),
    mealsDeletePantryItems: write(({ storage }, userId: number, ids: string[]) => meals.deletePantryItems(storage, userId, ids)),
    mealsListFiles: read(({ storage }, userId: number) => meals.listFiles(storage, userId)),
    mealsGetFile: read(({ storage }, userId: number, id: string) => meals.getFile(storage, userId, id)),
    mealsCreateFile: write(({ storage }, userId: number, file: Parameters<typeof meals.createFile>[2]) => meals.createFile(storage, userId, file)),
    mealsLinkFile: write(({ storage }, userId: number, id: string, recipeId: string | null) => meals.linkFile(storage, userId, id, recipeId)),
    mealsDeleteFileRow: write(({ storage }, userId: number, id: string) => meals.deleteFileRow(storage, userId, id)),
  },
  // Uploaded files (R2, keys `<userId>/...`) and the chat history (the Chat object `user-<id>`) live outside Db.
  userDeleted: async (env, userId) => {
    for (let cursor: string | undefined, more = true; more;) {
      const page = await env.FILES.list({ prefix: `${userId}/`, cursor })
      if (page.objects.length) await env.FILES.delete(page.objects.map(object => object.key))
      more = page.truncated
      cursor = page.truncated ? page.cursor : undefined
    }
    await env.CHAT.getByName(`user-${userId}`).erase()
  },
})
export default plugin

declare module '@/server/db' { interface Db extends RpcOf<typeof plugin> {} }
