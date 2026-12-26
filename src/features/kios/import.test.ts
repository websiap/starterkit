import { env, runInDurableObject } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LYNK_MESSAGES } from './lynk'
import { IMPORT_REASONS, mapBlock, type ImportItem } from './lynk-map'
import type { Block, Editor } from './contract'
import { parseProduct, type Product } from './product'
import type { Imported } from './products'
import { forgetStorefront } from './public-cache'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Phase 14: import from lynk.id. TC-48 (list), TC-49 (mapping), TC-50 (hidden until complete), TC-51 (errors, twice),
// TC-52 (the key), TC-53 (images). lynk.id is played by a mock of `fetch`, with the shapes and examples of
// https://api.lynk.id/openapi.yaml; no real key or account is used.
const KEY = 'lynk_sk_rahasia123', IMAGE = 'https://w-lynk.b-cdn.net/lynk.id/produk.png'
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 0, 0, 0, 0])
const wrap = (data: unknown) => Response.json({ request_id: 'API_CALL_1', status: 'success', code: 'OK', message: 'Found.', data })
const refuse = (status: number, code: string, headers?: HeadersInit) => Response.json({ request_id: 'API_CALL_1', status: 'error', code, message: 'No.', data: null }, { status, headers })

const item = (block_id: string, changes: Record<string, unknown> = {}) => ({
  block_id, type: 'digital', name: `Produk ${block_id}`, price: 50000, original_price: null, price_type: 'fixed', min_price: null, suggested_price: null, currency: 'IDR',
  image_url: null, has_variants: false, has_required_addon: false, requires_shipping: false, checkout_mode: 'link', checkout_url: `https://lynk.id/toko/${block_id}/checkout`, ...changes,
})
const detail = (block_id: string, changes: Record<string, unknown> = {}) => ({
  ...item(block_id), description: '', description_text: '', variants: { groups: [], items: [] }, addons: [], questions: [],
  quantity: { is_unlimited: true, in_stock: true, limit_per_checkout: 0 }, buyer_fields: { name: { required: true }, phone: { required: false } }, ...changes,
})
/** The detail example of the official documentation. */
const EXAMPLE = detail('e11Ne5N', {
  name: 'Judul disini digital product flexible', price: null, price_type: 'pay_as_you_wish', min_price: 10000, suggested_price: 1000,
  image_url: 'https://w-lynk.b-cdn.net/lynk.id/draft-products/20-06-2023/1687239093762_2003321.svg',
  addons: [{ id: '64913a6bb3896e13b20a0b3d-4029-49362', name: 'add on', price: 1000 }, { id: '64913a6bb3896e13b20a0b3e-7274-49363', name: 'add on 2', price: 10000 }],
  questions: [{ key: 'Question1', title: 'Question1', type: 'short_answer', required: false, choices: [], is_other: false }, { key: 'Question2', title: 'Question2', type: 'multiple_choice', required: false, choices: ['aaa', 'bbb'], is_other: true }],
  quantity: { is_unlimited: false, in_stock: false, limit_per_checkout: 0 },
})

let sent: { url: string; headers: Headers }[] = []
let api: (path: string, query: URLSearchParams) => Response = () => refuse(404, 'BLOCK_NOT_FOUND')
let images: (url: string) => Response = () => new Response(PNG)
/** Everything written to the log, to look for the key in. */
let log = ''
let admin = '', home = 0
beforeEach(async () => {
  forgetStorefront()
  sent = []; log = ''; images = () => new Response(PNG)
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input))
    sent.push({ url: url.href, headers: new Headers(init?.headers) })
    return url.host === 'api.lynk.id' ? api(url.pathname, url.searchParams) : images(url.href)
  })
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...args) => { log += args.map(String).join(' ') + '\n' })
  admin = (await bootstrapAdmin()).cookie
  home = (await editor()).pages[0].id
})
afterEach(() => { vi.restoreAllMocks() })

/** Images stored; R2 is not emptied between tests, so tests compare with what was there. */
const stored = async () => (await env.FILES.list({ prefix: 'm-' })).objects.length
const editor = async () => (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()
const post = (path: string, body: unknown, cookie = admin) => call(`/api/admin/kios/${path}`, { method: 'POST', cookie, body })
const list = async () => { const r = await post('impor/daftar', { key: KEY }); expect(r.status, await r.clone().text()).toBe(200); return r.json<{ items: ImportItem[]; complete: boolean }>() }
const bring = (id: string, pageId = home) => post('impor/produk', { key: KEY, id, pageId })
const read = async (id: number) => (await call(`/api/admin/kios/produk/${id}`, { cookie: admin })).json<Product & { blockId: number }>()
/** Imports the block `api` answers with, and reads the product. */
async function imported(block: Record<string, unknown>) {
  api = () => wrap(block)
  const r = await bring(String(block.block_id))
  expect(r.status, await r.clone().text()).toBe(201)
  return read((await r.json<Imported>()).productId)
}
const noted = (p: Product, text: string) => p.importNotes?.some((n) => n.includes(text))

describe('import from lynk.id', () => {
  it('lists every page, also after a short or empty one, with reasons and what was imported (TC-48)', async () => {
    const pages: Record<string, { items: unknown[]; next_cursor: string | null }> = {
      '': { items: [item('a'), item('s', { type: 'support', price: 100 }), item('v', { has_variants: true })], next_cursor: 'c1=' },
      'c1=': { items: [], next_cursor: 'c2' },
      'c2': { items: [item('b', { price: 0 }), item('k', { type: 'course' }), item('r', { price: 500 }), item('t', { price: 200_000_000 }), item('w', { price: null, price_type: 'pay_as_you_wish', min_price: 5000 }), item('../x')], next_cursor: null },
    }
    api = (path, query) => (path === '/v1/blocks' ? wrap(pages[query.get('cursor') ?? '']) : wrap(detail('a')))
    expect((await bring('a')).status).toBe(201)
    const { items, complete } = await list()
    expect(complete).toBe(true)
    expect(items.map((i) => [i.id, i.price, i.reason, i.imported])).toEqual([
      ['a', 'Rp50.000', null, true], ['s', '', IMPORT_REASONS.type, false], ['v', '', IMPORT_REASONS.variants, false], ['b', 'Gratis', null, false],
      ['k', '', IMPORT_REASONS.type, false], ['r', '', IMPORT_REASONS.low, false], ['t', '', IMPORT_REASONS.high, false], ['w', 'Bayar sesukamu, mulai Rp5.000', null, false],
    ])
    // Deleting the copy makes it available again.
    const block = (await editor()).blocks.find((b) => b.productId !== null)!
    await call(`/api/admin/kios/blok/${block.id}`, { method: 'DELETE', cookie: admin })
    expect((await list()).items[0]!.imported).toBe(false)
    expect((await bring('a')).status).toBe(201)
    // A cursor that repeats ends the list, and says that it is not complete.
    api = () => wrap({ items: [item('a')], next_cursor: 'same' })
    expect(await list()).toMatchObject({ items: [{ id: 'a' }], complete: false })
  })

  it('maps the documentation\'s example (TC-49)', async () => {
    images = () => new Response('<svg/>')
    const p = await imported(EXAMPLE)
    expect(p).toMatchObject({
      title: 'Judul disini digital product flexible', priceType: 'pwyw', minPrice: 10000, suggestedPrice: 10000, stock: 0, maxPerOrder: null, imageKey: '', files: [],
      askName: 'required', askPhone: 'off', addonRequired: false, questions: [{ label: 'Question1', required: false }, { label: 'Question2', required: false, choices: ['aaa', 'bbb'] }],
    })
    expect(p.addons.map((a) => [a.name, a.price, a.files])).toEqual([['add on', 1000, []], ['add on 2', 10000, []]])
    for (const note of ['file atau link produk', 'file atau link add-on', 'pertanyaan "Question2" juga menerima jawaban lain', 'Isi jumlah stok', 'bukan JPG, PNG, WebP, atau GIF']) expect(noted(p, note), note).toBe(true)
  })

  it('keeps the choices of a question, without a note unless something is lost (TC-67)', async () => {
    const ask = (changes: Record<string, unknown>) => {
      const mapped = mapBlock(detail('q', { questions: [{ key: 'q1', title: 'Tingkat', type: 'multiple_choice', required: true, choices: ['Pemula', 'Mahir'], is_other: false, ...changes }] }))
      if (!mapped.ok) throw new Error(mapped.error)
      expect(parseProduct({ ...mapped.product, files: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/f' }] })).toMatchObject({ ok: true })
      return { question: mapped.product.questions[0]!, notes: mapped.notes.filter((n) => n.includes('Tingkat')) }
    }
    expect(ask({})).toEqual({ question: { label: 'Tingkat', required: true, choices: ['Pemula', 'Mahir'] }, notes: [] })
    expect(ask({ is_other: true }).notes[0]).toContain('jawaban lain yang diketik pembeli')
    const many = ask({ choices: ['x'.repeat(150), ...Array.from({ length: 40 }, (_, i) => `Pilihan ${i}`)] })
    expect(many.question.choices).toHaveLength(30)
    expect(many.notes[0]).toContain('tidak disalin utuh')
    // Nothing readable to choose from: free text.
    const none = ask({ choices: [null, { a: 1 }, ' '] })
    expect(none.question).toEqual({ label: 'Tingkat', required: true })
    expect(none.notes[0]).toContain('isian bebas')
  })

  it('keeps formatting, prices, limits, and the image (TC-49)', async () => {
    const p = await imported(detail('d1', {
      price: 49000, original_price: 99000, image_url: IMAGE, has_required_addon: true, addons: [{ id: 'x', name: 'Bonus', price: 0 }],
      description: '<p onclick="x()">Isi <b>tebal</b> &amp; rapi</p><img src="https://w-lynk.b-cdn.net/a.jpg"><script>alert(1)</script>',
      quantity: { is_unlimited: true, in_stock: true, limit_per_checkout: 3 }, buyer_fields: { name: { required: false }, phone: { required: true } },
    }))
    expect(p).toMatchObject({ priceType: 'fixed', price: 49000, comparePrice: 99000, stock: null, maxPerOrder: 3, addonRequired: true, askName: 'on', askPhone: 'required' })
    expect(p.description).toContain('<p>Isi <strong>tebal</strong> &amp; rapi</p>')
    expect(p.description).not.toMatch(/onclick|script|alert/)
    expect(noted(p, '1 gambar di dalam deskripsi')).toBe(true)
    expect(noted(p, 'harga saat diimpor')).toBe(true)
    expect((await env.FILES.get(p.imageKey))?.size).toBe(PNG.length)
    // Without tags, line breaks stay and references are not escaped twice.
    expect((await imported(detail('d2', { description: 'Baris &amp; satu\nbaris dua' }))).description).toBe('Baris &amp; satu<br>\nbaris dua')
  })

  it('notes what is cut or left out, and always gives values the form accepts (TC-49)', async () => {
    const many = (n: number, one: (i: number) => unknown) => Array.from({ length: n }, (_, i) => one(i))
    const block = detail('big', {
      name: 'J'.repeat(150), description: `<p>${'panjang &lt; '.repeat(12_000)}</p>`, has_required_addon: true,
      addons: [{ id: '1', name: 'Murah', price: 500 }, { id: '2', name: null, price: 5000 }, ...many(12, (i) => ({ id: `a${i}`, name: `Add-on ${i}`, price: 1000 }))],
      questions: many(7, (i) => ({ key: `q${i}`, title: `Tanya ${i}`, type: 'short_answer', required: true, choices: [] })), quantity: { is_unlimited: true, in_stock: true, limit_per_checkout: 500 },
    })
    const p = await imported(block)
    expect(p.title).toHaveLength(100)
    expect(p.addons).toHaveLength(10)
    expect(p.questions).toHaveLength(5)
    expect(p.maxPerOrder).toBe(100)
    expect(p.description.length).toBeLessThanOrEqual(100_000)
    expect(p.description).toContain('panjang &lt; panjang')
    for (const note of ['Judul dipotong', '"Murah (Rp500)"', '"Add-on 11 (Rp1.000)"', '"Tanya 5", "Tanya 6"', 'Di lynk.id: 500', 'Deskripsi terlalu panjang']) expect(noted(p, note), note).toBe(true)
    const file = [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/f' }]
    expect(parseProduct({ ...p, files: file })).toMatchObject({ ok: true })
    // Answers with missing or strange fields never make an invalid product.
    for (const odd of [{ quantity: null, buyer_fields: null, addons: null, questions: [null, {}] }, { original_price: 10 }, { price_type: 'pay_as_you_wish', min_price: null, suggested_price: 900_000_000 }, { has_required_addon: true }]) {
      const mapped = mapBlock(detail('o', odd))
      expect(mapped.ok && parseProduct({ ...mapped.product, imageKey: '', files: file }), JSON.stringify(odd)).toMatchObject({ ok: true })
    }
    expect(mapBlock(detail('o', { type: 'course' }))).toEqual({ ok: false, error: IMPORT_REASONS.type })
    expect(mapBlock(detail('o', { price: '50000' }))).toEqual({ ok: false, error: IMPORT_REASONS.price })
  })

  it('stays hidden until it has a file, and then sells (TC-50)', async () => {
    const p = await imported(detail('d1'))
    const found = async () => { forgetStorefront(); return (await call(`/p/${p.code}`)).status }
    const show = () => post(`blok/${p.blockId}/aksi`, { kind: 'toggle', field: 'visible' })
    expect(await found()).toBe(404)
    expect((await editor()).products[p.id]!.unfinished).toBe(true)
    let r = await show()
    expect([r.status, (await r.json<{ error: string }>()).error]).toEqual([422, 'Tambahkan minimal satu file atau link sebelum menampilkan produk ini.'])
    // Neither can a copy of it.
    const copy = await (await post(`blok/${p.blockId}/aksi`, { kind: 'duplicate' })).json<Block>()
    expect((await post(`blok/${copy.id}/aksi`, { kind: 'toggle', field: 'visible' })).status).toBe(422)
    expect(await found()).toBe(404)

    const saved = await call(`/api/admin/kios/produk/${p.id}`, { method: 'PUT', cookie: admin, body: { ...p, files: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/f' }] } })
    expect((await saved.json<Product>()).importNotes).toBeNull()
    expect((await editor()).products[p.id]!.unfinished).toBe(false)
    r = await show()
    expect(r.status).toBe(200)
    expect(await found()).toBe(200)
    // Imported once: also after it was finished.
    expect(await (await bring('d1')).json<Imported>()).toMatchObject({ productId: p.id, notes: null })
  })

  it('gives each lynk.id error its message, and goes on after a product that fails (TC-51)', async () => {
    const cases: [() => Response, number, Record<string, unknown>][] = [
      [() => refuse(401, 'INVALID_API_KEY'), 422, { error: LYNK_MESSAGES.keyInvalid, stop: true }],
      [() => refuse(401, 'API_KEY_EXPIRED'), 422, { error: LYNK_MESSAGES.keyExpired, stop: true }],
      [() => refuse(403, 'API_ACCESS_DISABLED'), 422, { error: LYNK_MESSAGES.disabled, stop: true }],
      [() => refuse(404, 'BLOCK_NOT_FOUND'), 404, { error: LYNK_MESSAGES.missing }],
      [() => refuse(429, 'RATE_LIMITED', { 'Retry-After': '12' }), 429, { error: LYNK_MESSAGES.limited, retryAfter: 12 }],
      [() => refuse(429, 'RATE_LIMITED'), 429, { error: LYNK_MESSAGES.limited, retryAfter: 60 }],
      [() => refuse(503, 'LYNK_UNAVAILABLE'), 502, { error: LYNK_MESSAGES.down }],
      [() => new Response('<html>', { status: 200 }), 502, { error: LYNK_MESSAGES.down }],
      [() => Response.redirect('https://jahat.example/v1/blocks', 302), 502, { error: LYNK_MESSAGES.down }],
      [() => { throw new Error('network') }, 502, { error: LYNK_MESSAGES.down }],
    ]
    for (const [answer, status, body] of cases) {
      api = answer
      for (const r of [await bring('a'), await post('impor/daftar', { key: KEY })]) expect([r.status, await r.json()]).toEqual([status, body])
    }
    expect(sent.every((s) => new URL(s.url).host === 'api.lynk.id')).toBe(true)
    const wrong = await post('impor/daftar', { key: 'kunci' })
    expect([wrong.status, (await wrong.json<{ error: string }>()).error]).toEqual([422, LYNK_MESSAGES.keyFormat])

    // b fails, a and c arrive; the page that does not exist gets nothing, and its image is not kept.
    api = (path) => (path.endsWith('/b') ? refuse(503, 'LYNK_UNAVAILABLE') : wrap(detail(path.split('/').pop()!, { image_url: IMAGE })))
    expect((await bring('a', 999)).status).toBe(404)
    expect([(await bring('a')).status, (await bring('b')).status, (await bring('c')).status]).toEqual([201, 502, 201])
    expect(Object.values((await editor()).products).map((p) => p.title)).toEqual(['Produk a', 'Produk c'])
  })

  it('makes one product when the same one is imported twice, also at the same moment (TC-51)', async () => {
    api = () => wrap(detail('a', { image_url: IMAGE }))
    const before = await stored()
    const answers = await Promise.all([bring('a'), bring('a')])
    const ids = await Promise.all(answers.map(async (r) => (await r.json<Imported>()).productId))
    expect(ids[0]).toBe(ids[1])
    expect((await bring('a')).status).toBe(200)
    expect(Object.keys((await editor()).products)).toHaveLength(1)
    // The second download of the image is removed again.
    await vi.waitFor(async () => expect(await stored()).toBe(before + 1))
  })

  it('keeps the key out of tables, answers, and the log, and away from the image\'s host (TC-52)', async () => {
    api = (path) => (path === '/v1/blocks' ? wrap({ items: [item('a')], next_cursor: null }) : path.endsWith('/x') ? refuse(401, 'INVALID_API_KEY') : wrap(detail('a', { image_url: IMAGE })))
    const answers = [await post('impor/daftar', { key: KEY }), await bring('a'), await bring('x')]
    for (const r of answers) expect(await r.text()).not.toContain('rahasia')
    expect(log).not.toContain('rahasia')
    const toLynk = sent.filter((s) => s.url.startsWith('https://api.lynk.id/')), others = sent.filter((s) => !s.url.startsWith('https://api.lynk.id/'))
    expect(toLynk.every((s) => s.headers.get('Authorization') === `Bearer ${KEY}` && !s.url.includes('rahasia'))).toBe(true)
    expect(others.map((s) => s.url)).toEqual([IMAGE])
    expect(JSON.stringify([...others[0]!.headers])).not.toContain('rahasia')
    const dump = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\'").toArray()
      .map(({ name }) => JSON.stringify(state.storage.sql.exec(`SELECT * FROM "${name}"`).toArray())).join('\n'))
    expect(dump).toContain('lynk:a')
    expect(dump).not.toContain('rahasia')
  })

  it('is for admins only (TC-52)', async () => {
    api = () => wrap(detail('a'))
    for (const path of ['impor/daftar', 'impor/produk']) expect([401, 403]).toContain((await post(path, { key: KEY, id: 'a', pageId: home }, 'kios_pembeli=abc')).status)
    expect(sent).toHaveLength(0)
  })

  it('leaves out an image that is too large, not an image, or not https all the way (TC-53)', async () => {
    const to = (url: string) => () => new Response(null, { status: 302, headers: { Location: url } })
    const cases: [string, (url: string) => Response, string][] = [
      [IMAGE, () => new Response(new Uint8Array(2 * 1024 * 1024 + 1)), 'lebih besar dari 2 MB'],
      [IMAGE, () => new Response('<html>bukan gambar</html>'), 'bukan JPG'],
      [IMAGE, to('http://w-lynk.b-cdn.net/a.png'), 'bukan https'],
      ['http://w-lynk.b-cdn.net/a.png', () => new Response(PNG), 'bukan https'],
      [IMAGE, to('/lagi.png'), 'terlalu banyak pengalihan'],
      [IMAGE, () => new Response('', { status: 404 }), 'tidak memberikan gambar'],
      [IMAGE, () => { throw new Error('network') }, 'tidak bisa dihubungi'],
    ]
    const before = await stored()
    for (const [i, [image_url, answer, note]] of cases.entries()) {
      images = answer
      const p = await imported(detail(`g${i}`, { image_url }))
      expect(p.imageKey).toBe('')
      expect(noted(p, note), note).toBe(true)
    }
    expect(await stored()).toBe(before)
    images = (url) => (url === IMAGE ? to('https://cdn.example.com/a.png')() : new Response(PNG))
    expect((await imported(detail('ok', { image_url: IMAGE }))).imageKey).toMatch(/^m-[0-9a-f]{32}\.png$/)
  })
})
