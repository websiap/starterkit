import { afterEach, describe, expect, it } from 'vitest'
import { exports } from 'cloudflare:workers'
import { ORIGIN, call } from '../../../tests/helpers'
import { api, inMain, rivalCompany } from './test-helpers'
import { addItem, base, bill, co, getBill, tea, world, type World } from './test-world'

type Notice = { outletId: number; kinds: string[] }

const open: WebSocket[] = []
afterEach(() => { for (const socket of open.splice(0)) socket.close() })

/** Opens a WebSocket through the Worker and collects what it receives. */
async function connect(path: string, { cookie = '', origin = ORIGIN } = {}) {
  const response = await exports.default.fetch(new Request(ORIGIN + path, { headers: { Upgrade: 'websocket', Origin: origin, Cookie: cookie } }))
  const socket = response.webSocket
  const messages: (Notice | string)[] = []
  let closed = false
  if (!socket) return { status: response.status, messages, next: async () => null as Notice | string | null, wasClosed: () => false, socket: undefined }
  socket.accept()
  open.push(socket)
  socket.addEventListener('message', (event) => messages.push(event.data === 'pong' ? 'pong' : JSON.parse(event.data as string)))
  socket.addEventListener('close', () => { closed = true })
  const next = async () => {
    for (let i = 0; i < 50 && !messages.length; i++) await new Promise((resolve) => setTimeout(resolve, 10))
    return messages.shift() ?? null
  }
  const wasClosed = async () => { for (let i = 0; i < 50 && !closed; i++) await new Promise((resolve) => setTimeout(resolve, 10)); return closed }
  return { status: response.status, messages, next, wasClosed, socket }
}

const live = (outletId: number) => `/api/resto/outlets/${outletId}/live`
/** Changes made while setting up the world would be announced to the first socket; start from nothing. */
const quiet = () => inMain(sql => { sql.exec('DELETE FROM resto_live_events') })
const kindsOf = (notice: Notice | string | null) => (notice as Notice).kinds

describe('GET /api/resto/outlets/:outletId/live', () => {
  it('needs a session, this site as Origin, and a WebSocket upgrade', async () => {
    const w = await world()
    expect((await connect(live(w.a))).status).toBe(401)
    expect((await connect(live(w.a), { cookie: w.staff.cashier.cookie, origin: 'https://evil.example' })).status).toBe(403)
    expect((await call(live(w.a), { cookie: w.staff.cashier.cookie })).status).toBe(426)
    expect((await connect(live(w.a), { cookie: w.staff.cashier.cookie })).status).toBe(101)
  })

  it('opens for every role of the outlet and answers 404 to everyone else', async () => {
    const w = await world()
    for (const who of [w.staff.cashier, w.staff.waiter, w.staff.kitchen, w.staff.supervisor, w.boss]) expect((await connect(live(w.a), { cookie: who.cookie })).status).toBe(101)
    expect((await connect(live(w.b), { cookie: w.staff.cashier.cookie })).status).toBe(404) // staff of A at outlet B
    expect((await connect(live(w.a), { cookie: w.admin })).status).toBe(404) // the starter admin has no restaurant access
    expect((await connect(live(999999), { cookie: w.boss.cookie })).status).toBe(404)
    expect((await connect('/api/resto/outlets/abc/live', { cookie: w.boss.cookie })).status).toBe(400)
    const rival = await rivalCompany(w.admin)
    expect((await connect(live(w.a), { cookie: rival.cookie })).status).toBe(404)
    expect((await connect(live(rival.outletId), { cookie: w.boss.cookie })).status).toBe(404)
  })

  it('answers pings without waking the object', async () => {
    const w = await world()
    const socket = await connect(live(w.a), { cookie: w.staff.cashier.cookie })
    socket.socket!.send('ping')
    expect(await socket.next()).toBe('pong')
  })
})

describe('notices', () => {
  it('reach only the sockets of the outlet that changed, and carry no data', async () => {
    const w = await world()
    await quiet()
    const a = await connect(live(w.a), { cookie: w.staff.cashier.cookie })
    const boss = await connect(live(w.a), { cookie: w.boss.cookie })
    const b = await connect(live(w.b), { cookie: w.boss.cookie })
    const created = await bill(w, { customerName: 'Rahasia Budi' })
    const notice = await a.next()
    expect(notice).toEqual({ outletId: w.a, kinds: expect.arrayContaining(['bill', 'table']) })
    expect(Object.keys(notice as object).sort()).toEqual(['kinds', 'outletId'])
    expect(JSON.stringify(notice)).not.toMatch(new RegExp(`${created.number}|Rahasia|total|price`, 'i'))
    expect(await boss.next()).toEqual(notice)
    expect(await b.next()).toBeNull()
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_live_events').toArray().length)).toBe(0) // flushed and forgotten
  })

  it('tell a kitchen device about a submitted order and a waiter device about a ready line, without any request of their own', async () => {
    const w = await world()
    await api(`${base(w.a)}/staff/${w.staff.kitchen.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [w.bar] })
    const b = await bill(w)
    await addItem(w, b.id, tea(w))
    await addItem(w, b.id, { productId: w.rice, qty: 1 })
    await quiet()
    const kitchen = await connect(live(w.a), { cookie: w.staff.kitchen.cookie })
    const waiter = await connect(live(w.a), { cookie: w.staff.waiter.cookie })
    await api(`${base(w.a)}/bills/${b.id}/submit`, w.staff.cashier.cookie, 'POST', {})
    expect(kindsOf(await kitchen.next())).toEqual(expect.arrayContaining(['queue']))
    expect(kindsOf(await waiter.next())).toEqual(expect.arrayContaining(['queue'])) // the rice is ready at once
    const items = (await getBill(w, b.id)).items
    await api(`${base(w.a)}/items/${items[0].id}/status`, w.staff.kitchen.cookie, 'POST', { from: 'SENT', to: 'IN_PREP' })
    await kitchen.next(); await waiter.next()
    await api(`${base(w.a)}/items/${items[0].id}/status`, w.staff.kitchen.cookie, 'POST', { from: 'IN_PREP', to: 'READY' })
    expect(kindsOf(await waiter.next())).toEqual(expect.arrayContaining(['queue']))
    await api(`${base(w.a)}/items/${items[0].id}/status`, w.staff.waiter.cookie, 'POST', { from: 'READY', to: 'DELIVERED' })
    expect(kindsOf(await kitchen.next())).toEqual(expect.arrayContaining(['queue']))
  })

  it('announce a payment, and say nothing about a request that changed nothing', async () => {
    const w = await world()
    const b = await bill(w)
    await addItem(w, b.id, { productId: w.rice, qty: 1 })
    await quiet()
    const cashier = await connect(live(w.a), { cookie: w.staff.cashier.cookie })
    expect((await api(`${base(w.a)}/bills/${b.id}/settle`, w.staff.cashier.cookie, 'POST', { key: 'live-key-0001', payments: [{ method: 'CASH', amount: 1 }] })).status).toBe(409)
    expect(await cashier.next()).toBeNull()
    expect((await api(`${base(w.a)}/bills/${b.id}/settle`, w.staff.cashier.cookie, 'POST', { key: 'live-key-0002', payments: [{ method: 'CASH', amount: 15000 }] })).status).toBe(201)
    expect(kindsOf(await cashier.next())).toEqual(expect.arrayContaining(['bill', 'table']))
  })

  it('groups the changes of one request into one notice', async () => {
    const w = await world()
    const b = await bill(w)
    await addItem(w, b.id, tea(w))
    await addItem(w, b.id, { productId: w.rice, qty: 1 })
    await quiet()
    const socket = await connect(live(w.a), { cookie: w.boss.cookie })
    await api(`${base(w.a)}/bills/${b.id}/submit`, w.boss.cookie, 'POST', {}) // two lines change
    expect(await socket.next()).not.toBeNull()
    expect(await socket.next()).toBeNull()
  })
})

describe('revoked access', () => {
  it('closes the sockets of a member whose membership is deactivated', async () => {
    const w = await world()
    const socket = await connect(live(w.a), { cookie: w.staff.waiter.cookie })
    const other = await connect(live(w.a), { cookie: w.staff.cashier.cookie })
    expect((await api(co(w, `members/${w.staff.waiter.id}`), w.boss.cookie, 'PUT', { active: false })).status).toBe(200)
    expect(await socket.wasClosed()).toBe(true)
    expect(await other.wasClosed()).toBe(false)
    expect((await connect(live(w.a), { cookie: w.staff.waiter.cookie })).status).toBe(404) // and it cannot come back
  })

  it('closes the sockets of a member whose role at an outlet changes or is removed', async () => {
    const w = await world()
    const cashier = await connect(live(w.a), { cookie: w.staff.cashier.cookie })
    expect((await api(co(w, `members/${w.staff.cashier.id}/outlets/${w.a}`), w.boss.cookie, 'PUT', { role: 'waiter' })).status).toBe(200)
    expect(await cashier.wasClosed()).toBe(true)
    const waiter = await connect(live(w.a), { cookie: w.staff.waiter.cookie })
    expect((await api(co(w, `members/${w.staff.waiter.id}/outlets/${w.a}`), w.boss.cookie, 'DELETE')).status).toBe(200)
    expect(await waiter.wasClosed()).toBe(true)
  })
})

describe('the live tables', () => {
  it('are filled by triggers for every writer, including direct SQL, so no mutation can forget to notify', async () => {
    const w = await world() as World
    const b = await bill(w)
    await addItem(w, b.id, tea(w))
    await quiet()
    await inMain(sql => { sql.exec("UPDATE resto_bill_items SET status = 'SENT' WHERE bill_id = ?", b.id) })
    const rows = await inMain(sql => sql.exec<{ outlet_id: number; kind: string }>('SELECT outlet_id, kind FROM resto_live_events ORDER BY seq').toArray())
    expect(rows.length).toBeGreaterThan(0)
    expect(new Set(rows.map(r => r.outlet_id))).toEqual(new Set([w.a]))
    expect(new Set(rows.map(r => r.kind))).toEqual(new Set(['queue', 'bill', 'table']))
    await expect(inMain(sql => { sql.exec("INSERT INTO resto_live_events (outlet_id, kind) VALUES (1, 'bogus')") })).rejects.toThrow()
  })
})
