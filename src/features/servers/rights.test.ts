import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROJECT } from '@/app.config'
import { accountSession, bootstrapAdmin, call, ORIGIN, PASSWORD } from '../../../tests/helpers'
import { TERMINAL_CLOSE } from './contract'
import { FRAME } from './frames'
import { RELAY_HEADERS, TERMINAL } from './relay'
import { agent as connectAgent, dbSql, HELLO, onlineServer, until } from './test-kit'

// A root shell ends at once when whoever opened it loses the right to it, whichever way.

const OWN_PASSWORD = 'Permanent-member-123!' // what accountSession leaves an account with
const KEEPS = { ...HELLO, version: '0.2.0', sessions: [] as number[] }
const relayOf = (serverId: number) => env.RELAY.getByName(String(serverId))
const change = (admin: string, id: number, body: object) => call(`/api/admin/users/${id}`, { method: 'PUT', cookie: admin, body })
const ended = (id: number) => dbSql(sql => sql.exec<{ end_reason: string | null }>('SELECT end_reason FROM srv_sessions WHERE id = ?', id).one().end_reason)

async function socket(cookie: string, path: string) {
  const response = await call(path, { cookie, headers: { Upgrade: 'websocket', Origin: ORIGIN } })
  const ws = response.webSocket
  let closed: number | null = null
  ws?.addEventListener('close', event => { closed = event.code })
  ws?.accept()
  return { status: response.status, ws: ws!, closed: () => closed }
}

async function terminal(cookie: string, serverId: number) {
  const { id } = await (await call(`/api/servers/${serverId}/sessions`, { method: 'POST', cookie })).json<{ id: number }>()
  const page = await socket(cookie, `/api/servers/${serverId}/terminal?session=${id}&cols=80&rows=24`)
  expect(page.status).toBe(101)
  return { id, ...page }
}

/** The page loses its connection: the session waits for it. */
async function drop(page: { id: number; ws: WebSocket }, serverId: number) {
  page.ws.close(4000)
  await until(() => runInDurableObject(relayOf(serverId), (_, state) => !!state.storage.kv.get<{ detachedAt: number | null }>(`session:${page.id}`)?.detachedAt))
}

/** An admin, an online server, and an account that may open terminals there. */
async function setup(role: 'member' | 'admin' = 'member') {
  const admin = await bootstrapAdmin()
  const online = await onlineServer(admin.cookie, 'Web 1', KEEPS)
  const cookie = await accountSession(admin.cookie, 'alice', role)
  const { user: { id } } = await (await call('/api/auth/me', { cookie })).json<{ user: { id: number } }>()
  if (role === 'member') expect((await call(`/api/admin/servers/${online.server.id}/access`, { method: 'POST', cookie: admin.cookie, body: { user_id: id, mode: 'root' } })).status).toBe(201)
  for (const [who, password] of [[admin.cookie, PASSWORD], [cookie, OWN_PASSWORD]]) {
    expect((await call('/api/servers/reauth', { method: 'POST', cookie: who, body: { password } })).status).toBe(200)
  }
  return { admin: admin.cookie, cookie, id, ...online }
}

const own = PROJECT.deleteOwnAccount
beforeEach(() => { PROJECT.deleteOwnAccount = true }) // "Hapus akun", off in this project today
afterEach(() => { if (own === undefined) delete PROJECT.deleteOwnAccount; else PROJECT.deleteOwnAccount = own; vi.useRealTimers() })

type Who = { admin: string; cookie: string; id: number; server: { id: number } }
const ways: [string, 'member' | 'admin', (who: Who) => Promise<Response>][] = [
  ['an admin disables the account', 'member', ({ admin, id }) => change(admin, id, { active: false })],
  ['an admin deletes the account', 'member', ({ admin, id }) => call(`/api/admin/users/${id}`, { method: 'DELETE', cookie: admin })],
  ['the owner deletes the account', 'member', ({ cookie, id }) => call('/api/auth/account', { method: 'DELETE', cookie, body: { id, confirm: 'HAPUS', password: OWN_PASSWORD } })],
  ['an admin resets the password', 'member', ({ admin, id }) => change(admin, id, { password: 'Temporary-reset-123!' })],
  ['an admin becomes a member', 'admin', ({ admin, id }) => change(admin, id, { role: 'member' })],
  ['the owner changes the password', 'member', ({ cookie }) => call('/api/auth/password', { method: 'POST', cookie, body: { currentPassword: OWN_PASSWORD, newPassword: 'Another-password-123!' } })],
  ['the owner signs out', 'member', ({ cookie }) => call('/api/auth/logout', { method: 'POST', cookie })],
  ['an admin takes the access away', 'member', ({ admin, id, server }) => call(`/api/admin/servers/${server.id}/access/${id}`, { method: 'DELETE', cookie: admin })],
]

describe('losing the right to a terminal', () => {
  it.each(ways)('closes it when %s, shown or waiting for its page', async (_, role, lose) => {
    const who = await setup(role)
    const { admin, cookie, server, agent } = who
    const shown = await terminal(cookie, server.id)
    const waiting = await terminal(cookie, server.id)
    const theirs = await terminal(admin, server.id)
    await drop(waiting, server.id)

    const response = await lose(who)
    expect([response.status, response.ok ? '' : await response.text()]).toEqual([200, ''])
    await until(() => shown.closed() === TERMINAL_CLOSE.revoked)
    for (const { id } of [shown, waiting]) {
      await until(() => agent.received(FRAME.close, id).length === 1)
      await until(async () => await ended(id) === 'forced')
    }
    // Not even with a valid login: the relay holds nothing to come back to.
    expect(await runInDurableObject(relayOf(server.id), (_, state) => [...state.storage.kv.list({ prefix: 'session:' })].map(([key]) => key))).toEqual([`session:${theirs.id}`])
    const back = await socket(cookie, `/api/servers/${server.id}/terminal?session=${waiting.id}&cols=80&rows=24&resume=1`)
    if (back.status === 101) await until(() => back.closed() === TERMINAL_CLOSE.gone)
    else expect(back.status).toBe(401)
    // Somebody else's terminal goes on.
    expect(theirs.closed()).toBeNull()
    expect(await ended(theirs.id)).toBeNull()
  })

  it('hangs up the shell when its agent, away at that moment, comes back', async () => {
    const { admin, cookie, id, server, credential, agent } = await setup()
    const page = await terminal(cookie, server.id)
    agent.ws.close(1001)
    await until(() => runInDurableObject(relayOf(server.id), (_, state) => !!state.storage.kv.get<{ agentLostAt: number | null }>(`session:${page.id}`)?.agentLostAt))
    expect((await change(admin, id, { active: false })).status).toBe(200)
    await until(() => page.closed() === TERMINAL_CLOSE.revoked)
    const back = await connectAgent(credential, { ...KEEPS, sessions: [page.id] })
    await until(() => back.received(FRAME.close, page.id).length === 1)
    expect(back.received(FRAME.resume, page.id)).toEqual([])
  })

  it('refuses a session whose right went between its claim and the relay', async () => {
    const { cookie, server, agent } = await setup()
    const { id } = await (await call(`/api/servers/${server.id}/sessions`, { method: 'POST', cookie })).json<{ id: number }>()
    await dbSql(sql => sql.exec("UPDATE srv_sessions SET started_at = ?, login_hash = 'gone' WHERE id = ?", new Date().toISOString(), id))
    const response = await relayOf(server.id).fetch(new Request(ORIGIN, { headers: {
      Upgrade: 'websocket', [RELAY_HEADERS.serverId]: String(server.id), [RELAY_HEADERS.role]: TERMINAL, [RELAY_HEADERS.sessionId]: String(id),
      [RELAY_HEADERS.login]: 'gone', [RELAY_HEADERS.linuxUser]: 'root', [RELAY_HEADERS.idleMs]: '60000', [RELAY_HEADERS.maxMs]: '60000', [RELAY_HEADERS.cols]: '80', [RELAY_HEADERS.rows]: '24',
    } }))
    response.webSocket?.accept()
    await until(() => agent.received(FRAME.close, id).length === 1)
    expect(await ended(id)).toBe('forced')
  })

  it('finds what no write told it: a login that expired', async () => {
    const { admin, cookie, id, server } = await setup()
    const page = await terminal(cookie, server.id)
    const theirs = await terminal(admin, server.id)
    await dbSql(sql => sql.exec('UPDATE auth_sessions SET expires_at = 1 WHERE user_id = ?', id))
    await runDurableObjectAlarm(relayOf(server.id))
    await until(() => page.closed() === TERMINAL_CLOSE.revoked)
    expect(await ended(page.id)).toBe('forced')
    expect(theirs.closed()).toBeNull()
  })
})
