import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { lockOf } from '@/server/db'
import { RequestError } from '@/ui/shared'
import { accountSession, bootstrapAdmin, call, PASSWORD } from '../../../tests/helpers'
import { classifyUninstallError } from './app/ServerActions'
import { AGENT_VERSION, CAP_LINUX_USER, CAP_SELF_UNINSTALL, CAP_SELF_UPDATE, type EnrollTicket, type ServerView } from './contract'
import { FRAME } from './frames'
import { CLOSE } from './relay'
import { addServer, dbSql, enroll, HELLO, list, onlineServer, serverOf, tokenOf, until } from './test-kit'

const OLD_HELLO = { ...HELLO, version: '0.3.0', caps: [CAP_LINUX_USER, CAP_SELF_UPDATE], sessions: [] as number[] }
const NEW_HELLO = { ...HELLO, version: AGENT_VERSION, caps: [CAP_LINUX_USER, CAP_SELF_UPDATE, CAP_SELF_UNINSTALL], sessions: [] as number[] }

const viewOf = async (cookie: string, id: number) =>
  (await (await call('/api/servers', { cookie })).json<ServerView[]>()).find(server => server.id === id)

const deleteServer = (cookie: string, id: number, uninstall = false) =>
  call(`/api/admin/servers/${id}${uninstall ? '?uninstall=1' : ''}`, { method: 'DELETE', cookie })

describe('remote agent uninstall on server delete', () => {
  it('waits for agent confirmation before deleting, sends no path/command/URL, and closes with 4001', async () => {
    const admin = await bootstrapAdmin()
    const { server, agent } = await onlineServer(admin.cookie, 'Prod 1', NEW_HELLO)

    expect((await viewOf(admin.cookie, server.id))?.self_uninstall_supported).toBe(true)

    const deleting = deleteServer(admin.cookie, server.id, true)
    await until(() => agent.received(FRAME.uninstall, 0).length === 1)

    // Server MUST still exist in the list until the agent confirms.
    expect((await serverOf(admin.cookie, server.id))?.id).toBe(server.id)

    const req = JSON.parse(agent.received(FRAME.uninstall, 0)[0]!) as Record<string, unknown>
    expect(Object.keys(req)).toEqual(['id'])
    expect(typeof req.id).toBe('string')
    expect(req.path).toBeUndefined()
    expect(req.command).toBeUndefined()
    expect(req.url).toBeUndefined()

    agent.send(FRAME.uninstall, 0, JSON.stringify({ id: req.id, state: 'ok' }))
    const response = await deleting
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ deleted: true, uninstalled: true })
    expect(await list(admin.cookie)).toEqual([])
    await until(() => agent.closed() === CLOSE.revoked)
  })

  it('keeps existing immediate delete without ?uninstall=1', async () => {
    const admin = await bootstrapAdmin()
    const { server, agent } = await onlineServer(admin.cookie, 'Keep old behavior', NEW_HELLO)

    const response = await deleteServer(admin.cookie, server.id, false)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ deleted: true })
    expect(agent.received(FRAME.uninstall, 0)).toEqual([])
    expect(await list(admin.cookie)).toEqual([])
    await until(() => agent.closed() === CLOSE.revoked)
  })

  it('keeps the server when the agent reports failure, and allows retry to succeed', async () => {
    const admin = await bootstrapAdmin()
    const { server, agent } = await onlineServer(admin.cookie, 'ReadOnly', NEW_HELLO)

    const first = deleteServer(admin.cookie, server.id, true)
    await until(() => agent.received(FRAME.uninstall, 0).length === 1)
    const req1 = JSON.parse(agent.received(FRAME.uninstall, 0)[0]!) as { id: string }
    agent.send(FRAME.uninstall, 0, JSON.stringify({ id: req1.id, state: 'failed', reason: 'Folder /usr/local/bin bersifat hanya-baca.' }))

    const res1 = await first
    expect(res1.status).toBe(409)
    expect(await res1.json()).toEqual({ error: 'Folder /usr/local/bin bersifat hanya-baca.', code: 'uninstall_failed' })
    expect((await serverOf(admin.cookie, server.id))?.online).toBe(true)
    expect(agent.closed()).toBeNull()

    // Retry sends a new request id and succeeds when the agent confirms.
    const second = deleteServer(admin.cookie, server.id, true)
    await until(() => agent.received(FRAME.uninstall, 0).length === 2)
    const req2 = JSON.parse(agent.received(FRAME.uninstall, 0)[1]!) as { id: string }
    expect(req2.id).not.toBe(req1.id)
    agent.send(FRAME.uninstall, 0, JSON.stringify({ id: req2.id, state: 'ok' }))

    const res2 = await second
    expect(res2.status).toBe(200)
    expect(await list(admin.cookie)).toEqual([])
  })

  it('returns uncertain on timeout or lost connection without deleting the server', async () => {
    const admin = await bootstrapAdmin()
    const { server, agent } = await onlineServer(admin.cookie, 'Slow', NEW_HELLO)

    // Direct relay RPC timeout test (fast, deterministic).
    const relay = env.RELAY.getByName(String(server.id))
    const timedOut = await relay.uninstallAgent(server.id, 60)
    expect(timedOut.status).toBe('uncertain')
    if (timedOut.status === 'uncertain') expect(timedOut.reason).toContain('Belum bisa dipastikan')
    expect((await serverOf(admin.cookie, server.id))?.id).toBe(server.id)

    // Lost connection while waiting over HTTP.
    const deleting = deleteServer(admin.cookie, server.id, true)
    await until(() => agent.received(FRAME.uninstall, 0).length === 2)
    agent.ws.close(1000)

    const res = await deleting
    expect(res.status).toBe(504)
    const body = await res.json<{ code: string; error: string }>()
    expect(body.code).toBe('uncertain')
    expect(body.error).toContain('Belum bisa dipastikan')
    expect((await serverOf(admin.cookie, server.id))?.id).toBe(server.id)
  })

  it('refuses old agents, offline servers, missing servers, and members', async () => {
    const admin = await bootstrapAdmin()
    const member = await accountSession(admin.cookie, 'alice')
    const old = await onlineServer(admin.cookie, 'Old 0.3.0', OLD_HELLO)
    const offline = await addServer(admin.cookie, 'Offline')

    expect((await viewOf(admin.cookie, old.server.id))?.self_uninstall_supported).toBe(false)
    expect((await viewOf(admin.cookie, offline.server.id))?.self_uninstall_supported).toBe(false)

    // Member gets 403.
    expect((await deleteServer(member, old.server.id, true)).status).toBe(403)
    expect((await deleteServer(member, old.server.id, false)).status).toBe(403)

    // Missing server gets 404.
    expect((await deleteServer(admin.cookie, 9999, true)).status).toBe(404)

    // Old agent online without self_uninstall cap.
    const oldRes = await deleteServer(admin.cookie, old.server.id, true)
    expect(oldRes.status).toBe(409)
    expect(await oldRes.json()).toMatchObject({ code: 'unsupported' })
    expect(old.agent.received(FRAME.uninstall, 0)).toEqual([])
    expect((await serverOf(admin.cookie, old.server.id))?.id).toBe(old.server.id)

    // Offline server.
    const offRes = await deleteServer(admin.cookie, offline.server.id, true)
    expect(offRes.status).toBe(409)
    expect(await offRes.json()).toMatchObject({ code: 'offline' })
    expect((await serverOf(admin.cookie, offline.server.id))?.id).toBe(offline.server.id)
  })

  it('never deletes server B because of an answer from server A', async () => {
    const admin = await bootstrapAdmin()
    const a = await onlineServer(admin.cookie, 'Server A', NEW_HELLO)
    const b = await onlineServer(admin.cookie, 'Server B', NEW_HELLO)

    const deletingB = deleteServer(admin.cookie, b.server.id, true)
    await until(() => b.agent.received(FRAME.uninstall, 0).length === 1)
    const reqB = JSON.parse(b.agent.received(FRAME.uninstall, 0)[0]!) as { id: string }

    // Agent A sends ok carrying server B's exact request id.
    a.agent.send(FRAME.uninstall, 0, JSON.stringify({ id: reqB.id, state: 'ok' }))
    await new Promise(resolve => setTimeout(resolve, 100))

    // Server B must still exist!
    expect((await serverOf(admin.cookie, b.server.id))?.id).toBe(b.server.id)
    expect((await serverOf(admin.cookie, a.server.id))?.id).toBe(a.server.id)

    // Confirming from server B's own agent deletes only server B.
    b.agent.send(FRAME.uninstall, 0, JSON.stringify({ id: reqB.id, state: 'ok' }))
    expect((await deletingB).status).toBe(200)
    expect((await serverOf(admin.cookie, b.server.id))).toBeUndefined()
    expect((await serverOf(admin.cookie, a.server.id))?.id).toBe(a.server.id)
  })

  it('guards against active updates, pending reinstalls, two admins at once, and update during uninstall', async () => {
    const admin = await bootstrapAdmin()
    const { server, agent } = await onlineServer(admin.cookie, 'Raced', { ...NEW_HELLO, version: '0.3.9' })
    expect((await call('/api/servers/reauth', { method: 'POST', cookie: admin.cookie, body: { password: PASSWORD } })).status).toBe(200)

    // Active update blocks uninstall.
    await dbSql(sql => {
      sql.exec(
        `INSERT INTO srv_agent_updates (server_id, server_name, actor_name, from_version, to_version, status, started_at)
         VALUES (?, 'Raced', 'owner', '0.3.9', ?, 'requested', ?)`,
        server.id, AGENT_VERSION, new Date().toISOString(),
      )
    })
    const duringUpdate = await deleteServer(admin.cookie, server.id, true)
    expect(duringUpdate.status).toBe(409)
    expect(await duringUpdate.json()).toMatchObject({ code: 'updating' })
    expect(agent.received(FRAME.uninstall, 0)).toEqual([])
    await dbSql(sql => { sql.exec(`UPDATE srv_agent_updates SET status = 'failed', finished_at = ?`, new Date().toISOString()) })

    // Pending reinstall blocks uninstall.
    const reinstallTicket = await (await call(`/api/admin/servers/${server.id}/token`, { method: 'POST', cookie: admin.cookie })).json<EnrollTicket>()
    await enroll(tokenOf(reinstallTicket))
    const duringReinstall = await deleteServer(admin.cookie, server.id, true)
    expect(duringReinstall.status).toBe(409)
    expect(await duringReinstall.json()).toMatchObject({ code: 'pending_reinstall' })
    expect(agent.received(FRAME.uninstall, 0)).toEqual([])
    await dbSql(sql => { sql.exec('UPDATE srv_servers SET pending_secret_hash = NULL WHERE id = ?', server.id) })

    // Two admins at once: second gets 409 busy; update during uninstall also gets 409.
    const first = deleteServer(admin.cookie, server.id, true)
    await until(() => agent.received(FRAME.uninstall, 0).length === 1)
    const req = JSON.parse(agent.received(FRAME.uninstall, 0)[0]!) as { id: string }

    const second = await deleteServer(admin.cookie, server.id, true)
    expect(second.status).toBe(409)
    expect(await second.json()).toMatchObject({ code: 'busy' })

    const updateDuringUninstall = await call(`/api/admin/servers/${server.id}/update-agent`, { method: 'POST', cookie: admin.cookie })
    expect(updateDuringUninstall.status).toBe(409)

    agent.send(FRAME.uninstall, 0, JSON.stringify({ id: req.id, state: 'ok' }))
    expect((await first).status).toBe(200)
  })

  it('handles a second connection replacing the old socket and ignores stale replies', async () => {
    const admin = await bootstrapAdmin()
    const { server, credential, agent: firstAgent } = await onlineServer(admin.cookie, 'Reconnect', NEW_HELLO)

    const deleting = deleteServer(admin.cookie, server.id, true)
    await until(() => firstAgent.received(FRAME.uninstall, 0).length === 1)
    const req = JSON.parse(firstAgent.received(FRAME.uninstall, 0)[0]!) as { id: string }

    // Second connection replaces firstAgent while uninstall is in flight.
    const secondConn = await call('/api/agent/connect', { headers: { Upgrade: 'websocket', Authorization: `Bearer ${credential}` } })
    const secondWs = secondConn.webSocket!
    secondWs.accept()
    secondWs.send(encodeHello(NEW_HELLO))
    await until(() => firstAgent.closed() === CLOSE.replaced)

    const res = await deleting
    expect(res.status).toBe(504)
    expect(await res.json()).toMatchObject({ code: 'uncertain' })
    expect((await serverOf(admin.cookie, server.id))?.id).toBe(server.id)

    // Even if the new connection sends ok with the old requestId, it is ignored (not deleted).
    secondWs.send(encodeUninstallOk(req.id))
    await new Promise(resolve => setTimeout(resolve, 80))
    expect((await serverOf(admin.cookie, server.id))?.id).toBe(server.id)
  })

  it('persists uninstall state across hibernation and returns 404 if deleted meanwhile', async () => {
    const admin = await bootstrapAdmin()
    const { server, agent } = await onlineServer(admin.cookie, 'Hibernate', NEW_HELLO)
    const relay = env.RELAY.getByName(String(server.id))

    // Simulate a relay that woke from hibernation with persisted PendingUninstall and no in-memory waiter.
    const connId = await runInDurableObject(relay, (_, state) => {
      const sock = state.getWebSockets('agent')[0]!
      const att = sock.deserializeAttachment() as { connId: string }
      return att.connId
    })
    const requestId = 'hibernated-req-1'
    await runInDurableObject(relay, async (_, state) => {
      await state.storage.put('uninstall', { requestId, serverId: server.id, connId, startedAt: Date.now(), state: 'pending' })
    })
    // Wrong requestId is ignored.
    agent.send(FRAME.uninstall, 0, JSON.stringify({ id: 'wrong-id', state: 'ok' }))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect((await relay.uninstallStatus(server.id, requestId)).status).toBe('uncertain')

    // Matching requestId lands cleanly in storage.
    agent.send(FRAME.uninstall, 0, JSON.stringify({ id: requestId, state: 'ok' }))
    await until(async () => (await relay.uninstallStatus(server.id, requestId)).status === 'ok')

    // Wrong server id never sees server's ok.
    expect((await relay.uninstallStatus(server.id + 1, requestId)).status).toBe('uncertain')

    // Clear storage, start uninstall, delete server meanwhile from another admin, then agent answers ok -> 404.
    await runInDurableObject(relay, async (_, state) => { await state.storage.delete('uninstall') })
    const deleting = deleteServer(admin.cookie, server.id, true)
    await until(() => agent.received(FRAME.uninstall, 0).length === 1)
    const req = JSON.parse(agent.received(FRAME.uninstall, 0)[0]!) as { id: string }

    // Another admin deletes the server without uninstall while the first is waiting.
    expect((await deleteServer(admin.cookie, server.id, false)).status).toBe(200)
    agent.send(FRAME.uninstall, 0, JSON.stringify({ id: req.id, state: 'ok' }))
    const firstRes = await deleting
    expect([404, 504]).toContain(firstRes.status)
    expect(await list(admin.cookie)).toEqual([])
    const leftover = await runInDurableObject(relay, (_, state) => state.storage.get('uninstall'))
    expect(leftover).toBeUndefined()
  })

  it('reports removed_not_deleted and disconnects the relay when serversDelete fails under backup lock after ok', async () => {
    const admin = await bootstrapAdmin()
    const { server, agent } = await onlineServer(admin.cookie, 'Locked', NEW_HELLO)
    const relay = env.RELAY.getByName(String(server.id))
    const main = env.DB.get(env.DB.idFromName('main'))

    const deleting = deleteServer(admin.cookie, server.id, true)
    await until(() => agent.received(FRAME.uninstall, 0).length === 1)
    const req = JSON.parse(agent.received(FRAME.uninstall, 0)[0]!) as { id: string }

    // Hold the real backup write lock so serversDelete throws DbBusy after the agent confirms ok.
    const lock = await runInDurableObject(main, instance => lockOf(instance))
    const previousWait = lock.limits.writeWaitMs
    lock.limits.writeWaitMs = 30
    const held = await runInDurableObject(main, instance => lockOf(instance).acquire())
    if ('error' in held) throw new Error(held.error)

    try {
      agent.send(FRAME.uninstall, 0, JSON.stringify({ id: req.id, state: 'ok' }))
      const response = await deleting
      expect(response.status).toBe(503)
      const body = await response.json<{ code: string; error: string }>()
      expect(body.code).toBe('removed_not_deleted')
      expect(body.error).toContain('Agent sudah dicopot')
      expect(body.error).toContain('Hapus dari aplikasi saja')

      // Relay state is cleared and agent socket closed with 4001 even though the DB row still exists.
      await until(() => agent.closed() === CLOSE.revoked)
      const leftover = await runInDurableObject(relay, (_, state) => state.storage.get('uninstall'))
      expect(leftover).toBeUndefined()
      expect((await serverOf(admin.cookie, server.id))?.id).toBe(server.id)
    } finally {
      lock.limits.writeWaitMs = previousWait
      await runInDurableObject(main, () => held.release())
    }

    // After the lock clears, "Hapus dari aplikasi saja" deletes the remaining row cleanly.
    expect((await deleteServer(admin.cookie, server.id, false)).status).toBe(200)
    expect(await list(admin.cookie)).toEqual([])
  })

  it('classifies unknown codes, 5xx errors, and network failures as uncertain instead of failed', () => {
    expect(classifyUninstallError(new RequestError('boom', 502, {}))).toMatchObject({ code: 'uncertain' })
    expect(classifyUninstallError(new RequestError('fail', 500, { code: 'something_else' }))).toMatchObject({ code: 'uncertain' })
    expect(classifyUninstallError(new TypeError('Koneksi terputus.'))).toMatchObject({ code: 'uncertain' })
    expect(classifyUninstallError(new RequestError('not deleted', 503, { code: 'removed_not_deleted' }))).toMatchObject({
      code: 'removed_not_deleted',
      message: 'not deleted',
    })
    expect(classifyUninstallError(new RequestError('read-only', 409, { code: 'uninstall_failed' }))).toMatchObject({
      code: 'uninstall_failed',
      message: 'read-only',
    })
    expect(classifyUninstallError(new RequestError('missing', 404, {}))).toMatchObject({ code: 'not_found' })
  })
})

import { encodeFrame } from './frames'
const encodeHello = (hello: object) => encodeFrame(FRAME.hello, 0, JSON.stringify(hello))
const encodeUninstallOk = (id: string) => encodeFrame(FRAME.uninstall, 0, JSON.stringify({ id, state: 'ok' }))
