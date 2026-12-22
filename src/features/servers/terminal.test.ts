import { abortAllDurableObjects, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountSession, bootstrapAdmin, call, cookieOf, ORIGIN, PASSWORD } from '../../../tests/helpers'
import { RESUME_MS, TERMINAL_CLOSE, type ResumableSession, type ServerDetail, type TerminalEvent, type TerminalSession } from './contract'
import { FRAME } from './frames'
import { agent as connectAgent, dbSql, HELLO, onlineServer, until } from './test-kit'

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

/** Comes back to a session, as a page does after a lost connection (`received`: output bytes it has) or a reload. */
async function resume(cookie: string, serverId: number, sessionId: number, received?: number) {
  const query = received === undefined ? '' : `&received=${received}`
  const response = await call(`/api/servers/${serverId}/terminal?session=${sessionId}&cols=100&rows=30&resume=1${query}`, { cookie, headers: { Upgrade: 'websocket', Origin: ORIGIN } })
  expect(response.status).toBe(101)
  const ws = response.webSocket!
  let output = ''
  const events: TerminalEvent[] = []
  let closed: number | null = null
  ws.addEventListener('message', event => {
    if (typeof event.data === 'string') events.push(JSON.parse(event.data))
    else output += new TextDecoder().decode(event.data as ArrayBuffer)
  })
  ws.addEventListener('close', event => { closed = event.code })
  ws.accept()
  return { ws, events, output: () => output, closed: () => closed }
}

/** The page's connection breaks: anything but a close with 1000. */
async function drop(page: { id: number; ws: WebSocket }, serverId: number) {
  page.ws.close(4000)
  await until(() => runInDurableObject(env.RELAY.getByName(String(serverId)), (_, state) => !!state.storage.kv.get<{ detachedAt: number | null }>(`session:${page.id}`)?.detachedAt))
}

const sessionRow = (id: number) => dbSql(sql => sql.exec<TerminalSession>('SELECT * FROM srv_sessions WHERE id = ?', id).toArray()[0])

async function adminWithServer(hello: object = HELLO) {
  const admin = await bootstrapAdmin()
  const online = await onlineServer(admin.cookie, 'Web 1', hello)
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

describe('resuming a terminal', () => {
  it('keeps the shell while the page is away and sends it only the output it missed', async () => {
    const { admin, server, agent } = await adminWithServer()
    const page = await terminal(admin.cookie, server.id)
    agent.send(FRAME.data, page.id, 'before ')
    await until(() => page.output() === 'before ')
    await drop(page, server.id)
    agent.send(FRAME.data, page.id, 'missed ')
    await dbSql(sql => sql.exec('DELETE FROM srv_reauth')) // no new password confirmation needed

    const back = await resume(admin.cookie, server.id, page.id, 'before '.length)
    await until(() => back.output() === 'missed ')
    expect(back.events).toEqual([{ t: 'resumed', at: 7, replay: 7, reset: false }])
    expect(agent.received(FRAME.close, page.id)).toEqual([])
    expect(agent.received(FRAME.open, page.id)).toHaveLength(1)
    await until(() => agent.received(FRAME.resize, page.id).length === 1)
    back.ws.send(new TextEncoder().encode('ls\r'))
    await until(() => agent.received(FRAME.data, page.id).join('') === 'ls\r')
    agent.send(FRAME.data, page.id, 'after')
    await until(() => back.output() === 'missed after')
    expect((await sessionRow(page.id)).ended_at).toBeNull()
  })

  it('replays everything kept after a reload, from a line start when the beginning is gone', async () => {
    const { admin, server, agent } = await adminWithServer()
    const page = await terminal(admin.cookie, server.id)
    agent.send(FRAME.data, page.id, 'short')
    await until(() => page.output() === 'short')
    await drop(page, server.id)
    const back = await resume(admin.cookie, server.id, page.id)
    await until(() => back.output() === 'short')
    expect(back.events).toEqual([{ t: 'resumed', at: 0, replay: 5, reset: true }])

    const line = 'x'.repeat(999) + '\n'
    for (let i = 0; i < 40; i++) agent.send(FRAME.data, page.id, line.repeat(10))
    await until(() => back.output().length === 5 + 400_000)
    // Its first bytes are no longer kept, so a page that has only those starts over.
    const late = await resume(admin.cookie, server.id, page.id, 5)
    await until(() => late.output().length > 0)
    expect(late.events[0]).toMatchObject({ t: 'resumed', reset: true })
    expect(late.output().length).toBeGreaterThan(250_000)
    expect(late.output().length % 1000).toBe(0)
    expect(late.output().startsWith('x'.repeat(999) + '\n')).toBe(true)
  })

  it('takes over from a connection that died unnoticed', async () => {
    const { admin, server, agent } = await adminWithServer()
    const page = await terminal(admin.cookie, server.id)
    const back = await resume(admin.cookie, server.id, page.id, 0)
    await until(() => page.closed() === TERMINAL_CLOSE.takenOver)
    agent.send(FRAME.data, page.id, 'hi')
    await until(() => back.output() === 'hi')
    expect(page.output()).toBe('')
    expect((await sessionRow(page.id)).ended_at).toBeNull()
  })

  it('refuses another user, another login session, and lost access', async () => {
    const { admin, server } = await adminWithServer()
    const member = await accountSession(admin.cookie, 'alice')
    const { id: aliceId } = await dbSql(sql => sql.exec<{ id: number }>("SELECT id FROM users WHERE username = 'alice'").one())
    await dbSql(sql => sql.exec('INSERT INTO srv_grants (server_id, user_id, created_at) VALUES (?, ?, ?)', server.id, aliceId, new Date().toISOString()))
    const page = await terminal(admin.cookie, server.id)
    await drop(page, server.id)
    const other = await resume(member, server.id, page.id)
    await until(() => other.closed() === TERMINAL_CLOSE.gone)

    // The same admin signed in elsewhere: another login session.
    const username = await dbSql(sql => sql.exec<{ username: string }>("SELECT username FROM users WHERE role = 'admin'").one().username)
    const login = await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } })
    expect(login.status).toBe(200)
    const elsewhere = await resume(cookieOf(login), server.id, page.id)
    await until(() => elsewhere.closed() === TERMINAL_CLOSE.gone)

    expect((await reauth(member, 'Permanent-member-123!')).status).toBe(200)
    const theirs = await terminal(member, server.id)
    await drop(theirs, server.id)
    await dbSql(sql => sql.exec('DELETE FROM srv_grants'))
    const revoked = await resume(member, server.id, theirs.id)
    await until(() => revoked.closed() === TERMINAL_CLOSE.gone)
    // Still there for the one who opened it.
    const back = await resume(admin.cookie, server.id, page.id)
    await until(() => back.events.length === 1)
  })

  it('lists the running sessions of this login session only', async () => {
    const { admin, server } = await adminWithServer()
    const resumable = (cookie: string) => call(`/api/servers/${server.id}/resumable`, { cookie })
    const ids = async (cookie: string) => (await (await resumable(cookie)).json<ResumableSession[]>()).map(({ id, connected }) => ({ id, connected }))
    expect(await ids(admin.cookie)).toEqual([])
    const away = await terminal(admin.cookie, server.id)
    const shown = await terminal(admin.cookie, server.id)
    await drop(away, server.id)
    expect(await ids(admin.cookie)).toEqual([{ id: shown.id, connected: true }, { id: away.id, connected: false }])

    const username = await dbSql(sql => sql.exec<{ username: string }>("SELECT username FROM users WHERE role = 'admin'").one().username)
    const elsewhere = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
    expect(await ids(elsewhere)).toEqual([])
    expect((await resumable(await accountSession(admin.cookie, 'alice'))).status).toBe(404)

    shown.ws.close(1000)
    await until(async () => (await ids(admin.cookie)).length === 1)
  })

  it('ends a session nobody comes back to, by time, by an admin, or with the agent', async () => {
    const { admin, server, agent } = await adminWithServer()
    const forced = await terminal(admin.cookie, server.id)
    await drop(forced, server.id)
    expect((await call(`/api/admin/servers/${server.id}/sessions/${forced.id}/close`, { method: 'POST', cookie: admin.cookie })).status).toBe(200)
    await until(() => agent.received(FRAME.close, forced.id).length === 1)
    expect((await sessionRow(forced.id)).end_reason).toBe('forced')

    const abandoned = await terminal(admin.cookie, server.id)
    agent.send(FRAME.data, abandoned.id, 'x')
    await until(() => abandoned.output() === 'x')
    await drop(abandoned, server.id)
    const relay = env.RELAY.getByName(String(server.id))
    const start = Date.now()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(start + RESUME_MS - 5000)
    await runDurableObjectAlarm(relay)
    expect(agent.received(FRAME.close, abandoned.id)).toEqual([])
    vi.setSystemTime(start + RESUME_MS + 1000)
    await runDurableObjectAlarm(relay)
    await until(() => agent.received(FRAME.close, abandoned.id).length === 1)
    expect((await sessionRow(abandoned.id)).end_reason).toBe('closed')
    vi.useRealTimers()
    const gone = await resume(admin.cookie, server.id, abandoned.id)
    await until(() => gone.closed() === TERMINAL_CLOSE.gone)

    expect((await reauth(admin.cookie)).status).toBe(200)
    const last = await terminal(admin.cookie, server.id)
    await drop(last, server.id)
    agent.ws.close(1000)
    await until(async () => (await sessionRow(last.id)).end_reason === 'agent_lost')
    const left = await runInDurableObject(relay, (_, state) => [...state.storage.kv.list()].map(([key]) => key).filter(key => key !== 'watch'))
    expect(left).toEqual([])
  })
})

describe('an agent that loses its connection', () => {
  const KEEPS = { ...HELLO, version: '0.2.0', sessions: [] as number[] }
  const saved = (serverId: number, sessionId: number) => runInDurableObject(env.RELAY.getByName(String(serverId)), (_, state) =>
    state.storage.kv.get<{ agentLostAt: number | null }>(`session:${sessionId}`))
  const lost = (serverId: number, sessionId: number) => until(async () => !!(await saved(serverId, sessionId))?.agentLostAt)

  it('keeps the session, tells the page, and goes on where the output stopped', async () => {
    const { admin, server, credential, agent } = await adminWithServer(KEEPS)
    const page = await terminal(admin.cookie, server.id)
    agent.send(FRAME.data, page.id, 'before ')
    await until(() => page.output() === 'before ')
    agent.ws.close(1001)
    await until(() => page.events.length === 1)
    expect(page.events).toEqual([{ t: 'agent', connected: false }])
    page.ws.send(new TextEncoder().encode('never sent\r'))
    page.ws.send(JSON.stringify({ t: 'resize', cols: 111, rows: 33 }))

    const back = await connectAgent(credential, { ...KEEPS, sessions: [page.id] })
    await until(() => back.received(FRAME.resume, page.id).length === 1)
    expect(JSON.parse(back.received(FRAME.resume, page.id)[0])).toEqual({ from: 7, cols: 111, rows: 33 })
    back.send(FRAME.resume, page.id, JSON.stringify({ at: 7 }))
    back.send(FRAME.data, page.id, 'missed')
    await until(() => page.output() === 'before missed')
    expect(page.events.at(-1)).toEqual({ t: 'agent', connected: true })
    page.ws.send(new TextEncoder().encode('ls\r'))
    await until(() => back.received(FRAME.data, page.id).length > 0)
    expect(back.received(FRAME.data, page.id)).toEqual(['ls\r'])
    expect(page.closed()).toBeNull()
    expect((await sessionRow(page.id)).ended_at).toBeNull()
  })

  it('keeps the session when the agent reconnects before its old socket is noticed gone', async () => {
    const { admin, server, credential } = await adminWithServer(KEEPS)
    const page = await terminal(admin.cookie, server.id)
    const back = await connectAgent(credential, { ...KEEPS, sessions: [page.id] })
    await until(() => back.received(FRAME.resume, page.id).length === 1)
    back.send(FRAME.resume, page.id, JSON.stringify({ at: 0 }))
    await until(() => page.events.length === 2)
    expect(page.events).toEqual([{ t: 'agent', connected: false }, { t: 'agent', connected: true }])
    expect((await sessionRow(page.id)).ended_at).toBeNull()
  })

  it('clears the page when output was lost for good', async () => {
    const { admin, server, credential, agent } = await adminWithServer(KEEPS)
    const page = await terminal(admin.cookie, server.id)
    agent.ws.close(1001)
    await lost(server.id, page.id)
    const back = await connectAgent(credential, { ...KEEPS, sessions: [page.id] })
    await until(() => back.received(FRAME.resume, page.id).length === 1)
    back.send(FRAME.resume, page.id, JSON.stringify({ at: 5000 }))
    back.send(FRAME.data, page.id, 'tail')
    await until(() => page.output() === 'tail')
    expect(page.events).toContainEqual({ t: 'resumed', at: 5000, replay: 0, reset: true })
    const again = await resume(admin.cookie, server.id, page.id, 5002)
    await until(() => again.output() === 'il')
  })

  it('ends sessions the agent no longer has, and hangs up shells that ended here meanwhile', async () => {
    const { admin, server, credential, agent } = await adminWithServer(KEEPS)
    const gone = await terminal(admin.cookie, server.id)
    const forced = await terminal(admin.cookie, server.id)
    agent.ws.close(1001)
    await lost(server.id, forced.id)
    expect((await call(`/api/admin/servers/${server.id}/sessions/${forced.id}/close`, { method: 'POST', cookie: admin.cookie })).status).toBe(200)
    const back = await connectAgent(credential, { ...KEEPS, sessions: [forced.id] })
    await until(() => back.received(FRAME.close, forced.id).length === 1)
    await until(() => gone.closed() === TERMINAL_CLOSE.agentLost)
    expect((await sessionRow(gone.id)).end_reason).toBe('agent_lost')
    expect((await sessionRow(forced.id)).end_reason).toBe('forced')
    expect(back.received(FRAME.resume, forced.id)).toEqual([])
  })

  it('gives up on an agent that stays away', async () => {
    const { admin, server, agent } = await adminWithServer(KEEPS)
    const page = await terminal(admin.cookie, server.id)
    agent.ws.close(1001)
    await lost(server.id, page.id)
    const relay = env.RELAY.getByName(String(server.id))
    const start = Date.now()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(start + RESUME_MS - 5000)
    await runDurableObjectAlarm(relay)
    expect(page.closed()).toBeNull()
    vi.setSystemTime(start + RESUME_MS + 1000)
    await runDurableObjectAlarm(relay)
    await until(() => page.closed() === TERMINAL_CLOSE.agentLost)
    expect((await sessionRow(page.id)).end_reason).toBe('agent_lost')
  })

  it('survives a restart of the app: every socket gone, unsaved output sent again', async () => {
    const { admin, server, credential, agent } = await adminWithServer(KEEPS)
    const page = await terminal(admin.cookie, server.id)
    agent.send(FRAME.data, page.id, 'not saved yet')
    await until(() => page.output() === 'not saved yet')
    await abortAllDurableObjects()

    // The page is back before the agent, with more output than the relay remembers.
    const back = await resume(admin.cookie, server.id, page.id, 13)
    await until(() => back.events.length === 2)
    expect(back.events).toEqual([{ t: 'resumed', at: 0, replay: 0, reset: true }, { t: 'agent', connected: false }])
    const again = await connectAgent(credential, { ...KEEPS, sessions: [page.id] })
    await until(() => again.received(FRAME.resume, page.id).length === 1)
    expect(JSON.parse(again.received(FRAME.resume, page.id)[0])).toMatchObject({ from: 0 })
    again.send(FRAME.resume, page.id, JSON.stringify({ at: 0 }))
    again.send(FRAME.data, page.id, 'not saved yet, and more')
    await until(() => back.output() === 'not saved yet, and more')
    expect((await sessionRow(page.id)).ended_at).toBeNull()
  })
})
