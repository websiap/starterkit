import { env, exports } from 'cloudflare:workers'
import { env as testEnv, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Editor } from './contract'
import { MESSAGES } from './contract'
import { DEFAULT_BUTTON, PRODUCT_MESSAGES, type Product } from './product'
import { forgetStorefront } from './public-cache'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

// Phase 3: digital products. TC-05 (duplicate, soft delete), TC-06 (rules), TC-07 (404 when hidden, deleted, out of window).
let admin = ''
let home = 0
beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
})

type Saved = Product & { blockId: number; pageId: number }
const editor = async () => (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()
const html = async (path: string) => { forgetStorefront(); const r = await call(path, { headers: { 'Content-Type': 'text/html' } }); return { status: r.status, text: await r.text() } }
const LINK = { kind: 'link', name: 'Unduh e-book', url: 'https://drive.google.com/file/d/abc' }
const product = (changes: Record<string, unknown> = {}) => ({ title: 'E-Book Resep Hemat', description: '40 resep harian.\nLengkap.', priceType: 'fixed', price: 49000, files: [LINK], ...changes })
const add = (changes: Record<string, unknown> = {}, pageId = home) => call('/api/admin/kios/produk', { method: 'POST', cookie: admin, body: { pageId, ...product(changes) } })
async function added(changes: Record<string, unknown> = {}) {
  const r = await add(changes)
  expect(r.status, await r.clone().text()).toBe(201)
  return (await r.json<{ product: Product; block: { id: number } }>())
}
const refused = async (changes: Record<string, unknown>) => { const r = await add(changes); expect(r.status).toBe(422); return (await r.json<{ error: string }>()).error }
const action = (blockId: number, body: unknown) => call(`/api/admin/kios/blok/${blockId}/aksi`, { method: 'POST', cookie: admin, body })

function uploadFile(size: number, name = 'ebook.pdf', cookie = admin) {
  const form = new FormData()
  form.append('file', new File([new Uint8Array(size)], name, { type: 'application/pdf' }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/admin/kios/file`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}

describe('digital products', () => {
  it('reads choices without empty or repeated lines, and leaves a free text question as it was (TC-66)', async () => {
    const { product, block } = await added({ questions: [{ label: 'Tingkat', required: true, choices: [' Pemula ', '', 'Mahir\t sekali', 'Pemula'] }, { label: 'Bebas', required: false, choices: null }] })
    const questions = [{ label: 'Tingkat', required: true, choices: ['Pemula', 'Mahir sekali'] }, { label: 'Bebas', required: false }]
    expect(product.questions).toEqual(questions)
    const copy = await (await action(block.id, { kind: 'duplicate' })).json<{ productId: number }>()
    expect((await (await call(`/api/admin/kios/produk/${copy.productId}`, { cookie: admin })).json<Saved>()).questions).toEqual(questions)
  })

  it('adds a product with its block, reads it back, and shows it on the storefront and its page', async () => {
    const { product, block } = await added({ comparePrice: 99000, stock: 5, layout: 'besar', questions: [{ label: 'Jenis usaha', required: true }], askPhone: 'on' })
    expect(product.code).toMatch(/^[a-z0-9]{12}$/)
    expect(product).toMatchObject({ buttonLabel: DEFAULT_BUTTON, askName: 'required', askPhone: 'on', stock: 5, layout: 'besar', deleted: false })
    const read = await (await call(`/api/admin/kios/produk/${product.id}`, { cookie: admin })).json<Saved>()
    expect(read).toMatchObject({ title: 'E-Book Resep Hemat', blockId: block.id, pageId: home, files: [LINK] })
    const e = await editor()
    expect(e.blocks.find((b) => b.id === block.id)).toMatchObject({ type: 'product', productId: product.id })
    expect(e.products[product.id]).toEqual({ title: 'E-Book Resep Hemat', code: product.code, price: 'Rp49.000', unfinished: false })

    const store = await html('/')
    expect(store.text).toContain(`href="/p/${product.code}"`)
    expect(store.text).toContain('k-product k-product-besar')
    expect(store.text).toContain('Rp49.000<s>Rp99.000</s>')
    expect(store.text).toContain('id="k-search"')
    const page = await html(`/p/${product.code}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('<h1>E-Book Resep Hemat</h1>')
    expect(page.text).toContain('Sisa 5')
    expect(page.text).toContain('<p>40 resep harian.<br>\nLengkap.</p>')
    // Files and links are for buyers only: never on a public page.
    expect(store.text + page.text).not.toContain('drive.google.com')
  })

  it('plays a video on the product page, and keeps the image on the card (TC-69)', async () => {
    const imageKey = 'm-' + 'ab'.repeat(16) + '.webp'
    const { product, block } = await added({ imageKey, videoUrl: ' https://youtu.be/dQw4w9WgXcQ?si=abc ' })
    expect(product.videoUrl).toBe('https://youtu.be/dQw4w9WgXcQ?si=abc')
    const page = await call(`/p/${product.code}`), text = await page.text()
    expect(text).toMatch(new RegExp(`<img src="/media/${imageKey}"[^>]*/><div class="k-video"><iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"`))
    expect(page.headers.get('Content-Security-Policy')).toMatch(/frame-src [^;]*https:\/\/www\.youtube-nocookie\.com/)
    for (const path of ['/', `/p/${product.code}/checkout`]) { const other = (await html(path)).text; expect(other).toContain(imageKey); expect(other).not.toContain('<iframe') }
    const copy = await (await action(block.id, { kind: 'duplicate' })).json<{ productId: number }>()
    expect((await (await call(`/api/admin/kios/produk/${copy.productId}`, { cookie: admin })).json<Saved>()).videoUrl).toBe(product.videoUrl)
    const save = async (videoUrl: string) => expect((await call(`/api/admin/kios/produk/${product.id}`, { method: 'PUT', cookie: admin, body: { ...product, videoUrl } })).status).toBe(200)
    await save('https://www.tiktok.com/@kios.rina/video/7301234567890123456')
    expect((await html(`/p/${product.code}`)).text).toContain('<div class="k-video k-tiktok"><iframe src="https://www.tiktok.com/embed/v2/7301234567890123456"')
    await save('')
    expect((await html(`/p/${product.code}`)).text).not.toContain('<iframe')
    for (const videoUrl of ['https://vimeo.com/1', 'youtube', 'javascript:alert(1)', 'https://youtube.com/watch?v=x"><script>']) expect(await refused({ videoUrl }), videoUrl).toBe(MESSAGES.video)
  })

  it('shows free, pay-what-you-want, sold out, and grid products', async () => {
    await added({ title: 'Gratis', price: 0, layout: 'grid' })
    await added({ title: 'Seikhlasnya', priceType: 'pwyw', minPrice: 10000, suggestedPrice: 25000, layout: 'grid' })
    const { product } = await added({ title: 'Habis', stock: 0, layout: 'ringkas' })
    const store = await html('/')
    expect(store.text).toContain('Gratis')
    expect(store.text).toContain('Bayar sesukamu, mulai Rp10.000')
    // Two grid products in a row share one grid.
    expect(store.text.match(/class="k-grid"/g)).toHaveLength(1)
    expect(store.text).toContain('k-button k-ringkas')
    expect((await html(`/p/${product.code}`)).text).toContain('Stok habis')
  })

  it('refuses each broken rule with its message (TC-06)', async () => {
    expect(await refused({ title: ' ' })).toBe(PRODUCT_MESSAGES.title)
    expect(await refused({ title: 'x'.repeat(101) })).toBe(PRODUCT_MESSAGES.titleTooLong)
    expect(await refused({ files: [] })).toBe(PRODUCT_MESSAGES.files)
    expect(await refused({ files: Array(11).fill(LINK) })).toBe(PRODUCT_MESSAGES.tooManyFiles)
    expect(await refused({ files: [{ kind: 'link', name: 'x', url: 'drive.google.com/x' }] })).toBe(PRODUCT_MESSAGES.url)
    expect(await refused({ files: [{ kind: 'upload', name: 'x', key: 'd-' + 'ab'.repeat(16), size: 10 }] })).toBe(PRODUCT_MESSAGES.fileMissing)
    expect(await refused({ files: [{ kind: 'upload', name: 'x', key: '../secret', size: 10 }] })).toBe(PRODUCT_MESSAGES.fileMissing)
    for (const price of [1, 999, -1, 1.5, 'abc']) expect(await refused({ price }), String(price)).toBe(PRODUCT_MESSAGES.price)
    expect(await refused({ price: 49000, comparePrice: 49000 })).toBe(PRODUCT_MESSAGES.compare)
    expect(await refused({ price: 49000, comparePrice: 1000 })).toBe(PRODUCT_MESSAGES.compare)
    expect(await refused({ priceType: 'pwyw', minPrice: 10000, suggestedPrice: 5000 })).toBe(PRODUCT_MESSAGES.suggested)
    expect(await refused({ priceType: 'lelang' })).toBe(PRODUCT_MESSAGES.type)
    expect(await refused({ stock: -1 })).toBe(PRODUCT_MESSAGES.stock)
    expect(await refused({ maxPerOrder: 0 })).toBe(PRODUCT_MESSAGES.maxPerOrder)
    expect(await refused({ layout: 'carousel' })).toBe(PRODUCT_MESSAGES.layout)
    expect(await refused({ askName: 'maybe' })).toBe(PRODUCT_MESSAGES.ask)
    expect(await refused({ questions: Array(6).fill({ label: 'x' }) })).toBe(PRODUCT_MESSAGES.questions)
    expect(await refused({ questions: [{ label: '' }] })).toBe(PRODUCT_MESSAGES.question)
    for (const choices of [[], [' ', '']]) expect(await refused({ questions: [{ label: 'x', choices }] })).toBe(PRODUCT_MESSAGES.choices)
    for (const choices of [Array.from({ length: 31 }, (_, i) => `${i}`), ['x'.repeat(101)]]) expect(await refused({ questions: [{ label: 'x', choices }] })).toBe(PRODUCT_MESSAGES.tooManyChoices)
    expect(await refused({ imageKey: 'd-' + 'ab'.repeat(16) })).toBe(PRODUCT_MESSAGES.image)
    // Accepted edges: free, Rp1.000, and pay-what-you-want from 0.
    for (const changes of [{ price: 0 }, { price: 1000 }, { priceType: 'pwyw', minPrice: 0 }]) expect((await add(changes)).status).toBe(201)
    expect((await add({}, 999)).status).toBe(404)
  })

  it('stores uploaded files up to 25 MB, privately, with their size from R2', async () => {
    const response = await uploadFile(1000)
    expect(response.status).toBe(201)
    const file = await response.json<{ key: string; name: string; size: number }>()
    expect(file).toEqual({ key: expect.stringMatching(/^d-[0-9a-f]{32}$/), name: 'ebook.pdf', size: 1000 })
    // /media never serves a digital file.
    expect((await call(`/media/${file.key}`)).status).toBe(404)
    // The size sent by the browser is not trusted.
    const { product } = await added({ files: [{ kind: 'upload', key: file.key, name: 'E-book', size: 1 }] })
    expect(product.files).toEqual([{ kind: 'upload', key: file.key, name: 'E-book', size: 1000 }])
    const big = await uploadFile(25 * 1024 * 1024 + 1)
    expect(big.status).toBe(413)
    expect((await big.json<{ error: string }>()).error).toBe(PRODUCT_MESSAGES.fileTooLarge)
    expect((await uploadFile(0)).status).toBe(422)
  })

  it('updates a product and its window, and deletes files and images it no longer uses', async () => {
    const file = await (await uploadFile(10)).json<{ key: string }>()
    await env.FILES.put('m-' + 'cd'.repeat(16) + '.webp', new Uint8Array([1]))
    const { product } = await added({ imageKey: 'm-' + 'cd'.repeat(16) + '.webp', files: [{ kind: 'upload', key: file.key, name: 'a', size: 10 }] })
    const put = (body: unknown) => call(`/api/admin/kios/produk/${product.id}`, { method: 'PUT', cookie: admin, body })
    const saved = await put({ ...product, title: 'Baru', imageKey: '', files: [LINK], showFrom: 1000, showUntil: 2000 })
    expect(saved.status).toBe(200)
    expect(await saved.json<Product>()).toMatchObject({ title: 'Baru', imageKey: '', files: [LINK], showFrom: 1000, showUntil: 2000 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await env.FILES.head(file.key)).toBeNull()
    expect(await env.FILES.head('m-' + 'cd'.repeat(16) + '.webp')).toBeNull()
    expect((await put({ ...product, showFrom: 2000, showUntil: 1000 })).status).toBe(422)
    expect((await put({ ...product, title: '' })).status).toBe(422)
    expect((await call('/api/admin/kios/produk/999', { method: 'PUT', cookie: admin, body: { ...product, files: [LINK] } })).status).toBe(404)
    expect((await call('/api/admin/kios/produk/999', { cookie: admin })).status).toBe(404)
  })

  it('duplicating a product block makes a separate product; deleting keeps the product for its orders (TC-05)', async () => {
    const file = await (await uploadFile(10)).json<{ key: string }>()
    const { product, block } = await added({ files: [{ kind: 'upload', key: file.key, name: 'a', size: 10 }, LINK] })
    const copy = await (await action(block.id, { kind: 'duplicate' })).json<{ id: number; productId: number; position: number }>()
    expect(copy.productId).not.toBe(product.id)
    const twin = await (await call(`/api/admin/kios/produk/${copy.productId}`, { cookie: admin })).json<Saved>()
    expect(twin.code).not.toBe(product.code)
    expect(twin).toMatchObject({ title: 'E-Book Resep Hemat (salinan)', price: 49000, blockId: copy.id })
    expect(twin.files).toEqual(product.files)
    // Changing the copy leaves the original alone.
    await call(`/api/admin/kios/produk/${twin.id}`, { method: 'PUT', cookie: admin, body: { ...twin, price: 10000 } })
    expect((await (await call(`/api/admin/kios/produk/${product.id}`, { cookie: admin })).json<Saved>()).price).toBe(49000)

    // Deleting the original's block: its product is gone from the shop, the shared file stays for the copy.
    expect((await call(`/api/admin/kios/blok/${block.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`/api/admin/kios/produk/${product.id}`, { cookie: admin })).status).toBe(404)
    expect((await html(`/p/${product.code}`)).status).toBe(404)
    expect((await editor()).products[product.id]).toBeUndefined()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await env.FILES.head(file.key)).not.toBeNull()
    // The product row stays (deleted softly), for its orders and buyers' access (phase 4 and 5).
    const kept = await runInDurableObject(testEnv.DB.get(testEnv.DB.idFromName('main')), (_, state) =>
      state.storage.sql.exec<{ deleted_at: number | null; files: number }>('SELECT deleted_at, (SELECT count(*) FROM kios_product_files WHERE product_id = p.id) AS files FROM kios_products p WHERE id = ?', product.id).one())
    expect(kept.deleted_at).toEqual(expect.any(Number))
    expect(kept.files).toBe(2)
  })

  it('answers 404 for a hidden, deleted, or out-of-window product, and on a hidden page (TC-07)', async () => {
    const { product, block } = await added()
    expect((await html(`/p/${product.code}`)).status).toBe(200)
    await action(block.id, { kind: 'toggle', field: 'visible' })
    expect((await html(`/p/${product.code}`)).status).toBe(404)
    await action(block.id, { kind: 'toggle', field: 'visible' })
    const put = (changes: object) => call(`/api/admin/kios/produk/${product.id}`, { method: 'PUT', cookie: admin, body: { ...product, ...changes } })
    await put({ showFrom: Date.now() + 3_600_000, showUntil: null })
    expect((await html(`/p/${product.code}`)).status).toBe(404)
    expect((await html('/')).text).not.toContain(product.code)
    await put({ showFrom: null, showUntil: Date.now() - 1000 })
    expect((await html(`/p/${product.code}`)).status).toBe(404)
    await put({ showFrom: null, showUntil: null })
    expect((await html(`/p/${product.code}`)).status).toBe(200)

    // A product on a hidden page.
    const page = await (await call('/api/admin/kios/halaman', { method: 'POST', cookie: admin, body: { title: 'Kelas' } })).json<{ id: number }>()
    await action(block.id, { kind: 'move', pageId: page.id })
    expect((await html(`/p/${product.code}`)).status).toBe(200)
    await call(`/api/admin/kios/halaman/${page.id}`, { method: 'PATCH', cookie: admin, body: { visible: false } })
    expect((await html(`/p/${product.code}`)).status).toBe(404)
    // Deleting the page deletes its products softly.
    await call(`/api/admin/kios/halaman/${page.id}`, { method: 'DELETE', cookie: admin })
    expect((await call(`/api/admin/kios/produk/${product.id}`, { cookie: admin })).status).toBe(404)
    // Unknown and malformed codes.
    expect((await html('/p/zzzzzzzzzzzz')).status).toBe(404)
    expect((await html('/p/BAD')).status).toBe(404)
  })

  it('is for admins only (TC-20)', async () => {
    const member = await accountSession(admin, 'anggota')
    expect((await call('/api/admin/kios/produk', { method: 'POST', cookie: member, body: { pageId: home, ...product() } })).status).toBe(403)
    expect((await call('/api/admin/kios/produk/1', { cookie: '' })).status).toBe(401)
    expect((await uploadFile(10, 'x.pdf', member)).status).toBe(403)
  })
})
