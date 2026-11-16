import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { InvoiceDetail } from '@/features/gb/invoices/contract'
import type { LiveMessage } from '@/features/gb/live/contract'
import { applyTransactions } from '@/features/gb/gobiz/server'
import { ORIGIN, PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import { connectOutlet, external, inMain, setupMerchant } from './testing'

const open: WebSocket[] = []
afterEach(() => { for (const socket of open.splice(0)) socket.close(); vi.restoreAllMocks() })

/** Opens a WebSocket through the Worker and collects what it receives. */
async function connect(path: string, { cookie = '', origin = ORIGIN } = {}) {
  const response = await exports.default.fetch(new Request(ORIGIN + path, { headers: { Upgrade: 'websocket', Origin: origin, Cookie: cookie } }))
  const socket = response.webSocket
  if (!socket) return { status: response.status, messages: [] as LiveMessage[], next: async () => null }
  socket.accept()
  open.push(socket)
  const messages: (LiveMessage | string)[] = []
  socket.addEventListener('message', (event) => messages.push(event.data === 'pong' ? 'pong' : JSON.parse(event.data as string)))
  /** Waits for the next message (or null after a short while). */
  const next = async () => {
    for (let i = 0; i < 50 && !messages.length; i++) await new Promise((resolve) => setTimeout(resolve, 10))
    return messages.shift() ?? null
  }
  return { status: response.status, socket, messages, next }
}

async function member(admin: string, username: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-member-123!' } }))
}

describe('/api/live', () => {
  it('needs a session and this site as Origin', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await connect('/api/live')).status).toBe(401)
    expect((await connect('/api/live', { cookie, origin: 'https://evil.example' })).status).toBe(403)
    expect((await call('/api/live', { cookie })).status).toBe(426)
    expect((await connect('/api/live', { cookie })).status).toBe(101)
  })

  it('tells the admin about every merchant and refuses other users', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const bob = await member(admin, 'bob')
    const { merchant, credentials } = await setupMerchant(admin)
    await inMain(sql => sql.exec('DELETE FROM gb_live_events')) // changes made while setting up
    expect((await connect('/api/live', { cookie: bob })).status).toBe(403)
    const adminLive = await connect('/api/live', { cookie: admin })

    await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount: 5000 } })
    expect(await adminLive.next()).toEqual({ type: 'changed', merchants: { [merchant.id]: ['invoice'] } })
  })

  it('tells the admin when the GoBiz connection changes, with no merchant attached', async () => {
    const { cookie } = await bootstrapAdmin()
    await inMain(sql => sql.exec('DELETE FROM gb_live_events'))
    const live = await connect('/api/live', { cookie })
    await call('/api/admin/gobiz', { method: 'DELETE', cookie }) // nothing to disconnect: no change, no notice
    expect(await live.next()).toBeNull()
    await connectOutlet('G123456789')
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(env.DB.get(env.DB.idFromName('main')))
    expect(await live.next()).toEqual({ type: 'changed', merchants: {}, gobiz: true })
    await call('/api/admin/gobiz', { method: 'DELETE', cookie })
    expect(await live.next()).toEqual({ type: 'changed', merchants: {}, gobiz: true })
  })

  it('reports payments matched by the poller and callbacks queued for them', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant, credentials } = await setupMerchant(cookie)
    const invoice = (await (await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount: 5000 } })).json<{ data: { id: string; amount: number } }>()).data
    const live = await connect('/api/live', { cookie })
    // Simulate a poll that matched the payment, then let the alarm flush (as the real poller does).
    await inMain(sql => applyTransactions(sql, 'G123456789', [{ id: 'tx-1', status: 'SETTLEMENT', amount: invoice.amount, time: Date.now(), settled: Date.now() }], Date.now()))
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(env.DB.get(env.DB.idFromName('main')))
    const message = await live.next()
    expect(message).toMatchObject({ type: 'changed' })
    expect((message as { merchants: Record<string, string[]> }).merchants[merchant.id]).toEqual(expect.arrayContaining(['invoice', 'callback']))
  })

  it('answers pings without waking the object', async () => {
    const { cookie } = await bootstrapAdmin()
    const live = await connect('/api/live', { cookie })
    live.socket!.send('ping')
    expect(await live.next()).toBe('pong')
  })
})

describe('/bayar/:id/live', () => {
  it('tells a pay page about its own invoice only, and exists only for manual invoices', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant, credentials } = await setupMerchant(cookie)
    const create = async (amount: number) => (await call(`/api/admin/merchants/${merchant.id}/invoices`, { method: 'POST', cookie, body: { amount } })).json<InvoiceDetail>()
    const mine = await create(5000)
    const other = await create(6000)
    const page = await connect(`/bayar/${mine.id}/live`, { origin: 'https://anything.example' })
    expect(page.status).toBe(101)

    await call(`/api/admin/merchants/${merchant.id}/invoices/${other.id}/cancel`, { method: 'POST', cookie })
    expect(await page.next()).toBeNull()
    await call(`/api/admin/merchants/${merchant.id}/invoices/${mine.id}/cancel`, { method: 'POST', cookie })
    expect(await page.next()).toEqual({ type: 'invoice', id: mine.id, status: 'cancelled' })

    const api = (await (await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount: 7000 } })).json<{ data: { id: string } }>()).data
    expect((await connect(`/bayar/${api.id}/live`)).status).toBe(404)
  })

  it('hears an expiry decided by the alarm', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie)
    const invoice = await (await call(`/api/admin/merchants/${merchant.id}/invoices`, { method: 'POST', cookie, body: { amount: 5000 } })).json<InvoiceDetail>()
    const page = await connect(`/bayar/${invoice.id}/live`)
    // The alarm polls GoBiz first; keep the test off the network.
    const portal = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('down', { status: 503 }))
    await inMain(sql => sql.exec('UPDATE gb_invoices SET expires_at = 1 WHERE id = ?', invoice.id))
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(env.DB.get(env.DB.idFromName('main')))
    expect(await page.next()).toEqual({ type: 'invoice', id: invoice.id, status: 'expired' })
    expect(portal.mock.calls.every(([input]) => new URL(String(input instanceof Request ? input.url : input)).host === 'api.gojekapi.com')).toBe(true)
  })
})
