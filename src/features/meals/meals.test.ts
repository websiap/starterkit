import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it } from 'vitest'
import type { FileRecord, GroceryList, GroceryListSummary, MealPlanEntry, PantryItem, Recipe, RecipeLinks, RecipeSummary } from '@/features/meals/types'
import { ORIGIN, PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

const NEW_PASSWORD = 'Permanent-member-123!'

// The shared setup empties Db after each test; the Chat objects these tests use and the uploaded files are emptied here.
afterEach(async () => {
  for (const name of ['user-1', 'user-2', 'user-test']) await runInDurableObject(env.CHAT.getByName(name), (_, state) => state.storage.deleteAll())
  const { objects } = await env.FILES.list()
  if (objects.length) await env.FILES.delete(objects.map((object) => object.key))
})

/** Two signed-in users: the first admin and a member with a permanent password. */
async function twoUsers() {
  const { cookie: alice } = await bootstrapAdmin('alice')
  await call('/api/admin/users', { method: 'POST', cookie: alice, body: { username: 'bob', password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD } })
  const bob = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: NEW_PASSWORD } }))
  return { alice, bob }
}

const soup = { title: 'Tomato soup', servings: 2, ingredients: [{ name: 'tomato', quantity: 4, unit: '', note: '' }, { name: 'salt', quantity: null, unit: '', note: 'to taste' }], tags: ['quick'] }

async function createRecipe(cookie: string, body: object = soup) {
  const response = await call('/api/recipes', { method: 'POST', cookie, body })
  expect(response.status).toBe(201)
  return response.json<Recipe>()
}

describe('recipes', () => {
  it('creates, searches, updates, and deletes', async () => {
    const { alice } = await twoUsers()
    const recipe = await createRecipe(alice)
    expect(recipe).toMatchObject({ title: 'Tomato soup', servings: 2, tags: ['quick'] })

    for (const query of ['tomato', 'QUICK', 'salt']) {
      expect((await (await call(`/api/recipes?q=${query}`, { cookie: alice })).json<RecipeSummary[]>()).map((r) => r.id)).toEqual([recipe.id])
    }
    expect(await (await call('/api/recipes?q=100%25', { cookie: alice })).json<RecipeSummary[]>()).toEqual([])

    const updated = await (await call(`/api/recipes/${recipe.id}`, { method: 'PUT', cookie: alice, body: { servings: 4, steps: ['Simmer'] } })).json<Recipe>()
    expect(updated).toMatchObject({ title: 'Tomato soup', servings: 4, steps: ['Simmer'], tags: ['quick'] })

    expect((await call(`/api/recipes/${recipe.id}`, { method: 'DELETE', cookie: alice })).status).toBe(204)
    expect((await call(`/api/recipes/${recipe.id}`, { cookie: alice })).status).toBe(404)
  })

  it('hides recipes from other users as if they did not exist', async () => {
    const { alice, bob } = await twoUsers()
    const recipe = await createRecipe(alice)
    expect(await (await call('/api/recipes', { cookie: bob })).json<RecipeSummary[]>()).toEqual([])
    expect((await call(`/api/recipes/${recipe.id}`, { cookie: bob })).status).toBe(404)
    expect((await call(`/api/recipes/${recipe.id}`, { method: 'PUT', cookie: bob, body: { title: 'Mine now' } })).status).toBe(404)
    expect((await call(`/api/recipes/${recipe.id}`, { method: 'DELETE', cookie: bob })).status).toBe(404)
    expect((await call(`/api/recipes/${recipe.id}`, { cookie: alice })).status).toBe(200)
  })

  it('rejects invalid input and anonymous callers', async () => {
    const { alice } = await twoUsers()
    expect((await call('/api/recipes', { method: 'POST', cookie: alice, body: {} })).status).toBe(400)
    expect((await call('/api/recipes', { method: 'POST', cookie: alice, body: { title: 'x', servings: 'many' } })).status).toBe(400)
    expect((await call('/api/recipes', { method: 'POST', cookie: alice, body: { title: 'x', ingredients: [{ name: 'a' }] } })).status).toBe(400)
    expect((await call('/api/recipes')).status).toBe(401)
  })
})

describe('meal plan', () => {
  it('plans meals from a recipe, orders them by meal, and unlinks when the recipe is deleted', async () => {
    const { alice } = await twoUsers()
    const recipe = await createRecipe(alice)
    const plan = (body: object) => call('/api/meal-plan', { method: 'POST', cookie: alice, body })
    expect((await plan({ date: '2026-11-10', meal: 'dinner', recipeId: recipe.id })).status).toBe(201)
    expect((await plan({ date: '2026-11-10', meal: 'breakfast', title: 'Oats' })).status).toBe(201)
    expect((await plan({ date: '2026-12-01', meal: 'lunch', title: 'Later' })).status).toBe(201)
    expect((await plan({ date: '2026-11-10', meal: 'brunch', title: 'Bad' })).status).toBe(400)
    expect((await plan({ date: '2026-11-10', meal: 'dinner' })).status).toBe(500) // neither recipe nor title

    const week = await (await call('/api/meal-plan?from=2026-11-09&to=2026-11-15', { cookie: alice })).json<MealPlanEntry[]>()
    expect(week.map((e) => [e.meal, e.title])).toEqual([['breakfast', 'Oats'], ['dinner', 'Tomato soup']])

    const links = (await (await call(`/api/recipes/${recipe.id}`, { cookie: alice })).json<{ links: RecipeLinks }>()).links
    expect(links.mealPlanEntries).toHaveLength(1)

    await call(`/api/recipes/${recipe.id}`, { method: 'DELETE', cookie: alice })
    const after = await (await call('/api/meal-plan?from=2026-11-09&to=2026-11-15', { cookie: alice })).json<MealPlanEntry[]>()
    expect(after.find((e) => e.title === 'Tomato soup')).toMatchObject({ recipeId: null })
  })

  it("cannot plan another user's recipe or change their entries", async () => {
    const { alice, bob } = await twoUsers()
    const recipe = await createRecipe(alice)
    expect((await call('/api/meal-plan', { method: 'POST', cookie: bob, body: { date: '2026-11-10', meal: 'dinner', recipeId: recipe.id } })).status).toBe(404)
    const entry = await (await call('/api/meal-plan', { method: 'POST', cookie: alice, body: { date: '2026-11-10', meal: 'lunch', title: 'Rice' } })).json<MealPlanEntry>()
    expect((await call(`/api/meal-plan/${entry.id}`, { method: 'PUT', cookie: bob, body: { title: 'Hacked' } })).status).toBe(404)
    await call(`/api/meal-plan/${entry.id}`, { method: 'DELETE', cookie: bob })
    expect(await (await call('/api/meal-plan?from=2026-11-10&to=2026-11-10', { cookie: alice })).json<MealPlanEntry[]>()).toHaveLength(1)
  })
})

describe('grocery lists', () => {
  it('adds a recipe scaled to the requested servings and tracks checked items', async () => {
    const { alice } = await twoUsers()
    const recipe = await createRecipe(alice)
    const list = await (await call('/api/grocery-lists', { method: 'POST', cookie: alice, body: { name: 'Weekend' } })).json<GroceryList>()
    const added = await call(`/api/grocery-lists/${list.id}/recipes`, { method: 'POST', cookie: alice, body: { recipeId: recipe.id, servings: 4 } })
    expect(added.status).toBe(201)

    const full = await (await call(`/api/grocery-lists/${list.id}`, { cookie: alice })).json<GroceryList>()
    expect(full.items.map((i) => [i.name, i.quantity, i.recipeTitle])).toEqual([['tomato', 8, 'Tomato soup'], ['salt', null, 'Tomato soup']])

    const tomato = full.items.find((i) => i.name === 'tomato')!
    const checked = await call(`/api/grocery-items/${tomato.id}`, { method: 'PUT', cookie: alice, body: { checked: true } })
    expect(await checked.json()).toMatchObject({ checked: true })
    const [summary] = await (await call('/api/grocery-lists', { cookie: alice })).json<GroceryListSummary[]>()
    expect(summary).toMatchObject({ itemCount: 2, checkedCount: 1 })

    await call(`/api/grocery-lists/${list.id}/items`, { method: 'POST', cookie: alice, body: { items: [{ name: 'milk', quantity: 1, unit: 'l', category: 'Dairy' }] } })
    expect((await (await call(`/api/grocery-lists/${list.id}`, { cookie: alice })).json<GroceryList>()).items).toHaveLength(3)
  })

  it('keeps lists and items private', async () => {
    const { alice, bob } = await twoUsers()
    const list = await (await call('/api/grocery-lists', { method: 'POST', cookie: alice, body: { name: 'Mine' } })).json<GroceryList>()
    await call(`/api/grocery-lists/${list.id}/items`, { method: 'POST', cookie: alice, body: { items: [{ name: 'eggs' }] } })
    const item = (await (await call(`/api/grocery-lists/${list.id}`, { cookie: alice })).json<GroceryList>()).items[0]

    expect((await call(`/api/grocery-lists/${list.id}`, { cookie: bob })).status).toBe(404)
    expect((await call(`/api/grocery-lists/${list.id}/items`, { method: 'POST', cookie: bob, body: { items: [{ name: 'x' }] } })).status).toBe(404)
    expect((await call(`/api/grocery-items/${item.id}`, { method: 'PUT', cookie: bob, body: { checked: true } })).status).toBe(404)
    await call(`/api/grocery-items/${item.id}`, { method: 'DELETE', cookie: bob })
    await call(`/api/grocery-lists/${list.id}`, { method: 'DELETE', cookie: bob })
    expect((await (await call(`/api/grocery-lists/${list.id}`, { cookie: alice })).json<GroceryList>()).items).toHaveLength(1)
  })
})

describe('pantry', () => {
  it('merges items by name ignoring case and only changes the fields that are sent', async () => {
    const { alice, bob } = await twoUsers()
    const post = (cookie: string, body: object) => call('/api/pantry', { method: 'POST', cookie, body })
    await post(alice, { name: 'Eggs', quantity: 6, unit: 'pcs', category: 'Dairy' })
    await post(alice, { name: 'eggs', quantity: 12 })
    await post(bob, { name: 'eggs', quantity: 1 })

    const items = await (await call('/api/pantry', { cookie: alice })).json<PantryItem[]>()
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ name: 'Eggs', quantity: 12, unit: 'pcs', category: 'Dairy' })
    expect((await (await call('/api/pantry', { cookie: bob })).json<PantryItem[]>())[0]).toMatchObject({ quantity: 1 })

    expect((await call(`/api/pantry/${items[0].id}`, { method: 'PUT', cookie: bob, body: { quantity: 0 } })).status).toBe(404)
    expect((await call('/api/pantry', { method: 'POST', cookie: alice, body: { name: 'Milk', expiresOn: 'tomorrow' } })).status).toBe(400)
  })
})

describe('files', () => {
  const upload = (cookie: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return exports.default.fetch(new Request(`${ORIGIN}/api/files`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
  }

  it('stores uploads in R2, serves them back to the owner only, and removes them', async () => {
    const { alice, bob } = await twoUsers()
    const response = await upload(alice, new File(['2 eggs\n1 cup flour'], 'pancakes.txt', { type: 'text/plain' }))
    expect(response.status).toBe(201)
    const record = await response.json<FileRecord>()
    expect(record).toMatchObject({ name: 'pancakes.txt', contentType: 'text/plain', sizeBytes: 18 })

    const content = await call(`/api/files/${record.id}/content`, { cookie: alice })
    expect(await content.text()).toBe('2 eggs\n1 cup flour')
    expect(content.headers.get('x-content-type-options')).toBe('nosniff')
    expect((await call(`/api/files/${record.id}/content`, { cookie: bob })).status).toBe(404)
    expect((await call(`/api/files/${record.id}`, { method: 'DELETE', cookie: bob })).status).toBe(404)

    const recipe = await createRecipe(alice)
    const linked = await call(`/api/files/${record.id}`, { method: 'PUT', cookie: alice, body: { recipeId: recipe.id } })
    expect(await linked.json()).toMatchObject({ recipeId: recipe.id })

    expect((await call(`/api/files/${record.id}`, { method: 'DELETE', cookie: alice })).status).toBe(204)
    expect((await env.FILES.list()).objects).toHaveLength(0)
  })

  it('rejects unsupported types and non-multipart uploads', async () => {
    const { alice } = await twoUsers()
    expect((await upload(alice, new File(['%PDF'], 'a.pdf', { type: 'application/pdf' }))).status).toBe(415)
    expect((await call('/api/files', { method: 'POST', cookie: alice, body: {} })).status).toBe(415)
  })

  it('takes bodies up to 11 MB here (upload), files up to 10 MB, and 512 KB of JSON elsewhere', async () => {
    const { alice } = await twoUsers()
    const text = (bytes: number) => new File([new Uint8Array(bytes)], 'big.txt', { type: 'text/plain' })
    expect((await upload(alice, text(10.5 * 1024 * 1024))).status).toBe(413) // the route's own limit
    expect((await upload(alice, text(12 * 1024 * 1024))).status).toBe(413) // the body limit
    expect((await env.FILES.list()).objects).toHaveLength(0)
    expect((await call('/api/recipes', { method: 'POST', cookie: alice, body: { title: 'x'.repeat(600 * 1024) } })).status).toBe(413)
  })
})

describe('chat', () => {
  it('starts empty and validates the message', async () => {
    const { alice } = await twoUsers()
    expect(await (await call('/api/chat', { cookie: alice })).json()).toEqual([])
    expect((await call('/api/chat', { method: 'POST', cookie: alice, body: { text: '  ', fileIds: [], timeZone: 'Asia/Jakarta' } })).status).toBe(400)
    expect((await call('/api/chat', { method: 'POST', cookie: alice, body: { text: 'hi', fileIds: [], timeZone: 'Mars/Base' } })).status).toBe(400)
    expect((await call('/api/chat', { method: 'POST', cookie: alice, body: { text: 'hi', fileIds: [1], timeZone: 'UTC' } })).status).toBe(400)
  })

  it('returns only the current session: messages since the last gap longer than six hours', async () => {
    const stub = env.CHAT.getByName('user-test')
    const hour = 3_600_000
    const now = Date.now()
    const rows = await runInDurableObject(stub, (chat, state) => {
      const insert = (text: string, at: number) =>
        state.storage.sql.exec('INSERT INTO chat_messages (message, created_at) VALUES (?, ?)', JSON.stringify({ role: 'user', content: text, timestamp: at }), at)
      insert('old', now - 30 * hour)
      insert('old 2', now - 29 * hour)
      insert('current', now - 2 * hour)
      insert('current 2', now - hour)
      return chat.session()
    })
    expect(rows.map((r) => (r.message as { content: string }).content)).toEqual(['current', 'current 2'])

    const expired = await runInDurableObject(stub, (chat, state) => {
      state.storage.sql.exec('UPDATE chat_messages SET created_at = created_at - ?', 10 * hour)
      return chat.session()
    })
    expect(expired).toEqual([])
  })
})

describe('chat history reads', () => {
  const hour = 3_600_000

  /** Seeds `old` rows from long ago, then a gap, then `current` rows; returns the session and how many rows it read. */
  async function sessionCost(old: number, current: number) {
    const stub = env.CHAT.getByName('user-test')
    const now = Date.now()
    return runInDurableObject(stub, (chat, state) => {
      const sql = state.storage.sql
      const insert = state.storage.transactionSync(() => {
        const add = (text: string, at: number) => sql.exec('INSERT INTO chat_messages (message, created_at) VALUES (?, ?)', JSON.stringify({ role: 'user', content: text, timestamp: at }), at)
        for (let i = 0; i < old; i++) add(`old ${i}`, now - 100 * hour + i)
        for (let i = 0; i < current; i++) add(`current ${i}`, now - hour + i)
      })
      void insert
      let rowsRead = 0
      const exec = sql.exec.bind(sql)
      sql.exec = ((query: string, ...bindings: unknown[]) => {
        const cursor = exec(query, ...bindings)
        const toArray = cursor.toArray.bind(cursor)
        cursor.toArray = () => { const rows = toArray(); rowsRead += cursor.rowsRead; return rows }
        return cursor
      }) as typeof sql.exec
      const rows = chat.session()
      sql.exec = exec as typeof sql.exec
      return { rows, rowsRead }
    })
  }

  it('reads about as many rows as the session holds, however long the older history is', async () => {
    const { rows, rowsRead } = await sessionCost(3000, 25)
    expect(rows).toHaveLength(25)
    expect((rows[0].message as { content: string }).content).toBe('current 0')
    expect((rows[24].message as { content: string }).content).toBe('current 24')
    expect(rowsRead).toBeGreaterThanOrEqual(25) // the instrumentation sees the reads
    expect(rowsRead).toBeLessThan(100) // the old design read 1,000 rows here
  })

  it('returns a session that spans several pages in order', async () => {
    const { rows } = await sessionCost(10, 130)
    expect(rows).toHaveLength(130)
    expect(rows.map((r) => (r.message as { content: string }).content)).toEqual(Array.from({ length: 130 }, (_, i) => `current ${i}`))
  })
})

describe('reset chat', () => {
  const seed = (name: string, text: string) =>
    runInDurableObject(env.CHAT.getByName(name), (_, state) =>
      state.storage.sql.exec('INSERT INTO chat_messages (message, created_at) VALUES (?, ?)', JSON.stringify({ role: 'user', content: text, timestamp: Date.now() }), Date.now()))

  it("clears the caller's conversation only and leaves recipes alone", async () => {
    const { alice, bob } = await twoUsers() // alice is user 1, bob is user 2
    await seed('user-1', 'alice says hi')
    await seed('user-2', 'bob says hi')
    const recipe = await createRecipe(alice)
    expect(await (await call('/api/chat', { cookie: alice })).json<unknown[]>()).toHaveLength(1)

    expect((await call('/api/chat', { method: 'DELETE', cookie: alice })).status).toBe(204)
    expect(await (await call('/api/chat', { cookie: alice })).json()).toEqual([])
    expect(await (await call('/api/chat', { cookie: bob })).json<unknown[]>()).toHaveLength(1)
    expect((await call(`/api/recipes/${recipe.id}`, { cookie: alice })).status).toBe(200)
  })

  it('requires a session and is refused while a turn is running', async () => {
    const { alice } = await twoUsers()
    expect((await call('/api/chat', { method: 'DELETE' })).status).toBe(401)

    await seed('user-1', 'still here')
    await runInDurableObject(env.CHAT.getByName('user-1'), (chat) => { Reflect.set(chat, 'running', true) })
    const busy = await call('/api/chat', { method: 'DELETE', cookie: alice })
    expect(busy.status).toBe(409)
    await runInDurableObject(env.CHAT.getByName('user-1'), (chat) => { Reflect.set(chat, 'running', false) })
    expect(await (await call('/api/chat', { cookie: alice })).json<unknown[]>()).toHaveLength(1)
  })
})

describe('deleting an account in /admin/users', () => {
  const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))
  const upload = (cookie: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return exports.default.fetch(new Request(`${ORIGIN}/api/files`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
  }

  it('removes the meal rows, uploaded files, and chat history, and leaves other users\' alone', async () => {
    const { alice, bob } = await twoUsers()
    const { user } = await (await call('/api/auth/me', { cookie: bob })).json<{ user: { id: number } }>()
    await createRecipe(bob)
    await createRecipe(alice)
    expect((await upload(bob, new File(['2 eggs'], 'recipe.txt', { type: 'text/plain' }))).status).toBe(201)
    expect((await upload(alice, new File(['3 eggs'], 'mine.txt', { type: 'text/plain' }))).status).toBe(201)
    await runInDurableObject(env.CHAT.getByName(`user-${user.id}`), (_, state) =>
      state.storage.sql.exec('INSERT INTO chat_messages (message, created_at) VALUES (?, ?)', JSON.stringify({ role: 'user', content: 'hi', timestamp: 1 }), Date.now()))
    const recipes = (id: number) => inMain((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM recipes WHERE user_id = ?', id).one().n)

    expect((await call(`/api/admin/users/${user.id}`, { method: 'DELETE', cookie: alice })).status).toBe(200)
    expect(await recipes(user.id)).toBe(0)
    expect((await call('/api/recipes', { cookie: bob })).status).toBe(401)
    expect((await env.FILES.list()).objects.map((object) => object.key)).toEqual([expect.stringMatching(/^1\/.+\/mine\.txt$/)])
    expect(await runInDurableObject(env.CHAT.getByName(`user-${user.id}`), (chat) => chat.session())).toEqual([])
    expect((await (await call('/api/recipes', { cookie: alice })).json<RecipeSummary[]>()).length).toBe(1)
  })
})
