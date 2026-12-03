import { runDurableObjectAlarm } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountSession, bootstrapAdmin, call, ORIGIN, PASSWORD } from '../../../tests/helpers'
import { TERMINAL_CLOSE, type ServerDetail, type TerminalEvent, type TerminalSession } from './contract'
import { FRAME } from './frames'
import { dbSql, onlineServer, until } from './test-kit'

// Phase 3: a terminal in the browser, through the relay, with a fake agent.

const reauth = (cookie: string, password = PASSWORD) => call('/api/servers/reauth', { method: 'POST', cookie, body: { password } })
const createSession = (cookie: string, serverId: number) => call(`/api/servers/${serverId}/sessions`, { method: 'POST', cookie })
const openSocket = (cookie: string, serverId: number, sessionId: number, origin = ORIGIN) =>
  call(`/api/servers/${serverId}/terminal?session=${sessionId}&cols=80&rows=24`, { cookie, headers: { Upgrade: 'websocket', Origin: origin } })

/** A terminal page: its socket, the bytes and events it received, and how it was closed. */
async function terminal(cookie: string, serverId: number) {
  const created = await createSession(cookie, serverId)
  expect(created.status).toBe(201)
  const { id } = await created.json<{ id: number }>()
  const response = await openSocket(cookie, serverId, id)
  expect(response.status).toBe(101)
  const ws = response.webSocket!
  ws.accept()
  let output = ''
  const events: TerminalEvent[] = []
  let closed: number | null = null
  ws.addEventListener('message', event => {
    if (typeof event.data === 'string') { if (event.data !== 'pong') events.push(JSON.parse(event.data)) }
    else output += new TextDecoder().decode(event.data as ArrayBuffer)
  })
  ws.addEventListener('close', event => { closed = event.code })
  return { id, ws, events, output: () => output, closed: () => closed }
}

const sessionRow = (id: number) => dbSql(sql => sql.exec<TerminalSession>('SELECT * FROM srv_sessions WHERE id = ?', id).toArray()[0])

async function adminWithServer() {
  const admin = await bootstrapAdmin()
  const online = await onlineServer(admin.cookie)
  expect((await reauth(admin.cookie)).status).toBe(200)
  return { admin, ...online }
}

afterEach(() => { vi.useRealTimers() })

describe('terminal', () => {
  it('asks for the password first, and holds the confirmation for this login session', async () => {
    const admin = await bootstrapAdmin()
    const { server } = await onlineServer(admin.cookie)
    expect(await (await call('/api/servers/reauth', { cookie: admin.cookie })).json()).toEqual({ until: null })
    const refused = await createSession(admin.cookie, server.id)
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({ code: 'reauth' })
    expect((await reauth(admin.cookie, 'Wrong-password-123!')).status).toBe(400)
    const confirmed = await (await reauth(admin.cookie)).json<{ until: number }>()
    expect(confirmed.until).toBeGreaterThan(Date.now() + 9 * 60_000)
    expect((await (await call('/api/servers/reauth', { cookie: admin.cookie })).json<{ until: number }>()).until).toBe(confirmed.until)
    expect((await createSession(admin.cookie, server.id)).status).toBe(201)
  })

  it('refuses a server the member was not granted, and an offline server', async () => {
    const { admin, server, agent } = await adminWithServer()
    const member = await accountSession(admin.cookie, 'alice')
    expect((await reauth(member, 'Permanent-member-123!')).status).toBe(200)
    expect((await createSession(member, server.id)).status).toBe(404)
    agent.ws.close(1000)
    await until(async () => (await createSession(admin.cookie, server.id)).status === 409)
  })

  it('claims a session once, from this site only', async () => {
    const { admin, server } = await adminWithServer()
    const { id } = await (await createSession(admin.cookie, server.id)).json<{ id: number }>()
    expect((await openSocket(admin.cookie, server.id, id, 'https://evil.example')).status).toBe(403)
    expect((await openSocket(admin.cookie, server.id, id + 1)).status).toBe(404)
    expect((await openSocket(admin.cookie, server.id, id)).status).toBe(101)
    expect((await openSocket(admin.cookie, server.id, id)).status).toBe(404)
  })

  it('passes bytes both ways, resizes, and ends when the shell exits', async () => {
    const { admin, server, agent } = await adminWithServer()
    const page = await terminal(admin.cookie, server.id)
    await until(() => agent.received(FRAME.open, page.id).length === 1)
    expect(JSON.parse(agent.received(FRAME.open, page.id)[0])).toEqual({ cols: 80, rows: 24 })
    expect((await sessionRow(page.id)).started_at).not.toBeNull()
    const detail = await (await call(`/api/servers/${server.id}`, { cookie: admin.cookie })).json<ServerDetail>()
    expect(detail.sessions.map(session => session.id)).toEqual([page.id])

    agent.send(FRAME.data, page.id, 'root@web-1:~# ')
    await until(() => page.output() === 'root@web-1:~# ')
    page.ws.send(new TextEncoder().encode('uptime\r'))
    await until(() => agent.received(FRAME.data, page.id).join('') === 'uptime\r')
    page.ws.send(JSON.stringify({ t: 'resize', cols: 120, rows: 40 }))
    await until(() => agent.received(FRAME.resize, page.id).length === 1)
    expect(JSON.parse(agent.received(FRAME.resize, page.id)[0])).toEqual({ cols: 120, rows: 40 })

    agent.send(FRAME.exit, page.id, JSON.stringify({ code: 0 }))
    await until(() => page.closed() === 1000)
    expect(page.events).toEqual([{ t: 'exit', code: 0 }])
    expect(await sessionRow(page.id)).toMatchObject({ end_reason: 'exit' })
    expect(agent.received(FRAME.close, page.id)).toEqual([])
  })

  it('hangs up the shell when the page closes', async () => {
    const { admin, server, agent } = await adminWithServer()
    const page = await terminal(admin.cookie, server.id)
    page.ws.close(1000)
    await until(() => agent.received(FRAME.close, page.id).length === 1)
    await until(async () => (await sessionRow(page.id)).end_reason === 'closed')
  })

  it('lets an admin close a running session, never a member', async () => {
    const { admin, server, agent } = await adminWithServer()
    const page = await terminal(admin.cookie, server.id)
    const member = await accountSession(admin.cookie, 'alice')
    expect((await call(`/api/admin/servers/${server.id}/sessions/${page.id}/close`, { method: 'POST', cookie: member })).status).toBe(403)
    expect((await call(`/api/admin/servers/${server.id}/sessions/${page.id}/close`, { method: 'POST', cookie: admin.cookie })).status).toBe(200)
    await until(() => page.closed() === TERMINAL_CLOSE.forced)
    expect(agent.received(FRAME.close, page.id)).toHaveLength(1)
    expect(await sessionRow(page.id)).toMatchObject({ end_reason: 'forced' })
    expect((await call(`/api/admin/servers/${server.id}/sessions/${page.id}/close`, { method: 'POST', cookie: admin.cookie })).status).toBe(404)
  })

  it('closes every terminal when the agent drops', async () => {
    const { admin, server, agent } = await adminWithServer()
    const first = await terminal(admin.cookie, server.id)
    const second = await terminal(admin.cookie, server.id)
    agent.ws.close(1000)
    await until(() => first.closed() === TERMINAL_CLOSE.agentLost && second.closed() === TERMINAL_CLOSE.agentLost)
    expect((await sessionRow(first.id)).end_reason).toBe('agent_lost')
    expect((await sessionRow(second.id)).end_reason).toBe('agent_lost')
  })

  it('closes a session without input after the idle limit, and any session after the maximum', async () => {
    const { admin, server } = await adminWithServer()
    const relay = env.RELAY.getByName(String(server.id))
    const quiet = await terminal(admin.cookie, server.id)
    const busy = await terminal(admin.cookie, server.id)
    const start = Date.now()
    vi.useFakeTimers({ toFake: ['Date'] })

    vi.setSystemTime(start + 20 * 60_000)
    busy.ws.send(new TextEncoder().encode('ls\r'))
    await new Promise(resolve => setTimeout(resolve, 50))
    vi.setSystemTime(start + 31 * 60_000)
    await runDurableObjectAlarm(relay)
    await until(() => quiet.closed() === TERMINAL_CLOSE.idle)
    expect(busy.closed()).toBeNull()
    expect((await sessionRow(quiet.id)).end_reason).toBe('idle')

    // Keep typing every 20 minutes: the 8-hour maximum still ends it.
    for (let minute = 40; minute < 8 * 60; minute += 20) {
      vi.setSystemTime(start + minute * 60_000)
      busy.ws.send(new TextEncoder().encode('\r'))
    }
    await new Promise(resolve => setTimeout(resolve, 50))
    vi.setSystemTime(start + 8 * 3_600_000 + 1000)
    await runDurableObjectAlarm(relay)
    await until(() => busy.closed() === TERMINAL_CLOSE.max)
    expect((await sessionRow(busy.id)).end_reason).toBe('max')
  })
})
