import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { AI_STATE_LABELS, aiState, type AdminProduct, type Board, type Product, type ProductSummary } from '@/features/feedback/contract'
import seedSource from '../../../scripts/seed-feedback-demo.ts?raw'
import productsSource from './app/Products.tsx?raw'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T,>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))

async function createProduct(cookie: string, name: string, slug: string) {
  const response = await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name, slug, color: '#2563eb' } })
  expect(response.status).toBe(201)
  return response.json<Product>()
}

const boardsOf = async (cookie: string, productId: number) =>
  (await call(`/api/feedback/boards?productId=${productId}`, { cookie })).json<Board[]>()

describe('products', () => {
  it('starts with the three default boards and the settings defaults, and keeps its slug', async () => {
    const { cookie } = await bootstrapAdmin()
    const product = await createProduct(cookie, 'Kasir Belugro', 'kasir-belugro')
    expect(product).toMatchObject({ slug: 'kasir-belugro', name: 'Kasir Belugro', ai_enabled: true, sso_configured: false, archived_at: null })
    expect(product.settings).toMatchObject({ color: '#2563eb', portalTitle: 'Masukan & Bantuan', allowGuests: true, launcherAlign: 'right' })
    expect((await boardsOf(cookie, product.id)).map(board => board.name)).toEqual(['Saran fitur', 'Laporan bug', 'Perbaikan'])

    const taken = await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: 'Lain', slug: 'kasir-belugro' } })
    expect(taken.status).toBe(409)
    const badSlug = await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: 'Lain', slug: 'Kasir Belugro' } })
    expect(badSlug.status).toBe(400)

    const changed = await call(`/api/admin/feedback/products/${product.id}`, { method: 'PUT', cookie, body: {
      name: 'Kasir Belugro Pro', widgetDomains: 'https://app.belugro.example\nhttps://*.belugro.example/\n', settings: { greeting: 'Hai!' },
    } })
    expect(changed.status).toBe(200)
    const saved = await changed.json<Product>()
    expect(saved).toMatchObject({ slug: 'kasir-belugro', name: 'Kasir Belugro Pro', widget_domains: 'https://app.belugro.example\nhttps://*.belugro.example' })
    // A later patch keeps the settings it does not name.
    expect(saved.settings).toMatchObject({ greeting: 'Hai!', color: '#2563eb' })

    for (const body of [{ slug: 'baru' }, { widgetDomains: 'https://*.com' }, { widgetDomains: 'http://contoh.com' }, { settings: { color: 'merah' } }, { settings: { unknown: 1 } }]) {
      expect((await call(`/api/admin/feedback/products/${product.id}`, { method: 'PUT', cookie, body })).status).toBe(400)
    }
  })

  it('keeps the SSO secret write-only and encrypted', async () => {
    const { cookie } = await bootstrapAdmin()
    const product = await createProduct(cookie, 'Tumpiru', 'tumpiru')
    const secret = 'a'.repeat(40)
    expect((await call(`/api/admin/feedback/products/${product.id}/sso`, { method: 'PUT', cookie, body: { secret: 'pendek' } })).status).toBe(400)
    const set = await call(`/api/admin/feedback/products/${product.id}/sso`, { method: 'PUT', cookie, body: { secret } })
    expect(await set.json()).toEqual({ sso_configured: true })
    const read = await (await call(`/api/admin/feedback/products/${product.id}`, { cookie })).text()
    expect(read).toContain('"sso_configured":true')
    expect(read).not.toContain(secret)
    const stored = await sql(db => db.exec<{ sso_secret: string }>('SELECT sso_secret FROM fb_products WHERE id = ?', product.id).one().sso_secret)
    expect(stored.startsWith('v1:')).toBe(true)
    await call(`/api/admin/feedback/products/${product.id}/sso`, { method: 'PUT', cookie, body: { secret: null } })
    expect((await (await call(`/api/admin/feedback/products/${product.id}`, { cookie })).json<Product>()).sso_configured).toBe(false)
  })

  it('archives a product: gone from the staff list and the public, still listed for admins', async () => {
    const { cookie } = await bootstrapAdmin()
    const product = await createProduct(cookie, 'Tumpiru', 'tumpiru')
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const form = new FormData()
    form.set('file', new File([png], 'logo.png', { type: 'image/png' }))
    const logo = await exports.default.fetch(new Request(`http://example.com/api/admin/feedback/products/${product.id}/logo`, { method: 'POST', headers: { Origin: 'http://example.com', Cookie: cookie }, body: form }))
    expect(logo.status).toBe(200)
    expect((await call('/p/tumpiru/logo')).headers.get('Content-Type')).toBe('image/png')

    await call(`/api/admin/feedback/products/${product.id}/archive`, { method: 'PUT', cookie, body: { archived: true } })
    expect(await (await call('/api/feedback/products', { cookie })).json<ProductSummary[]>()).toEqual([])
    expect((await call('/p/tumpiru/logo')).status).toBe(404)
    expect((await (await call('/api/admin/feedback/products', { cookie })).json<Product[]>())[0]!.archived_at).not.toBeNull()
  })

  it('is managed by admins only; members read the product list', async () => {
    const { cookie } = await bootstrapAdmin()
    await createProduct(cookie, 'Tumpiru', 'tumpiru')
    const member = await accountSession(cookie, 'sari')
    expect((await call('/api/admin/feedback/products', { method: 'POST', cookie: member, body: { name: 'X', slug: 'xx' } })).status).toBe(403)
    expect((await (await call('/api/feedback/products', { cookie: member })).json<ProductSummary[]>()).map(p => p.slug)).toEqual(['tumpiru'])
  })
})

describe('the AI’s state in the product list', () => {
  it('says "AI belum diatur" until a provider, its key, and a model are set, though the switch starts on', async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await createProduct(cookie, 'Kasir Belugro', 'kasir-belugro')
    const label = async () => AI_STATE_LABELS[aiState((await (await call('/api/admin/feedback/products', { cookie })).json<AdminProduct[]>())[0]!)]
    const provider = (changes: Record<string, string>) => call('/api/admin/settings/feedback-ai', { method: 'PUT', cookie, body: { changes } })
    const patch = (body: unknown) => call(`/api/admin/feedback/products/${id}`, { method: 'PUT', cookie, body })
    expect(await label()).toBe('AI belum diatur')
    expect((await provider({ 'feedback.aiBaseUrl': 'https://fake-ai.test/v1', 'feedback.aiApiKey': 'sk-test-0123456789' })).status).toBe(200)
    expect(await label()).toBe('AI belum diatur')
    await patch({ aiModel: 'fake-1' })
    expect(await label()).toBe('AI hidup')
    await patch({ aiEnabled: false })
    expect(await label()).toBe('AI mati')
  })
})

describe('boards', () => {
  it('answers 404 for a board of another product', async () => {
    const { cookie } = await bootstrapAdmin()
    const kasir = await createProduct(cookie, 'Kasir Belugro', 'kasir-belugro')
    const resto = await createProduct(cookie, 'Tumpiru', 'tumpiru')
    const [restoBoard] = await boardsOf(cookie, resto.id)
    const input = { name: 'Baru', description: '', isPublic: true, acceptsPosts: true }
    expect((await call(`/api/admin/feedback/boards/${restoBoard!.id}`, { method: 'PUT', cookie, body: { productId: kasir.id, ...input } })).status).toBe(404)
    expect((await call(`/api/admin/feedback/boards/${restoBoard!.id}?productId=${kasir.id}`, { method: 'DELETE', cookie })).status).toBe(404)
    const kasirIds = (await boardsOf(cookie, kasir.id)).map(board => board.id)
    expect((await call('/api/admin/feedback/boards', { method: 'PUT', cookie, body: { productId: kasir.id, ids: [...kasirIds.slice(1), restoBoard!.id] } })).status).toBe(400)
    expect((await call('/api/feedback/boards?productId=999', { cookie })).status).toBe(404)
  })

  it('creates, renames, reorders, and deletes only an empty board', async () => {
    const { cookie } = await bootstrapAdmin()
    const product = await createProduct(cookie, 'Kasir Belugro', 'kasir-belugro')
    const created = await (await call('/api/admin/feedback/boards', { method: 'POST', cookie, body: { productId: product.id, name: 'Saran fitur', isPublic: false } })).json<Board>()
    expect(created).toMatchObject({ slug: 'saran-fitur-2', is_public: false, position: 4 })
    const renamed = await (await call(`/api/admin/feedback/boards/${created.id}`, { method: 'PUT', cookie, body: { productId: product.id, name: 'Internal', isPublic: false, acceptsPosts: false } })).json<Board>()
    expect(renamed).toMatchObject({ slug: 'saran-fitur-2', name: 'Internal', accepts_posts: false })
    const ids = (await boardsOf(cookie, product.id)).map(board => board.id).reverse()
    const ordered = await (await call('/api/admin/feedback/boards', { method: 'PUT', cookie, body: { productId: product.id, ids } })).json<Board[]>()
    expect(ordered.map(board => board.id)).toEqual(ids)

    const [first] = ordered
    await sql(db => db.exec(`INSERT INTO fb_posts (product_id, board_id, slug, title, status_changed_at, source, created_at, updated_at)
      VALUES (?, ?, 'p', 'Judul', 0, 'staff', 0, 0)`, product.id, first!.id))
    expect((await call(`/api/admin/feedback/boards/${first!.id}?productId=${product.id}`, { method: 'DELETE', cookie })).status).toBe(409)
    expect((await call(`/api/admin/feedback/boards/${ordered[1]!.id}?productId=${product.id}`, { method: 'DELETE', cookie })).status).toBe(200)
  })
})

describe('feedback_0001_core', () => {
  it('lets an admin delete a staff account that wrote a post and a comment; both keep their rows', async () => {
    const { cookie } = await bootstrapAdmin()
    const product = await createProduct(cookie, 'Kasir Belugro', 'kasir-belugro')
    await accountSession(cookie, 'sari')
    const [board] = await boardsOf(cookie, product.id)
    const userId = await sql(db => {
      const id = db.exec<{ id: number }>("SELECT id FROM users WHERE username = 'sari'").one().id
      const post = db.exec<{ id: number }>(`INSERT INTO fb_posts (product_id, board_id, slug, title, status_changed_at, author_user_id, source, created_at, updated_at)
        VALUES (?, ?, 'p', 'Judul', 0, ?, 'staff', 0, 0) RETURNING id`, product.id, board!.id, id).one().id
      db.exec(`INSERT INTO fb_comments (post_id, author_kind, author_user_id, body, created_at) VALUES (?, 'staff', ?, 'Hai', 0)`, post, id)
      return id
    })
    expect((await call(`/api/admin/users/${userId}`, { method: 'DELETE', cookie })).status).toBe(200)
    const rows = await sql(db => ({
      post: db.exec('SELECT source, author_user_id FROM fb_posts').one(),
      comment: db.exec('SELECT author_kind, author_user_id FROM fb_comments').one(),
    }))
    expect(rows).toEqual({ post: { source: 'staff', author_user_id: null }, comment: { author_kind: 'staff', author_user_id: null } })
  })

  it('indexes post titles for search, kept in step with the post', async () => {
    const { cookie } = await bootstrapAdmin()
    const product = await createProduct(cookie, 'Kasir Belugro', 'kasir-belugro')
    const [board] = await boardsOf(cookie, product.id)
    const hits = await sql(db => {
      db.exec(`INSERT INTO fb_posts (product_id, board_id, slug, title, body, status_changed_at, source, created_at, updated_at)
        VALUES (?, ?, 'p', 'Cetak struk lewat Bluetooth', 'printer thermal', 0, 'staff', 0, 0)`, product.id, board!.id)
      const before = db.exec('SELECT rowid FROM fb_posts_fts WHERE fb_posts_fts MATCH ?', 'struk').toArray().length
      db.exec("UPDATE fb_posts SET title = 'Ekspor laporan'")
      const after = db.exec('SELECT rowid FROM fb_posts_fts WHERE fb_posts_fts MATCH ?', 'struk').toArray().length
      return { before, after }
    })
    expect(hits).toEqual({ before: 1, after: 0 })
  })
})

describe('demo names', () => {
  it('are invented: no real product of someone else in the demo data or the form’s example', () => {
    expect(seedSource + productsSource).not.toMatch(/kasir.?pintar|resto.?ku|absensi.?mudah|epson/i)
  })
})
