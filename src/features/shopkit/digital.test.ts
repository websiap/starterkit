import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { DigitalFile, Product } from './contract'
import { emptyDraft, type DraftSaved } from './draft'
import type { AdminOrder, CheckoutPreview, OrderCreated } from './order'
import { BUYER, productInput, readyStore } from './order.sample'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
const detail = async (number: string) => (await call(`/api/admin/shopkit/orders/${number}`, { cookie: admin })).json<AdminOrder>()
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const uploadFile = (text: string, name = 'ebook.pdf', cookie = admin) => {
  const form = new FormData()
  form.append('file', new File([text], name, { type: 'application/pdf' }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/admin/shopkit/digital-files`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}
const digitalProduct = (files: unknown[], note = '') => productInput(0, {
  name: 'Ebook Resep', trackStock: false, digital: true, digitalFiles: files as DigitalFile[], digitalNote: note, weightRules: [{ opts: [], grams: 0 }],
})

describe('digital products', () => {
  it('stores files privately: never served at /media, staff only', async () => {
    const response = await uploadFile('%PDF isi ebook')
    expect(response.status).toBe(201)
    const file = await response.json<{ key: string; name: string; size: number }>()
    expect(file).toEqual({ key: expect.stringMatching(/^d-[0-9a-f]{32}$/), name: 'ebook.pdf', size: 14 })
    expect(await (await env.FILES.get(file.key))!.text()).toBe('%PDF isi ebook')
    expect((await call(`/media/${file.key}`)).status).toBe(404)
    expect((await uploadFile('')).status).toBe(422)
    expect((await uploadFile('x', 'a.pdf', '')).status).toBe(401)
  })

  it('saves files, links, and a note; needs at least one; deletes a dropped file', async () => {
    const one = await (await uploadFile('satu')).json<{ key: string; name: string; size: number }>()
    const two = await (await uploadFile('dua', 'bonus.zip')).json<{ key: string; name: string; size: number }>()
    const api = '/api/admin/shopkit/products'
    expect(await (await call(api, { method: 'POST', cookie: admin, body: digitalProduct([]) })).json()).toMatchObject({ errors: { digitalFiles: expect.any(String) } })
    expect((await call(api, { method: 'POST', cookie: admin, body: digitalProduct([{ kind: 'link', name: 'X', url: 'javascript:alert(1)' }]) })).status).toBe(422)
    expect((await call(api, { method: 'POST', cookie: admin, body: digitalProduct([{ kind: 'file', key: 'm-00', name: 'x', size: 1 }]) })).status).toBe(422)

    const files = [{ kind: 'file', ...one }, { kind: 'file', ...two }, { kind: 'link', name: '', url: 'https://drive.example.com/kelas' }]
    const saved = await (await call(api, { method: 'POST', cookie: admin, body: digitalProduct(files, 'Kata sandi: resep2026') })).json<Product>()
    expect(saved).toMatchObject({ digital: true, digitalNote: 'Kata sandi: resep2026', trackStock: false, digitalFiles: [
      { kind: 'file', key: one.key, name: 'ebook.pdf', size: 4 }, { kind: 'file', key: two.key, name: 'bonus.zip' },
      { kind: 'link', name: 'https://drive.example.com/kelas', url: 'https://drive.example.com/kelas' },
    ] })

    // Dropping a file deletes it from R2; a physical product keeps no digital fields.
    const { id: _i, code: _c, createdAt: _a, updatedAt: _u, archivedAt: _r, ...input } = saved
    await call(`${api}/${saved.code}`, { method: 'PUT', cookie: admin, body: { ...input, digitalFiles: saved.digitalFiles!.filter((f) => f.kind !== 'file' || f.key !== two.key) } })
    expect(await env.FILES.get(two.key)).toBeNull()
    expect(await env.FILES.get(one.key)).not.toBeNull()
    const physical = await (await call(api, { method: 'POST', cookie: admin, body: productInput(3, { digitalNote: 'abaikan' }) })).json<Product>()
    expect(physical).toMatchObject({ digital: false, digitalFiles: [], digitalNote: '' })

    // Deleting the product (no orders) deletes its files.
    expect((await call(`${api}/${saved.code}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await env.FILES.get(one.key)).toBeNull()
  })
})

describe('digital checkout', () => {
  const setup = async () => {
    const store = await readyStore(admin, 10)
    await call('/api/admin/shopkit/payment', { method: 'PUT', cookie: admin, body: {
      bankTransfer: true, instructions: '', uniqueCode: 'off', uniqueCodeMax: 999,
      accounts: [{ id: null, bank: 'BCA', name: 'Toko Berkah', number: '1234567890' }], cod: true, codNote: '',
    } })
    const ebook = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin,
      body: { ...digitalProduct([{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/ebook' }]), priceRules: [{ opts: [], minQty: 1, price: 30_000, compareAt: null, cost: null }] } })).json<Product>()
    return { ...store, ebook }
  }
  const preview = (lines: unknown[]) => call('/api/shopkit/checkout/preview', { method: 'POST', body: { lines, district: null, shipping: '', payment: '', coupon: '', email: '' } })
    .then((r) => r.json<CheckoutPreview>())

  it('an all-digital order needs no address or courier, ships nothing, and cannot be COD', async () => {
    const { ebook } = await setup()
    const lines = [{ code: ebook.code, combo: [], qty: 1 }]
    const shown = await preview(lines)
    expect(shown.cart).toMatchObject({ digitalOnly: true, grams: 0, lines: [{ digital: true }] })
    expect(shown.options).toEqual([expect.objectContaining({ name: 'Produk Digital', cost: 0, courierId: null })])
    expect(shown.payments).toMatchObject({ transfer: true, cod: false })

    const body = { ...BUYER, district: '', address: '', postalCode: '', lines, shipping: 'digital', payment: 'transfer', expectedTotal: 30_000 }
    expect((await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.80', body: { ...body, payment: 'cod' } })).status).toBe(422)
    expect((await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.81', body: { ...body, shipping: 'pickup' } })).status).toBe(422)
    const created = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.82', body })
    expect(created.status).toBe(201)
    const order = await detail((await created.json<OrderCreated>()).number)
    expect(order).toMatchObject({ shippingStatus: 'none', address: null, total: 30_000, shipping: { name: 'Produk Digital', cost: 0, grams: 0 } })
  })

  it('a mixed cart ships the physical items only and keeps its courier', async () => {
    const { ebook, product, courier } = await setup()
    const lines = [{ code: ebook.code, combo: [], qty: 1 }, { code: product.code, combo: [], qty: 1 }]
    const shown = await preview(lines)
    expect(shown.cart).toMatchObject({ digitalOnly: false, grams: 500 })
    const body = { ...BUYER, lines, payment: 'transfer', expectedTotal: 30_000 + 50_000 + 10_000 }
    expect((await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.83', body: { ...body, shipping: 'digital' } })).status).toBe(422)
    const created = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.84', body: { ...body, shipping: `courier:${courier.id}` } })
    expect(created.status).toBe(201)
    const order = await detail((await created.json<OrderCreated>()).number)
    expect(order).toMatchObject({ shippingStatus: 'unshipped', shipping: { grams: 500 } })
    expect((await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.85', body: { ...body, shipping: `courier:${courier.id}`, payment: 'cod' } })).status).toBe(201)
  })

  it('a staff draft of digital items only ships nothing', async () => {
    const { ebook, product } = await setup()
    const draft = async (codes: string[]) => {
      const saved = await (await call('/api/admin/shopkit/drafts', { method: 'POST', cookie: admin, body: { ...emptyDraft(), name: 'Siti', phone: '0813 2222 1111', pickup: true,
        items: codes.map((code) => ({ code, combo: [], qty: 1, price: null })) } })).json<DraftSaved>()
      const done = await call(`/api/admin/shopkit/drafts/${saved.number}/finalize`, { method: 'POST', cookie: admin, body: { email: '', phone: '0813 2222 1111', reduceStock: false } })
      return detail((await done.json<{ number: string }>()).number)
    }
    expect(await draft([ebook.code])).toMatchObject({ shippingStatus: 'none' })
    expect(await draft([ebook.code, product.code])).toMatchObject({ shippingStatus: 'unshipped' })
  })
})

describe('digital delivery', () => {
  const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => fn(state.storage.sql))
  const outbox = () => inMain((sql) => sql.exec<{ ref: string; subject: string; text_body: string }>('SELECT ref, subject, text_body FROM mail_outbox ORDER BY id').toArray())
  const mailOn = () => inMain((sql) => {
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, key, value, null)
  })

  it('sends files, links, and the note once paid; the invoice serves downloads only then', async () => {
    await readyStore(admin, 10)
    await mailOn()
    const file = await (await uploadFile('%PDF ebook lengkap', 'Resep Nusantara.pdf')).json<{ key: string; name: string; size: number }>()
    const ebook = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: { ...digitalProduct([{ kind: 'file', ...file },
      { kind: 'link', name: 'Video kelas', url: 'https://video.example.com/kelas' }], 'Kode akses: NUSA-2026'), priceRules: [{ opts: [], minQty: 1, price: 30_000, compareAt: null, cost: null }] } })).json<Product>()
    const lines = [{ code: ebook.code, combo: [], qty: 1 }]
    const placed = await (await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.90',
      body: { ...BUYER, district: '', address: '', postalCode: '', lines, shipping: 'digital', payment: 'transfer', expectedTotal: 30_000 } })).json<OrderCreated>()
    const invoice = async () => (await call(`/invoice/${placed.number}?s=${placed.secret}`)).text()
    const download = (key: string, secret = placed.secret) => call(`/invoice/${placed.number}/digital/${key}?s=${encodeURIComponent(secret)}`)

    // Before payment: a promise, no download.
    expect(await invoice()).toContain('begitu pembayaran diterima')
    expect((await download(file.key)).status).toBe(404)
    expect(await detail(placed.number)).toMatchObject({ digital: { sentAt: null } })
    expect((await call(`/api/admin/shopkit/orders/${placed.number}/digital`, { method: 'POST', cookie: admin, body: {} })).status).toBe(409)

    expect((await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid' } })).status).toBe(200)
    const mail = (await outbox()).find((m) => m.ref.endsWith(':order_digital'))!
    expect(mail.subject).toBe(`Produk digital pesanan #${placed.number}`)
    expect(mail.text_body).toContain(`- Resep Nusantara.pdf: ${ORIGIN}/invoice/${placed.number}/digital/${file.key}?s=${placed.secret}`)
    expect(mail.text_body).toContain('- Video kelas: https://video.example.com/kelas')
    expect(mail.text_body).toContain('Kode akses: NUSA-2026')
    const order = await detail(placed.number)
    expect(order.digital!.sentAt).toEqual(expect.any(Number))
    expect(order.events.map((e) => e.type)).toContain('digital_sent')

    const page = await invoice()
    expect(page).toContain('Produk Digital')
    expect(page).toContain('Kode akses: NUSA-2026')
    expect(page).toContain('https://video.example.com/kelas')
    const got = await download(file.key)
    expect(got.status).toBe(200)
    expect(got.headers.get('Content-Disposition')).toBe(`attachment; filename="Resep Nusantara.pdf"; filename*=UTF-8''Resep%20Nusantara.pdf`)
    expect(got.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await got.text()).toBe('%PDF ebook lengkap')
    expect((await download(file.key, 'salah')).status).toBe(404)

    // Another product's file is not this order's to give.
    const other = await (await uploadFile('lain', 'lain.pdf')).json<{ key: string; name: string; size: number }>()
    await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: { ...digitalProduct([{ kind: 'file', ...other }]), name: 'Ebook Lain' } })
    expect((await download(other.key)).status).toBe(404)

    // Staff resend: another email.
    expect((await call(`/api/admin/shopkit/orders/${placed.number}/digital`, { method: 'POST', cookie: admin, body: {} })).status).toBe(200)
    expect((await outbox()).filter((m) => m.ref.endsWith(':order_digital'))).toHaveLength(2)

    // A refund ends access.
    expect((await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'refund', mode: 'total', amount: null, reason: 'Batal' } })).status).toBe(200)
    expect((await detail(placed.number)).paymentStatus).toBe('refunded')
    expect((await download(file.key)).status).toBe(404)
    expect(await invoice()).not.toContain('Kode akses: NUSA-2026')
  })

  it('a physical order sends no digital email', async () => {
    const { order } = await readyStore(admin, 10)
    await mailOn()
    const placed = await order(1)
    await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid' } })
    expect((await outbox()).some((m) => m.ref.endsWith(':order_digital'))).toBe(false)
    expect(await detail(placed.number)).toMatchObject({ digital: null })
    expect(await (await call(`/invoice/${placed.number}?s=${placed.secret}`)).text()).not.toContain('Produk Digital')
  })

  it('treats Refund Ditolak like Terbayar for digital downloads, invoice, resend, and Aktif/Berhasil/Selesai tabs', async () => {
    const store = await readyStore(admin, 10)
    const file = await (await uploadFile('%PDF resep', 'Resep.pdf')).json<{ key: string; name: string; size: number }>()
    const ebook = await (await call('/api/admin/shopkit/products', {
      method: 'POST', cookie: admin,
      body: { ...digitalProduct([{ kind: 'file', ...file }, { kind: 'link', name: 'Bonus', url: 'https://video.example.com/bonus' }], 'Kode: REJECT-OK'), priceRules: [{ opts: [], minQty: 1, price: 30_000, compareAt: null, cost: null }] },
    })).json<Product>()
    const created = await call('/api/shopkit/checkout', {
      method: 'POST', ip: '203.0.113.92',
      body: { ...BUYER, district: '', address: '', postalCode: '', lines: [{ code: ebook.code, combo: [], qty: 1 }], shipping: 'digital', payment: 'transfer', expectedTotal: 30_000 },
    })
    expect(created.status).toBe(201)
    const placed = await created.json<OrderCreated>()
    const download = (secret = placed.secret) => call(`/invoice/${placed.number}/digital/${file.key}?s=${encodeURIComponent(secret)}`)
    const invoice = async () => (await call(`/invoice/${placed.number}?s=${placed.secret}`)).text()
    const resend = () => call(`/api/admin/shopkit/orders/${placed.number}/digital`, { method: 'POST', cookie: admin, body: {} })
    const tabNumbers = async (tab: string) =>
      ((await (await call(`/api/admin/shopkit/orders?tab=${tab}`, { cookie: admin })).json<{ items: { number: string }[] }>()).items).map((o) => o.number)

    // Unpaid: refused.
    expect((await download()).status).toBe(404)
    expect((await resend()).status).toBe(409)

    // Paid -> refund_requested: closed!
    expect((await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid' } })).status).toBe(200)
    expect((await call(`/api/shopkit/invoice/${placed.number}/refund`, { method: 'POST', body: { secret: placed.secret, reason: 'Minta batal' } })).status).toBe(200)
    expect((await download()).status).toBe(404)
    expect((await resend()).status).toBe(409)
    expect(await invoice()).not.toContain('Kode: REJECT-OK')
    expect(await tabNumbers('active')).toContain(placed.number)
    expect(await tabNumbers('done')).not.toContain(placed.number)
    expect(await tabNumbers('succeeded')).not.toContain(placed.number)

    // Refund Ditolak: buyer keeps download & invoice links, staff can resend, digital order leaves Aktif and enters Selesai & Berhasil.
    expect((await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'reject_refund', reason: 'Sudah diterima' } })).status).toBe(200)
    expect((await download()).status).toBe(200)
    expect((await download('salah')).status).toBe(404)
    expect((await resend()).status).toBe(200)
    expect(await invoice()).toContain('Kode: REJECT-OK')
    expect(await invoice()).toContain('https://video.example.com/bonus')
    expect(await tabNumbers('active')).not.toContain(placed.number)
    expect(await tabNumbers('done')).toContain(placed.number)
    expect(await tabNumbers('succeeded')).toContain(placed.number)

    // Physical order with Refund Ditolak and shipped appears in Berhasil.
    const phys = await store.order(1)
    expect((await call(`/api/admin/shopkit/orders/${phys.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid' } })).status).toBe(200)
    expect((await call(`/api/shopkit/invoice/${phys.number}/refund`, { method: 'POST', body: { secret: phys.secret, reason: 'Minta refund' } })).status).toBe(200)
    expect((await call(`/api/admin/shopkit/orders/${phys.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'reject_refund', reason: 'Tetap kirim' } })).status).toBe(200)
    expect((await call(`/api/admin/shopkit/orders/${phys.number}/shipping`, { method: 'POST', cookie: admin, body: { action: 'ship', courier: 'JNE', resi: 'P1', items: null } })).status).toBe(200)
    expect(await tabNumbers('succeeded')).toContain(phys.number)

    // Refunded: closed again.
    expect((await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'refund', mode: 'total', amount: null, reason: 'Batal akhir' } })).status).toBe(200)
    expect((await download()).status).toBe(404)
    expect((await resend()).status).toBe(409)
  })
})
