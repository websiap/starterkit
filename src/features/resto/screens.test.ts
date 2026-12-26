import { describe, expect, it } from 'vitest'
import { env, exports } from 'cloudflare:workers'
import { brandOf } from '@/features/brand/brand'
import { database } from '@/server/db'
import { call, ORIGIN } from '../../../tests/helpers'
import type { CustomerDisplayConfig, KioskCustomerView, KioskKitchenQueue, KioskState, KioskWaiterView, OutletScreen } from './contract'
import { api, inMain, setupCompany } from './test-helpers'

function cookieOf(response: Response): string {
  const raw = response.headers.get('set-cookie') ?? ''
  return raw.split(';')[0] ?? ''
}

async function pairDevice() {
  const res = await call('/api/kiosk/pair', { method: 'POST', body: {} })
  expect(res.status).toBe(200)
  const cookie = cookieOf(res)
  expect(cookie).toMatch(/^resto_screen=[a-f0-9]{64}$/)
  const body = await res.json<{ status: string; code: string; expiresAt: string }>()
  expect(body.code).toMatch(/^\d{6}$/)
  return { cookie, code: body.code }
}

describe('kiosk screens and interactive kitchen display', () => {
  it('pairs a kitchen screen via 6-digit code, filters queue by stations, advances orders, and revokes cleanly', async () => {
    const w = await setupCompany()
    const base = `/api/resto/outlets/${w.a}`

    // Create two stations and a product at station 1
    const st1 = (await api<{ station: { id: number; name: string } }>(`${base}/stations`, w.boss.cookie, 'POST', { name: 'Panas' })).body.station
    const st2 = (await api<{ station: { id: number; name: string } }>(`${base}/stations`, w.boss.cookie, 'POST', { name: 'Bar' })).body.station
    const prod1 = (await api<{ product: { id: number } }>(`/api/resto/companies/${w.companyId}/products`, w.boss.cookie, 'POST', { name: 'Nasi Goreng' })).body.product
    const prod2 = (await api<{ product: { id: number } }>(`/api/resto/companies/${w.companyId}/products`, w.boss.cookie, 'POST', { name: 'Es Kopi' })).body.product
    await api(`${base}/menu/${prod1.id}`, w.boss.cookie, 'PUT', { price: 20000, published: true, available: true, stationId: st1.id })
    await api(`${base}/menu/${prod2.id}`, w.boss.cookie, 'PUT', { price: 15000, published: true, available: true, stationId: st2.id })

    // Unpaired device sees status=new, then pending after requesting a code
    const fresh = await call('/api/kiosk/state')
    expect(await fresh.json<KioskState>()).toEqual({ status: 'new' })

    const device = await pairDevice()
    const pending = await (await call('/api/kiosk/state', { cookie: device.cookie })).json<KioskState>()
    expect(pending.status).toBe('pending')

    // Cashier cannot approve a screen
    expect((await api(`${base}/screens`, w.staff.cashier.cookie, 'POST', { code: device.code, name: 'TV Panas', kind: 'kitchen', stationIds: [st1.id] })).status).toBe(403)

    // Supervisor approves the screen for station 1 only
    const approved = await api<{ screen: OutletScreen }>(`${base}/screens`, w.staff.supervisor.cookie, 'POST', {
      code: device.code,
      name: 'TV Panas',
      kind: 'kitchen',
      stationIds: [st1.id],
    })
    expect(approved.status).toBe(201)
    expect(approved.body.screen).toMatchObject({ name: 'TV Panas', kind: 'kitchen', stationIds: [st1.id], revoked: false })
    const screenId = approved.body.screen.id

    // Device state is now paired
    const paired = await (await call('/api/kiosk/state', { cookie: device.cookie })).json<KioskState>()
    expect(paired).toMatchObject({ status: 'paired', screen: { id: screenId, kind: 'kitchen', name: 'TV Panas', outletId: w.a } })

    // Cashier submits a bill with items at both stations
    const billRes = await api<{ bill: { id: number } }>(`${base}/bills`, w.staff.cashier.cookie, 'POST', { key: 'kds-bill-0001', serviceType: 'TAKEAWAY', serviceMode: 'POSTPAID' })
    expect(billRes.status).toBe(201)
    const bill = billRes.body.bill
    const add1 = await api<{ bill: { items: { id: number }[] } }>(`${base}/bills/${bill.id}/items`, w.staff.cashier.cookie, 'POST', { productId: prod1.id, qty: 1 })
    expect(add1.status).toBe(201)
    const item1Id = add1.body.bill.items.at(-1)!.id
    const add2 = await api<{ bill: { items: { id: number }[] } }>(`${base}/bills/${bill.id}/items`, w.staff.cashier.cookie, 'POST', { productId: prod2.id, qty: 1 })
    expect(add2.status).toBe(201)
    const item2Id = add2.body.bill.items.at(-1)!.id
    expect((await api(`${base}/bills/${bill.id}/submit`, w.staff.cashier.cookie, 'POST', {})).status).toBe(200)

    // Screen only sees station 1 item
    const q1 = await call('/api/kiosk/kitchen/queue', { cookie: device.cookie })
    expect(q1.status).toBe(200)
    const queue = await q1.json<KioskKitchenQueue>()
    expect(queue.screenName).toBe('TV Panas')
    expect(queue.items.map(i => i.id)).toEqual([item1Id])

    // Screen cannot advance station 2 item (403)
    const forbidden = await call('/api/kiosk/kitchen/advance', {
      method: 'POST',
      cookie: device.cookie,
      body: { to: 'READY', items: [{ id: item2Id, from: 'SENT' }] },
    })
    expect(forbidden.status).toBe(403)

    // Screen interactively marks station 1 item as IN_PREP, then READY (two-step default)
    const start = await call('/api/kiosk/kitchen/advance', {
      method: 'POST',
      cookie: device.cookie,
      body: { to: 'IN_PREP', items: [{ id: item1Id, from: 'SENT' }] },
    })
    expect(start.status).toBe(200)

    const ready = await call('/api/kiosk/kitchen/advance', {
      method: 'POST',
      cookie: device.cookie,
      body: { to: 'READY', items: [{ id: item1Id, from: 'IN_PREP' }] },
    })
    expect(ready.status).toBe(200)

    // Queue for station 1 is now empty
    const q2 = await (await call('/api/kiosk/kitchen/queue', { cookie: device.cookie })).json<KioskKitchenQueue>()
    expect(q2.items).toEqual([])

    // Rename & revoke the screen, then verify device gets 401 and can be deleted
    expect((await api(`${base}/screens/${screenId}`, w.staff.supervisor.cookie, 'PATCH', { name: 'TV Utama' })).status).toBe(200)
    expect((await api(`${base}/screens/${screenId}`, w.staff.supervisor.cookie, 'DELETE')).status).toBe(404) // active cannot be deleted
    expect((await api(`${base}/screens/${screenId}`, w.staff.supervisor.cookie, 'PATCH', { revoked: true })).status).toBe(200)

    expect((await call('/api/kiosk/kitchen/queue', { cookie: device.cookie })).status).toBe(401)
    expect((await api(`${base}/screens/${screenId}`, w.staff.supervisor.cookie, 'DELETE')).status).toBe(200)
  })

  it('pairs a customer display, saves config & promo slides, and streams the cashier active bill', async () => {
    const w = await setupCompany()
    const base = `/api/resto/outlets/${w.a}`

    const device = await pairDevice()
    const approved = await api<{ screen: OutletScreen }>(`${base}/screens`, w.staff.supervisor.cookie, 'POST', {
      code: device.code,
      name: 'Layar Kasir 1',
      kind: 'customer',
    })
    expect(approved.status).toBe(201)

    // Update customer display settings
    const updated = await api<{ config: CustomerDisplayConfig }>(`${base}/customer-display`, w.staff.supervisor.cookie, 'PUT', {
      enabled: true,
      theme: 'dark',
      showItems: true,
      thankYouSeconds: 8,
      slideSeconds: 10,
      welcomeText: 'Halo selamat datang!',
      tickerText: 'Diskon 10% hari ini',
    })
    expect(updated.status).toBe(200)
    expect(updated.body.config).toMatchObject({ theme: 'dark', thankYouSeconds: 8, welcomeText: 'Halo selamat datang!', tickerText: 'Diskon 10% hari ini' })

    // Upload a valid minimal PNG slide (multipart/form-data)
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
    const form = new FormData()
    form.append('file', new File([png], 'promo.png', { type: 'image/png' }))
    const uploadRes = await exports.default.fetch(new Request(`${ORIGIN}${base}/customer-display/slides`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: w.staff.supervisor.cookie },
      body: form,
    }))
    expect(uploadRes.status).toBe(201)
    const { slide } = await uploadRes.json<{ slide: { id: number } }>()

    // Paired customer screen can fetch the slide image
    const imgRes = await call(`/api/kiosk/customer/slides/${slide.id}`, { cookie: device.cookie })
    expect(imgRes.status).toBe(200)
    expect(imgRes.headers.get('content-type')).toBe('image/png')

    // Cashier creates a bill and sets it as active on customer display
    const prod = (await api<{ product: { id: number } }>(`/api/resto/companies/${w.companyId}/products`, w.boss.cookie, 'POST', { name: 'Ayam Goreng' })).body.product
    await api(`${base}/menu/${prod.id}`, w.boss.cookie, 'PUT', { price: 25000, published: true, available: true, skipKitchen: true })
    const bill = (await api<{ bill: { id: number } }>(`${base}/bills`, w.staff.cashier.cookie, 'POST', { key: 'cds-bill-0001', serviceType: 'TAKEAWAY', serviceMode: 'POSTPAID' })).body.bill
    expect((await api(`${base}/bills/${bill.id}/items`, w.staff.cashier.cookie, 'POST', { productId: prod.id, qty: 2 })).status).toBe(201)
    expect((await api(`${base}/customer-display/active`, w.staff.cashier.cookie, 'PUT', { billId: bill.id })).status).toBe(200)

    const viewRes = await call('/api/kiosk/customer/view', { cookie: device.cookie })
    expect(viewRes.status).toBe(200)
    const view = await viewRes.json<KioskCustomerView>()
    expect(view.config.theme).toBe('dark')
    expect(view.config.slides).toHaveLength(1)
    expect(view.bill).toMatchObject({ id: bill.id, status: 'OPEN', serviceType: 'TAKEAWAY', tableLabel: null, total: 50000 })
    expect(view.bill?.items).toHaveLength(1)

    // Delete slide
    expect((await api(`${base}/customer-display/slides/${slide.id}`, w.staff.supervisor.cookie, 'DELETE')).status).toBe(200)
  })

  it('pairs a waiter kiosk screen, marks READY items as DELIVERED, and releases occupied tables', async () => {
    const w = await setupCompany()
    const base = `/api/resto/outlets/${w.a}`

    // Enable waiter screen and turn off autoClose so table release is exercised
    expect((await api(`${base}/flow`, w.staff.supervisor.cookie, 'PUT', { waiterScreen: true, autoClose: false })).status).toBe(200)
    const table = (await api<{ table: { id: number; label: string } }>(`${base}/tables`, w.staff.supervisor.cookie, 'POST', { label: 'M1' })).body.table
    const prod = (await api<{ product: { id: number } }>(`/api/resto/companies/${w.companyId}/products`, w.boss.cookie, 'POST', { name: 'Es Teh' })).body.product
    await api(`${base}/menu/${prod.id}`, w.boss.cookie, 'PUT', { price: 8000, published: true, available: true, skipKitchen: true })

    // Pair waiter kiosk screen
    const device = await pairDevice()
    const approved = await api<{ screen: OutletScreen }>(`${base}/screens`, w.staff.supervisor.cookie, 'POST', {
      code: device.code,
      name: 'Tablet Konter',
      kind: 'waiter',
    })
    expect(approved.status).toBe(201)

    // Create dine-in bill at table M1, submit (goes straight to READY), and pay
    const bill = (await api<{ bill: { id: number } }>(`${base}/bills`, w.staff.cashier.cookie, 'POST', { key: 'waiter-bill-01', serviceType: 'DINE_IN', serviceMode: 'POSTPAID', tableId: table.id })).body.bill
    const add = await api<{ bill: { items: { id: number }[] } }>(`${base}/bills/${bill.id}/items`, w.staff.cashier.cookie, 'POST', { productId: prod.id, qty: 1 })
    const itemId = add.body.bill.items[0].id
    expect((await api(`${base}/bills/${bill.id}/submit`, w.staff.cashier.cookie, 'POST', {})).status).toBe(200)
    expect((await api(`${base}/bills/${bill.id}/settle`, w.staff.cashier.cookie, 'POST', { key: 'waiter-pay-001', payments: [{ method: 'CASH', amount: 8000 }] })).status).toBe(201)

    // Waiter kiosk sees the READY item and the occupied table (not releasable yet)
    const v1 = await (await call('/api/kiosk/waiter/view', { cookie: device.cookie })).json<KioskWaiterView>()
    expect(v1.waiterScreen).toBe(true)
    expect(v1.groups).toHaveLength(1)
    expect(v1.groups[0].items.map(i => i.id)).toEqual([itemId])
    expect(v1.tables[0]).toMatchObject({ id: table.id, canRelease: false })

    // Mark delivered from waiter kiosk
    expect((await call('/api/kiosk/waiter/deliver', { method: 'POST', cookie: device.cookie, body: { itemId } })).status).toBe(200)

    // Now table can be released from waiter kiosk
    const v2 = await (await call('/api/kiosk/waiter/view', { cookie: device.cookie })).json<KioskWaiterView>()
    expect(v2.groups).toEqual([])
    expect(v2.tables[0]).toMatchObject({ id: table.id, canRelease: true })

    expect((await call('/api/kiosk/waiter/release', { method: 'POST', cookie: device.cookie, body: { tableId: table.id } })).status).toBe(200)
    const v3 = await (await call('/api/kiosk/waiter/view', { cookie: device.cookie })).json<KioskWaiterView>()
    expect(v3.tables).toEqual([])
  })
})

describe('what a screen did is marked as the screen\'s', () => {
  it('names the screen in the audit rows and in the line history, not only the manager who paired it', async () => {
    const w = await setupCompany()
    const base = `/api/resto/outlets/${w.a}`
    expect((await api(`${base}/flow`, w.staff.supervisor.cookie, 'PUT', { waiterScreen: true, autoClose: false })).status).toBe(200)
    const table = (await api<{ table: { id: number } }>(`${base}/tables`, w.staff.supervisor.cookie, 'POST', { label: 'M1' })).body.table
    const prod = (await api<{ product: { id: number } }>(`/api/resto/companies/${w.companyId}/products`, w.boss.cookie, 'POST', { name: 'Es Teh' })).body.product
    await api(`${base}/menu/${prod.id}`, w.boss.cookie, 'PUT', { price: 8000, published: true, available: true, skipKitchen: true })
    const device = await pairDevice()
    const screen = (await api<{ screen: OutletScreen }>(`${base}/screens`, w.staff.supervisor.cookie, 'POST', { code: device.code, name: 'Tablet Konter', kind: 'waiter' })).body.screen
    const bill = (await api<{ bill: { id: number } }>(`${base}/bills`, w.staff.cashier.cookie, 'POST', { key: 'via-bill-001', serviceType: 'DINE_IN', serviceMode: 'POSTPAID', tableId: table.id })).body.bill
    const itemId = (await api<{ bill: { items: { id: number }[] } }>(`${base}/bills/${bill.id}/items`, w.staff.cashier.cookie, 'POST', { productId: prod.id, qty: 1 })).body.bill.items[0].id
    await api(`${base}/bills/${bill.id}/submit`, w.staff.cashier.cookie, 'POST', {})
    await api(`${base}/bills/${bill.id}/settle`, w.staff.cashier.cookie, 'POST', { key: 'via-pay-0001', payments: [{ method: 'CASH', amount: 8000 }] })
    expect((await call('/api/kiosk/waiter/deliver', { method: 'POST', cookie: device.cookie, body: { itemId } })).status).toBe(200)
    expect((await call('/api/kiosk/waiter/release', { method: 'POST', cookie: device.cookie, body: { tableId: table.id } })).status).toBe(200)

    await inMain((sql) => {
      const details = sql.exec<{ action: string; detail: string }>("SELECT action, detail FROM resto_audit WHERE action IN ('bill.close', 'table.release', 'bill.settle') ORDER BY id").toArray()
      expect(details.map(d => [d.action, d.detail.endsWith('(lewat layar Tablet Konter)')])).toEqual([['bill.settle', false], ['bill.close', true], ['table.release', true]])
      const history = JSON.parse(sql.exec<{ history: string }>('SELECT history FROM resto_bill_items WHERE id = ?', itemId).one().history) as unknown[][]
      expect(history.map(step => [step[1], step[5] ?? null])).toEqual([['READY', null], ['DELIVERED', screen.id]])
    })
  })
})

describe('two cashiers with a customer screen each', () => {
  it('keeps each screen on its own cashier\'s order, and shows one order on all when no screen is picked', async () => {
    const w = await setupCompany()
    const base = `/api/resto/outlets/${w.a}`
    const pairScreen = async (name: string) => {
      const device = await pairDevice()
      const { screen } = (await api<{ screen: OutletScreen }>(`${base}/screens`, w.staff.supervisor.cookie, 'POST', { code: device.code, name, kind: 'customer' })).body
      return { id: screen.id, shows: async () => (await (await call('/api/kiosk/customer/view', { cookie: device.cookie })).json<KioskCustomerView>()).bill?.number ?? null }
    }
    const left = await pairScreen('Kiri')
    const right = await pairScreen('Kanan')
    const prod = (await api<{ product: { id: number } }>(`/api/resto/companies/${w.companyId}/products`, w.boss.cookie, 'POST', { name: 'Es Teh' })).body.product
    await api(`${base}/menu/${prod.id}`, w.boss.cookie, 'PUT', { price: 8000, published: true, available: true, skipKitchen: true })
    const newBill = async (k: string) => {
      const { bill } = (await api<{ bill: { id: number; number: string } }>(`${base}/bills`, w.staff.cashier.cookie, 'POST', { key: k, serviceType: 'TAKEAWAY', serviceMode: 'POSTPAID' })).body
      await api(`${base}/bills/${bill.id}/items`, w.staff.cashier.cookie, 'POST', { productId: prod.id, qty: 1 })
      return bill
    }
    const one = await newBill('display-bill-1')
    const two = await newBill('display-bill-2')
    const show = async (billId: number | null, screenId: number | null) => (await api(`${base}/customer-display/active`, w.staff.cashier.cookie, 'PUT', { billId, screenId })).status

    expect(await show(one.id, left.id)).toBe(200)
    expect(await show(two.id, right.id)).toBe(200)
    expect([await left.shows(), await right.shows()]).toEqual([one.number, two.number])
    expect(await show(null, right.id)).toBe(200) // one cashier goes idle; the other's customer still sees the order
    expect([await left.shows(), await right.shows()]).toEqual([one.number, null])
    expect(await show(two.id, null)).toBe(200)
    expect([await left.shows(), await right.shows()]).toEqual([two.number, two.number])
    expect(await show(one.id, 999999)).toBe(404)
    const listed = await api<{ screens: { id: number; name: string }[] }>(`${base}/customer-display`, w.staff.cashier.cookie)
    expect(listed.body.screens).toEqual([{ id: right.id, name: 'Kanan' }, { id: left.id, name: 'Kiri' }])
  })
})

describe('the restaurant\'s logo on a customer screen', () => {
  it('comes from the page itself for every screen, while the settings API stays closed to them', async () => {
    const w = await setupCompany()
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
    await database(env).brandSaveLogo(w.owner.id, 'logo', 'image/png', png)
    const device = await pairDevice()
    /** What the device gets with its cookie (none: a device that never asked for a code). */
    const receives = async (cookie?: string) => {
      const page = await call('/layar', { cookie })
      expect(page.status).toBe(200)
      const embedded = (await page.text()).match(/<script id="public-settings"[^>]*>(.*?)<\/script>/)![1]
      const settings = JSON.parse(embedded)
      expect(settings).toEqual(await database(env).publicSettings()) // public values only, the same as on the login page
      const logo = brandOf(settings).logo!.light
      const image = await call(logo, { cookie })
      expect([image.status, image.headers.get('content-type')]).toEqual([200, 'image/png'])
      return {
        settingsApi: (await call('/api/settings', { cookie })).status,
        view: (await call('/api/kiosk/customer/view', { cookie })).status,
      }
    }
    expect(await receives()).toEqual({ settingsApi: 401, view: 401 })
    expect(await receives(device.cookie)).toEqual({ settingsApi: 401, view: 401 }) // waiting for approval

    const screens = `/api/resto/outlets/${w.a}/screens`
    const { screen } = (await api<{ screen: OutletScreen }>(screens, w.staff.supervisor.cookie, 'POST', { code: device.code, name: 'Kasir', kind: 'customer' })).body
    expect(await receives(device.cookie)).toEqual({ settingsApi: 401, view: 200 })
    const view = await (await call('/api/kiosk/customer/view', { cookie: device.cookie })).json<KioskCustomerView>()
    expect(Object.keys(view).sort()).toEqual(['bill', 'config', 'outletCode', 'outletName', 'screenName'])

    expect((await api(`${screens}/${screen.id}`, w.staff.supervisor.cookie, 'PATCH', { revoked: true })).status).toBe(200)
    expect(await receives(device.cookie)).toEqual({ settingsApi: 401, view: 401 })
  })
})
