import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { invalidateStorefront } from './cache'
import type { Block, Editor } from './contract'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import { averageText, REVIEW_MESSAGES, type ReviewList } from './review'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Phase 15: reviews. TC-37 (buyers only, one each), TC-38 (rules, plain text), TC-39 (average and number), TC-40 (no
// personal data in public), TC-41 (what the creator may change), TC-42 (10 newest, pages of 20, off), TC-64 (a hidden
// review cannot come back by writing it anew).
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
  const value = fn(state.storage.sql); invalidateStorefront(state.storage.sql); return value
})
let admin = '', home = 0, product: Product & { blockId: number }
beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
  await sqlOf((sql) => {
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kios.test', 'mail.fromAddress': 'toko@kios.test', 'mail.password': 'x' })) putSetting(sql, key, value, null)
  })
  await call('/api/admin/kios/pembayaran', { method: 'PUT', cookie: admin, body: { accounts: [{ id: null, bank: 'BCA', number: '1234567890', name: 'Dina' }], uniqueCode: false, expiryHours: 24 } })
  product = await add('E-Book')
})
const body = (title: string) => ({ title, priceType: 'fixed', price: 0, askName: 'on', files: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/file' }] })
async function add(title: string) {
  const r = await call('/api/admin/kios/produk', { method: 'POST', cookie: admin, body: { pageId: home, ...body(title) } })
  expect(r.status, await r.clone().text()).toBe(201)
  const made = await r.json<{ product: Product; block: Block }>()
  return { ...made.product, blockId: made.block.id }
}
let ip = 0
/** A free order, which counts as a purchase, and the buyer's session. */
async function buyer(email: string, code = product.code) {
  const r = await call('/api/kios/pesanan', { method: 'POST', ip: `203.0.113.${++ip % 250}`, body: { code, quantity: 1, email, name: 'Budi Santoso', method: 'transfer', consent: true } })
  expect(r.status, await r.clone().text()).toBe(201)
  return { ...await r.json<{ number: string }>(), cookie: await session(email) }
}
async function session(email: string) {
  const token = crypto.randomUUID().replaceAll('-', '').repeat(2), hash = await sessionHash(token)
  await sqlOf((sql) => sql.exec('INSERT INTO kios_buyer_sessions (hash, email, created_at, expires_at) VALUES (?, ?, ?, ?)', hash!, email, Date.now(), Date.now() + 86_400_000))
  return `kios_pembeli=${token}`
}
const write = (cookie: string | undefined, input: Record<string, unknown>, code = product.code, from = `198.51.100.${++ip % 250}`) =>
  call(`/api/kios/member/ulasan/${code}`, { method: 'PUT', cookie, ip: from, body: input })
const remove = (cookie: string, code = product.code) => call(`/api/kios/member/ulasan/${code}`, { method: 'DELETE', cookie })
const list = async (query = '') => (await call(`/api/admin/kios/ulasan${query}`, { cookie: admin })).json<ReviewList>()
const change = (id: number, input: Record<string, unknown>, cookie = admin) => call(`/api/admin/kios/ulasan/${id}`, { method: 'PATCH', cookie, body: input })
const get = async (path: string, cookie?: string) => { const r = await call(path, { cookie }); return { status: r.status, text: await r.text() } }
const page = (path = `/p/${product.code}`) => get(path)
/** What the product keeps, next to what its rows say. */
const totals = () => sqlOf((sql) => {
  const kept = sql.exec<{ c: number; s: number }>('SELECT review_count AS c, review_sum AS s FROM kios_products WHERE id = ?', product.id).one()
  const rows = sql.exec<{ c: number; s: number }>('SELECT count(*) AS c, coalesce(sum(rating), 0) AS s FROM kios_reviews WHERE product_id = ? AND hidden = 0', product.id).one()
  expect(kept).toEqual(rows)
  return [kept.c, kept.s]
})
/** Reviews written straight into the table, for the paging tests. */
const seed = (n: number) => sqlOf((sql) => {
  const order = sql.exec<{ id: number }>('SELECT id FROM kios_orders LIMIT 1').one().id
  for (let i = 1; i <= n; i++) sql.exec("INSERT INTO kios_reviews (product_id, order_id, email, rating, body, name, created_at, updated_at) VALUES (?, ?, ?, 5, ?, 'A', 1, 1)", product.id, order, `s${i}@example.com`, `isi-${i}.`)
  sql.exec('UPDATE kios_products SET review_count = review_count + ?, review_sum = review_sum + ? WHERE id = ?', n, n * 5, product.id)
})
const shownIn = (html: string) => [...html.matchAll(/isi-(\d+)\./g)].map((m) => Number(m[1]))

describe('reviews', () => {
  it('takes one review per email and product, from buyers only (TC-37)', async () => {
    const budi = await buyer('budi@example.com'), stranger = await session('orang@example.com')
    const other = await add('Lain')
    for (const r of [await write(undefined, { rating: 5 }), await write(admin, { rating: 5 }), await write(stranger, { rating: 5 }), await write(budi.cookie, { rating: 5 }, other.code), await write(budi.cookie, { rating: 5 }, 'tidakada0000')])
      expect(r.status).toBe(404)
    // An order that is not paid is not a purchase.
    await sqlOf((sql) => sql.exec("UPDATE kios_orders SET status = 'pending', paid_at = NULL"))
    expect((await write(budi.cookie, { rating: 5 })).status).toBe(404)
    await sqlOf((sql) => sql.exec("UPDATE kios_orders SET status = 'paid', paid_at = 1"))

    expect((await write(budi.cookie, { rating: 5, body: 'Bagus', name: 'Budi' })).status).toBe(200)
    await buyer('budi@example.com') // a second order gives no second review
    expect((await write(budi.cookie, { rating: 2, body: 'Berubah', name: 'Budi' })).status).toBe(200)
    expect((await list()).items).toMatchObject([{ rating: 2, body: 'Berubah', email: 'budi@example.com', title: 'E-Book' }])
    // Another buyer cannot delete it.
    const ani = await buyer('ani@example.com')
    expect((await remove(ani.cookie)).status).toBe(404)
    expect((await remove(budi.cookie)).status).toBe(200)
    expect((await list()).items).toHaveLength(0)
  })

  it('refuses what breaks a rule, and shows HTML as text (TC-38)', async () => {
    const budi = await buyer('budi@example.com')
    const refused = async (input: Record<string, unknown>) => { const r = await write(budi.cookie, input); return [r.status, (await r.json<{ error: string }>()).error] }
    for (const rating of [0, 6, 2.5, null, 'lima']) expect(await refused({ rating })).toEqual([422, REVIEW_MESSAGES.rating])
    expect(await refused({ rating: 5, body: 'x'.repeat(1001) })).toEqual([422, REVIEW_MESSAGES.body])
    expect(await refused({ rating: 5, name: 'x'.repeat(41) })).toEqual([422, REVIEW_MESSAGES.name])
    expect((await write(budi.cookie, { rating: 5, body: '<script>alert(1)</script> https://jahat.example', name: '<b>Budi</b>' })).status).toBe(200)
    const [review] = (await list()).items
    const long = await change(review!.id, { reply: 'x'.repeat(501) })
    expect([long.status, (await long.json<{ error: string }>()).error]).toEqual([422, REVIEW_MESSAGES.reply])
    expect((await change(review!.id, { reply: '<img src=x>' })).status).toBe(200)
    const { text } = await page()
    for (const escaped of ['&lt;script&gt;alert(1)&lt;/script&gt; https://jahat.example', '&lt;b&gt;Budi&lt;/b&gt;', '&lt;img src=x&gt;']) expect(text).toContain(escaped)
    expect(text).not.toContain('href="https://jahat.example')
    // Too many saves from one client.
    let last = 0
    for (let i = 0; i < 21; i++) last = (await write(budi.cookie, { rating: 4 }, product.code, '192.0.2.9')).status
    expect(last).toBe(429)
  })

  it('keeps the average and number right through every change (TC-39)', async () => {
    const [budi, ani] = [await buyer('budi@example.com'), await buyer('ani@example.com')]
    const steps: [() => Promise<Response>, number[]][] = [
      [() => write(budi.cookie, { rating: 5 }), [1, 5]],
      [() => write(ani.cookie, { rating: 2 }), [2, 7]],
      [() => write(ani.cookie, { rating: 4 }), [2, 9]],
      [async () => change((await list()).items[0]!.id, { hidden: true }), [1, 5]],
      [async () => change((await list()).items[0]!.id, { hidden: true }), [1, 5]],
      [() => write(ani.cookie, { rating: 1 }), [1, 5]], // stays hidden
      [async () => change((await list()).items[0]!.id, { hidden: false }), [2, 6]],
      [async () => change((await list()).items[0]!.id, { reply: 'Terima kasih' }), [2, 6]],
      [() => remove(budi.cookie), [1, 1]],
      [async () => change((await list()).items[0]!.id, { hidden: true }), [0, 0]],
      [() => remove(ani.cookie), [0, 0]],
    ]
    for (const [i, [step, expected]] of steps.entries()) {
      expect((await step()).status, `step ${i}`).toBe(200)
      expect(await totals(), `step ${i}`).toEqual(expected)
    }
    expect(averageText({ count: 3, sum: 14 })).toBe('4,7')
    await write(budi.cookie, { rating: 5 }); await write((await buyer('citra@example.com')).cookie, { rating: 4 })
    for (const path of ['/', `/p/${product.code}`]) expect((await page(path)).text, path).toContain('4,5 dari 5 bintang, 2 ulasan')
  })

  it('never shows an email or order number, and hides a name (TC-40)', async () => {
    const budi = await buyer('budi.rahasia@example.com')
    await write(budi.cookie, { rating: 5, body: 'Bagus', name: 'Budi', hideName: true })
    for (const path of ['/', `/p/${product.code}`, `/p/${product.code}/ulasan`, `/p/${product.code}/checkout`]) {
      const { status, text } = await page(path)
      expect(status).toBe(200)
      for (const secret of ['budi.rahasia', budi.number, 'Budi']) expect(text, path).not.toContain(secret)
    }
    expect((await page()).text).toContain('<b>Pembeli</b>')
    expect((await list()).items[0]).toMatchObject({ email: 'budi.rahasia@example.com', orderNumber: budi.number, name: '' })
    // The buyer finds their own review to change; the name field offers the order's name again.
    const area = await get('/member', budi.cookie)
    expect(area.text).toContain('Ubah Ulasan (5 bintang)')
    expect(area.text).toContain('value="Budi Santoso"')
  })

  it('lets only the creator hide and reply, and nobody rewrite a review (TC-41)', async () => {
    const budi = await buyer('budi@example.com')
    await write(budi.cookie, { rating: 1, body: 'Kurang', name: 'Budi' })
    const { id } = (await list()).items[0]!
    for (const cookie of [undefined, budi.cookie]) {
      expect([401, 403]).toContain((await call(`/api/admin/kios/ulasan/${id}`, { method: 'PATCH', cookie, body: { hidden: true } })).status)
      expect([401, 403]).toContain((await call('/api/admin/kios/ulasan', { cookie })).status)
    }
    expect((await change(id, { rating: 5, body: 'Hebat', name: 'Lain', reply: 'Maaf ya' })).status).toBe(200)
    expect((await list()).items[0]).toMatchObject({ rating: 1, body: 'Kurang', name: 'Budi', reply: 'Maaf ya', hidden: false })
    expect((await page()).text).toContain('Maaf ya')
    for (const method of ['DELETE', 'PUT', 'POST'] as const) expect([404, 405]).toContain((await call(`/api/admin/kios/ulasan/${id}`, { method, cookie: admin, body: {} })).status)
    await change(id, { reply: '' })
    expect((await page()).text).not.toContain('Balasan penjual')
    await change(id, { hidden: true })
    const hidden = (await page()).text
    expect(hidden).not.toContain('Kurang')
    expect(hidden).not.toContain('Ulasan pembeli')
    expect([(await list('?tab=hidden')).total, (await list('?tab=shown')).total, (await list('?rating=1')).total, (await list('?rating=2')).total, (await list('?product=999')).total]).toEqual([1, 0, 1, 0, 0])
    expect((await change(999, { hidden: true })).status).toBe(404)
  })

  it('starts a new review hidden after the buyer deleted a hidden one, until the creator shows it (TC-64)', async () => {
    const [budi, ani] = [await buyer('budi@example.com'), await buyer('ani@example.com')], other = await add('Lain')
    await buyer('budi@example.com', other.code)
    await write(ani.cookie, { rating: 4, body: 'Ulasan Ani' })
    await write(budi.cookie, { rating: 1, body: 'Kata kasar', name: 'Budi' })
    await change((await list()).items[0]!.id, { hidden: true, reply: 'Balasan lama' })
    // Twice: deleting the new one, still hidden, does not help either.
    for (const again of ['Tulis lagi', 'Sekali lagi']) {
      expect(await (await remove(budi.cookie)).json()).toEqual({ ok: true })
      expect(await sqlOf((sql) => JSON.stringify(sql.exec('SELECT * FROM kios_reviews').toArray()))).not.toMatch(/Kata kasar|Balasan lama|Tulis lagi|budi@/)
      const written = await write(budi.cookie, { rating: 2, body: again, name: 'Budi' })
      expect([written.status, await written.json()]).toEqual([200, { ok: true }]) // the buyer is not told
      expect((await list()).items[0]).toMatchObject({ body: again, hidden: true, reply: '' })
      expect(await totals()).toEqual([1, 4])
      expect((await page()).text).not.toContain(again)
    }
    // Only this product and this buyer.
    await write(budi.cookie, { rating: 5, body: 'Bagus' }, other.code)
    expect((await page(`/p/${other.code}`)).text).toContain('Bagus')
    // Shown by the creator, it is a normal review again, also after it is deleted and written anew.
    await change((await list(`?product=${product.id}`)).items[0]!.id, { hidden: false })
    expect(await totals()).toEqual([2, 6])
    await remove(budi.cookie)
    await write(budi.cookie, { rating: 5, body: 'Baru' })
    expect(await totals()).toEqual([2, 9])
    expect((await page()).text).toContain('Baru')
  })

  it('shows the 10 newest, the rest in pages of 20, and nothing when turned off (TC-42)', async () => {
    const budi = await buyer('budi@example.com')
    await seed(10)
    expect((await page()).text).not.toContain('Lihat semua ulasan')
    await sqlOf((sql) => sql.exec('DELETE FROM kios_reviews; UPDATE kios_products SET review_count = 0, review_sum = 0'))
    await seed(45)
    forgetStorefront()
    const range = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => from - i)
    const front = (await page()).text
    expect(shownIn(front)).toEqual(range(45, 36))
    expect(front).toContain(`href="/p/${product.code}/ulasan"`)
    const seen: number[][] = []
    let path: string | undefined = `/p/${product.code}/ulasan`
    while (path) {
      const { status, text } = await page(path)
      expect(status).toBe(200)
      expect(text).toContain('<meta name="robots" content="noindex"/>')
      seen.push(shownIn(text))
      path = /href="([^"]*\?sebelum=\d+)"/.exec(text)?.[1]
    }
    expect(seen).toEqual([range(45, 26), range(25, 6), range(5, 1)])

    // A copy starts without reviews.
    const copy = await (await call(`/api/admin/kios/blok/${product.blockId}/aksi`, { method: 'POST', cookie: admin, body: { kind: 'duplicate' } })).json<Block>()
    expect(await sqlOf((sql) => sql.exec('SELECT review_count, review_sum, show_reviews FROM kios_products WHERE id = ?', copy.productId).one())).toEqual({ review_count: 0, review_sum: 0, show_reviews: 1 })
    await call(`/api/admin/kios/blok/${copy.id}`, { method: 'DELETE', cookie: admin })

    const save = (showReviews: boolean) => call(`/api/admin/kios/produk/${product.id}`, { method: 'PUT', cookie: admin, body: { ...body('E-Book'), showReviews } })
    expect((await save(false)).status).toBe(200)
    for (const p of ['/', `/p/${product.code}`]) expect((await page(p)).text, p).not.toMatch(/dari 5 bintang|isi-\d/)
    expect((await page(`/p/${product.code}/ulasan`)).status).toBe(404)
    expect((await get('/member', budi.cookie)).text).not.toContain('Beri Ulasan')
    expect((await write(budi.cookie, { rating: 5 })).status).toBe(404)
    await save(true)
    expect(shownIn((await page()).text)).toHaveLength(10)
    expect((await get('/member', budi.cookie)).text).toContain('Beri Ulasan')
  })
})
