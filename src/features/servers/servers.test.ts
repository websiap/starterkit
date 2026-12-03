import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { EnrollTicket, Server } from './contract'
import { encodeFrame, FRAME } from './frames'
import { CLOSE } from './relay'

// Phase 1: servers, enrollment of an agent, and the agent's connection to the relay, with a fake agent.

const HELLO = { version: '0.1.0', os: 'Ubuntu 24.04', arch: 'amd64', hostname: 'web-1' }

async function addServer(cookie: string, name = 'Web 1') {
  const response = await call('/api/admin/servers', { method: 'POST', cookie, body: { name } })
  expect(response.status).toBe(201)
  return response.json<EnrollTicket>()
}

const tokenOf = (ticket: EnrollTicket) => ticket.command.split(' ').at(-1)!

async function enroll(token: string) {
  const response = await call('/api/agent/enroll', { method: 'POST', body: { token }, headers: { Origin: 'https://server.example' } })
  return { status: response.status, credential: response.ok ? (await response.json<{ credential: string }>()).credential : null }
}

const connect = (credential: string) => call('/api/agent/connect', { headers: { Upgrade: 'websocket', Authorization: `Bearer ${credential}` } })

/** A connected fake agent that remembers how its socket was closed. */
async function agent(credential: string, hello: object | null = HELLO) {
  const response = await connect(credential)
  expect(response.status).toBe(101)
  const ws = response.webSocket!
  ws.accept()
  let closed: number | null = null
  const pongs: string[] = []
  ws.addEventListener('close', event => { closed = event.code })
  ws.addEventListener('message', event => { if (typeof event.data === 'string') pongs.push(event.data) })
  if (hello) ws.send(encodeFrame(FRAME.hello, 0, JSON.stringify(hello)))
  return { ws, closed: () => closed, pongs }
}

/** Waits until `check` holds (socket events and relay writes arrive asynchronously). */
async function until(check: () => boolean | Promise<boolean>, timeout = 2000) {
  const end = Date.now() + timeout
  while (!await check()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

const list = async (cookie: string) => (await call('/api/servers', { cookie })).json<Server[]>()
const serverOf = async (cookie: string, id: number) => (await list(cookie)).find(server => server.id === id)

describe('servers', () => {
  it('lets only admins add, rename, and delete servers, and shows the install command once', async () => {
    const admin = await bootstrapAdmin()
    const member = await accountSession(admin.cookie, 'alice')
    expect((await call('/api/admin/servers', { method: 'POST', cookie: member, body: { name: 'X' } })).status).toBe(403)
    expect((await call('/api/admin/servers', { method: 'POST', cookie: admin.cookie, body: { name: ' ' } })).status).toBe(400)

    const ticket = await addServer(admin.cookie)
    expect(ticket.command).toMatch(/^curl -fsSL http:\/\/example\.com\/install\.sh \| sudo sh -s [a-f0-9]{64}$/)
    expect(ticket.server).toMatchObject({ name: 'Web 1', enrolled: false, online: false })
    expect(JSON.stringify(await list(admin.cookie))).not.toContain(tokenOf(ticket))

    const renamed = await call(`/api/admin/servers/${ticket.server.id}`, { method: 'PATCH', cookie: admin.cookie, body: { name: 'Web utama' } })
    expect((await renamed.json<Server>()).name).toBe('Web utama')
    expect((await call('/api/admin/servers/999', { method: 'PATCH', cookie: admin.cookie, body: { name: 'X' } })).status).toBe(404)
    expect((await call(`/api/admin/servers/${ticket.server.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    expect(await list(admin.cookie)).toEqual([])
  })

  it('shows a member only the servers granted to them', async () => {
    const admin = await bootstrapAdmin()
    const member = await accountSession(admin.cookie, 'alice')
    const granted = await addServer(admin.cookie, 'Granted')
    await addServer(admin.cookie, 'Other')
    expect(await list(member)).toEqual([])
    const memberId = (await (await call('/api/auth/me', { cookie: member })).json<{ user: { id: number } }>()).user.id
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      state.storage.sql.exec(`INSERT INTO srv_grants (server_id, user_id, created_at) VALUES (?, ?, 'now')`, granted.server.id, memberId)
    })
    expect((await list(member)).map(server => server.name)).toEqual(['Granted'])
    expect((await list(admin.cookie)).map(server => server.name)).toEqual(['Granted', 'Other'])
  })

  it('trades a token once, never an expired one, and stores only hashes', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    expect((await enroll('not-a-token')).status).toBe(400)
    expect((await enroll('a'.repeat(64))).status).toBe(401)

    const first = await enroll(tokenOf(ticket))
    expect(first.credential).toMatch(new RegExp(`^${ticket.server.id}\\.[a-f0-9]{64}$`))
    expect((await enroll(tokenOf(ticket))).status).toBe(401)
    expect((await serverOf(admin.cookie, ticket.server.id))?.enrolled).toBe(true)

    const stored = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
      JSON.stringify(state.storage.sql.exec('SELECT * FROM srv_servers').toArray()))
    expect(stored).not.toContain(first.credential!.split('.')[1])

    const again = await (await call(`/api/admin/servers/${ticket.server.id}/token`, { method: 'POST', cookie: admin.cookie })).json<EnrollTicket>()
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => { state.storage.sql.exec('UPDATE srv_enroll_tokens SET expires_at = 0') })
    expect((await enroll(tokenOf(again))).status).toBe(401)
  })

  it('refuses an agent without a valid secret', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    const { credential } = await enroll(tokenOf(ticket))
    expect((await call('/api/agent/connect', { headers: { Upgrade: 'websocket' } })).status).toBe(401)
    expect((await connect(`${ticket.server.id}.${'0'.repeat(64)}`)).status).toBe(401)
    expect((await call('/api/agent/connect', { headers: { Authorization: `Bearer ${credential}` } })).status).toBe(426)
  })

  it('marks the server online after the hello and offline when the agent drops', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    const { credential } = await enroll(tokenOf(ticket))
    const fake = await agent(credential!)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === true)
    expect(await serverOf(admin.cookie, ticket.server.id)).toMatchObject({ hostname: 'web-1', os: 'Ubuntu 24.04', arch: 'amd64', agent_version: '0.1.0' })

    fake.ws.send('ping')
    await until(() => fake.pongs.includes('pong'))

    fake.ws.close(1000)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === false)
  })

  it('closes an agent that sends a bad hello or an unknown frame', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    const { credential } = await enroll(tokenOf(ticket))
    const badHello = await agent(credential!, { version: '' })
    await until(() => badHello.closed() === CLOSE.badFrame)
    const unknown = await agent(credential!, null)
    unknown.ws.send(new Uint8Array([99, 0, 0, 0, 0]))
    await until(() => unknown.closed() === CLOSE.badFrame)
    expect((await serverOf(admin.cookie, ticket.server.id))?.online).toBe(false)
  })

  it('keeps one connection per server: a new one replaces the old without going offline', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    const { credential } = await enroll(tokenOf(ticket))
    const first = await agent(credential!)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === true)
    const second = await agent(credential!)
    await until(() => first.closed() === CLOSE.replaced)
    await new Promise(resolve => setTimeout(resolve, 100))
    expect((await serverOf(admin.cookie, ticket.server.id))?.online).toBe(true)
    expect(second.closed()).toBeNull()
  })

  it('disconnects the agent when the server is enrolled again or deleted', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    const old = await enroll(tokenOf(ticket))
    const oldAgent = await agent(old.credential!)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === true)

    const again = await (await call(`/api/admin/servers/${ticket.server.id}/token`, { method: 'POST', cookie: admin.cookie })).json<EnrollTicket>()
    const fresh = await enroll(tokenOf(again))
    await until(() => oldAgent.closed() === CLOSE.revoked)
    expect((await connect(old.credential!)).status).toBe(401)

    const freshAgent = await agent(fresh.credential!)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === true)
    expect((await call(`/api/admin/servers/${ticket.server.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    await until(() => freshAgent.closed() === CLOSE.revoked)
    expect((await connect(fresh.credential!)).status).toBe(401)
  })

  it('serves the install script pointing at this app', async () => {
    const response = await call('/install.sh')
    expect(response.status).toBe(200)
    const script = await response.text()
    expect(script).toContain("origin='http://example.com'")
    expect(script).not.toContain('__ORIGIN__')
    expect(script).toContain('/usr/local/bin/websiap-agent enroll "$origin" "$token"')
  })
})
