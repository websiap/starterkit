import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { dumpChunks, ROWLESS_TABLES } from '@/features/backup/dump'
import { putSetting } from '@/features/settings/server'
import type { GeneralSettings } from './contract'
import { nextInvoiceNumber } from './general'
import { emptyDraft } from './product-form'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

const API = '/api/admin/shopkit/general'
let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const read = async () => (await call(API, { cookie: admin })).json<GeneralSettings>()
const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))

describe('Pengaturan General', () => {
  it('starts at Berdu’s defaults and saves every field, the store name as the site title', async () => {
    const initial = await read()
    expect(initial).toMatchObject({ timezone: 'Asia/Jakarta', variations: true, outOfStock: 'keep', reduceStockOn: 'checkout', expireAfter: '20160', expiryWarning: '10080', invoiceFormat: 'YYMMDD000001', invoiceStart: 1, invoicePrefix: '', unpaidReminder: 'never' })
    expect('allowBackorder' in initial).toBe(false)
    expect(emptyDraft().allowBackorder).toBe(false)

    const next: GeneralSettings = { ...initial, storeName: '  Toko Berkah  ', storeAddress: 'Jl. Dago No. 10', storePostalCode: '40131', storePhone: '+62 811-1234', variations: false, outOfStock: 'hide', reduceStockOn: 'staff_confirm', expireAfter: '4320', expiryWarning: '1440', invoicePrefix: 'TB-', invoiceFormat: 'YYMM0001', invoiceStart: 100, unpaidReminder: '1440', timezone: 'Asia/Makassar' }
    const saved = await call(API, { method: 'PUT', cookie: admin, body: next })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual({ ...next, storeName: 'Toko Berkah' })
    expect(await read()).toEqual({ ...next, storeName: 'Toko Berkah' })
    const publicSettings = await (await call('/api/auth/settings')).json<Record<string, unknown>>()
    expect(publicSettings['site.title']).toBe('Toko Berkah')
    expect(publicSettings['shopkit.variations']).toBe(false)
    expect('shopkit.allowBackorder' in publicSettings).toBe(false)
  })

  it('keeps working with a legacy shopkit.allowBackorder row in settings and accepts saves from an open 0.3.0 General page', async () => {
    await inDb((sql) => {
      sql.exec(
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('shopkit.allowBackorder', 'true', ?, 1) ON CONFLICT (key) DO UPDATE SET value = 'true'",
        new Date().toISOString(),
      )
    })
    const current = await read()
    expect('allowBackorder' in current).toBe(false)

    // A General page opened on 0.3.0 still posts allowBackorder in the JSON body.
    const saved = await call(API, { method: 'PUT', cookie: admin, body: { ...current, storeName: 'Toko Lama', allowBackorder: true } })
    expect(saved.status).toBe(200)
    const body = await saved.json<Record<string, unknown>>()
    expect(body.storeName).toBe('Toko Lama')
    expect('allowBackorder' in body).toBe(false)

    const pub = await (await call('/api/auth/settings')).json<Record<string, unknown>>()
    expect(pub['site.title']).toBe('Toko Lama')
    expect('shopkit.allowBackorder' in pub).toBe(false)

    // Backup dump runs cleanly with the unread legacy row still present.
    const dumpSql = await inDb((sql) => [...dumpChunks(sql, { appName: 'shopkit', username: 'admin', now: new Date(), rowlessTables: ROWLESS_TABLES })].join(''))
    expect(dumpSql).toContain('shopkit.allowBackorder')
  })

  it('saves nothing when a field is invalid, and names each bad field', async () => {
    const initial = await read()
    const response = await call(API, { method: 'PUT', cookie: admin, body: { ...initial, storeName: 'Baru', storePostalCode: '4013', invoicePrefix: 'TB #', reduceStockOn: 'nanti', invoiceStart: 0 } })
    expect(response.status).toBe(422)
    const { errors } = await response.json<{ errors: Record<string, string> }>()
    expect(Object.keys(errors).sort()).toEqual(['invoicePrefix', 'invoiceStart', 'reduceStockOn', 'storePostalCode'])
    expect(errors.storePostalCode).toBe('Kode pos terdiri dari 5 angka.')
    expect((await read()).storeName).toBe(initial.storeName)
  })

  it('wants the expiry warning before the expiry', async () => {
    const initial = await read()
    const response = await call(API, { method: 'PUT', cookie: admin, body: { ...initial, expireAfter: '1440', expiryWarning: '1440' } })
    expect(response.status).toBe(422)
    expect((await response.json<{ errors: Record<string, string> }>()).errors).toEqual({ expiryWarning: 'Peringatan harus lebih awal dari waktu expired.' })
    expect((await call(API, { method: 'PUT', cookie: admin, body: { ...initial, expireAfter: 'never', expiryWarning: '1440' } })).status).toBe(200)
  })

  it('is for staff (admins) only, and stays off the starter’s settings page (but for Captcha Checkout)', async () => {
    const member = await accountSession(admin, 'kasir')
    expect((await call(API, { cookie: member })).status).toBe(403)
    expect((await call(API, { method: 'PUT', cookie: member, body: {} })).status).toBe(403)
    const page = await (await call('/api/admin/settings', { cookie: admin })).json<{ settings: Record<string, unknown> }>()
    // Captcha Checkout sits there on purpose: that page stores its secret encrypted and never shows it again.
    expect(Object.keys(page.settings).filter((key) => key.startsWith('shopkit.'))).toEqual(['shopkit.duitkuMerchantCode', 'shopkit.duitkuApiKey', 'shopkit.duitkuMode', 'shopkit.turnstileSiteKey', 'shopkit.turnstileSecret'])
  })
})

describe('order numbers', () => {
  const at = (iso: string) => Date.parse(iso)

  it('counts per period in the store’s time zone, from "Nomor mulai", with the prefix', async () => {
    const numbers = await inDb((sql) => {
      putSetting(sql, 'shopkit.invoicePrefix', 'TB-', null)
      putSetting(sql, 'shopkit.invoiceStart', 5, null)
      return [
        nextInvoiceNumber(sql, at('2026-12-12T03:00:00Z')),
        nextInvoiceNumber(sql, at('2026-12-12T10:00:00Z')),
        nextInvoiceNumber(sql, at('2026-12-12T18:00:00Z')), // the 13th in Jakarta: a new day, a new sequence
      ]
    })
    expect(numbers).toEqual(['TB-261212000005', 'TB-261212000006', 'TB-261213000005'])
  })

  it('keeps a sequence per format, and never goes below a raised start', async () => {
    const numbers = await inDb((sql) => {
      putSetting(sql, 'shopkit.invoiceFormat', '1', null)
      const first = [nextInvoiceNumber(sql, at('2026-12-12T03:00:00Z')), nextInvoiceNumber(sql, at('2027-01-05T03:00:00Z'))]
      putSetting(sql, 'shopkit.invoiceStart', 1000, null)
      first.push(nextInvoiceNumber(sql, at('2027-01-05T04:00:00Z')))
      putSetting(sql, 'shopkit.invoiceFormat', 'YY0001', null)
      first.push(nextInvoiceNumber(sql, at('2027-01-05T05:00:00Z')))
      return first
    })
    expect(numbers).toEqual(['1', '2', '1000', '271000'])
  })
})

describe('store images', () => {
  const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8 '].map((c) => c.charCodeAt(0)), Array(16).fill(1)))
  const upload = (bytes: Uint8Array, cookie = admin, type = 'image/webp') => {
    const form = new FormData()
    form.append('file', new File([bytes as Uint8Array<ArrayBuffer>], 'x', { type }))
    return exports.default.fetch(new Request(`${ORIGIN}/api/admin/shopkit/media`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
  }

  it('stores an image under a random key and serves it with a long cache', async () => {
    const response = await upload(WEBP)
    expect(response.status).toBe(201)
    const { key } = await response.json<{ key: string }>()
    expect(key).toMatch(/^m-[0-9a-f]{32}\.webp$/)
    const served = await call(`/media/${key}`)
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/webp')
    expect(served.headers.get('cache-control')).toContain('immutable')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(WEBP)
    await env.FILES.delete(key)
  })

  it('refuses what is not an image, too large, not multipart, or not from staff', async () => {
    expect((await upload(new TextEncoder().encode('<svg onload=alert(1)>'), admin, 'image/png')).status).toBe(415)
    expect((await upload(new Uint8Array(2 * 1024 * 1024 + 10).fill(0xff))).status).toBe(413)
    expect((await call('/api/admin/shopkit/media', { method: 'POST', cookie: admin, body: {} })).status).toBe(415)
    expect((await upload(WEBP, await accountSession(admin, 'kasir'))).status).toBe(403)
    expect((await call('/media/m-00000000000000000000000000000000.webp')).status).toBe(404)
    expect((await call('/media/..%2Fsecret')).status).toBe(404)
  })
})

describe('entry points', () => {
  it('serves the storefront at /, and sends signed-in staff to /admin', async () => {
    await call(API, { method: 'PUT', cookie: admin, body: { ...(await read()), storeName: 'Toko Berkah' } })
    const home = await call('/')
    expect(home.status).toBe(200)
    expect(await home.text()).toContain('Toko Berkah')
    const login = await call('/login', { cookie: admin })
    expect(login.status).toBe(302)
    expect(login.headers.get('location')).toBe('/admin')
  })
})
