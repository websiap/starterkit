import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountSession, bootstrapAdmin, call, ORIGIN, PASSWORD } from '../../../tests/helpers'
import { lockOf } from '@/server/db'
import { contextOf } from '@/server/plugin'
import { recordingPrefix, type HistoryDeletePreview, type HistoryDeleteResult, type HistoryDeletionEntry, type SessionHistoryEntry } from './contract'
import { FRAME } from './frames'
import { LATE_CHUNK_GRACE_MS, purgeRecordings } from './recordings'
import { dbSql, onlineServer, until } from './test-kit'

const DAY = 24 * 60 * 60 * 1000
const MEMBER_PASSWORD = 'Permanent-member-123!'
const reauth = (cookie: string, password: string) => call('/api/servers/reauth', { method: 'POST', cookie, body: { password } })
const userIdOf = async (cookie: string) => (await (await call('/api/auth/me', { cookie })).json<{ user: { id: number } }>()).user.id
const grant = (cookie: string, serverId: number, userId: number) =>
  call(`/api/admin/servers/${serverId}/access`, { method: 'POST', cookie, body: { user_id: userId, mode: 'root' } })
const ended = (sessionId: number) => dbSql(sql => sql.exec<{ end_reason: string | null }>('SELECT end_reason FROM srv_sessions WHERE id = ?', sessionId).one().end_reason)

async function openTerminal(cookie: string, serverId: number) {
  const created = await call(`/api/servers/${serverId}/sessions`, { method: 'POST', cookie })
  expect(created.status).toBe(201)
  const { id } = await created.json<{ id: number }>()
  const response = await call(`/api/servers/${serverId}/terminal?session=${id}&cols=80&rows=24`, {
    cookie,
    headers: { Upgrade: 'websocket', Origin: ORIGIN },
  })
  expect(response.status).toBe(101)
  const ws = response.webSocket!
  ws.accept()
  return { id, ws }
}

async function setup() {
  const admin = await bootstrapAdmin()
  const online = await onlineServer(admin.cookie, 'Web 1')
  const member = await accountSession(admin.cookie, 'alice')
  const memberId = await userIdOf(member)
  const other = await accountSession(admin.cookie, 'bob')
  expect((await grant(admin.cookie, online.server.id, memberId)).status).toBe(201)
  expect((await reauth(member, MEMBER_PASSWORD)).status).toBe(200)
  return { admin, member, memberId, other, ...online }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('session history deletion rights and reauth', () => {
  it('blocks members and unconfirmed admins, and allows confirmed admins', async () => {
    const { admin, member, other, server, agent } = await setup()
    const own = await openTerminal(member, server.id)
    agent.send(FRAME.data, own.id, 'halo member\r\n')
    agent.send(FRAME.exit, own.id, JSON.stringify({ code: 0 }))
    await until(async () => await ended(own.id) === 'exit')

    // Member cannot delete even their own session, preview, bulk delete, or read deletions.
    for (const who of [member, other]) {
      expect((await call(`/api/admin/servers/${server.id}/sessions/${own.id}`, { method: 'DELETE', cookie: who })).status).toBe(403)
      expect((await call(`/api/admin/servers/${server.id}/sessions/delete?range=all`, { cookie: who })).status).toBe(403)
      expect((await call(`/api/admin/servers/${server.id}/sessions/delete`, { method: 'POST', cookie: who, body: { range: 'all' } })).status).toBe(403)
      expect((await call(`/api/admin/servers/${server.id}/sessions/deletions`, { cookie: who })).status).toBe(403)
    }

    // Admin without srv_reauth confirmation gets 403 with code 'reauth'.
    const unconfirmedOne = await call(`/api/admin/servers/${server.id}/sessions/${own.id}`, { method: 'DELETE', cookie: admin.cookie })
    expect(unconfirmedOne.status).toBe(403)
    expect(await unconfirmedOne.json()).toMatchObject({ code: 'reauth' })
    const unconfirmedBulk = await call(`/api/admin/servers/${server.id}/sessions/delete`, { method: 'POST', cookie: admin.cookie, body: { range: 'all' } })
    expect(unconfirmedBulk.status).toBe(403)
    expect(await unconfirmedBulk.json()).toMatchObject({ code: 'reauth' })

    // Confirm password (same srv_reauth mechanism as terminals and update-agent).
    expect((await reauth(admin.cookie, PASSWORD)).status).toBe(200)
    const deleted = await call(`/api/admin/servers/${server.id}/sessions/${own.id}`, { method: 'DELETE', cookie: admin.cookie })
    expect(deleted.status).toBe(200)
    expect(await deleted.json()).toEqual({ deleted: 1, skipped: 0 })

    // Row and direct recording URL are gone immediately.
    const history = await (await call(`/api/servers/${server.id}/sessions`, { cookie: admin.cookie })).json<SessionHistoryEntry[]>()
    expect(history).toEqual([])
    expect((await call(`/api/servers/${server.id}/sessions/${own.id}/recording`, { cookie: admin.cookie })).status).toBe(404)

    // Audit log records who, when, server name, target user, and start time (and has no delete endpoint).
    const log = await (await call(`/api/admin/servers/${server.id}/sessions/deletions`, { cookie: admin.cookie })).json<HistoryDeletionEntry[]>()
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({
      server_id: server.id,
      server_name: 'Web 1',
      actor_name: 'owner',
      kind: 'single',
      range_days: null,
      deleted_count: 1,
      target_user_name: 'alice',
    })
    expect(log[0]!.target_started_at).toBeTruthy()
    expect((await call(`/api/admin/servers/${server.id}/sessions/deletions/${log[0]!.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(404)
  })
})

describe('active sessions, age borders, and exact preview counts', () => {
  it('never deletes running, resumable, or pending sessions and skips them in bulk', async () => {
    const { admin, server, agent } = await setup()
    expect((await reauth(admin.cookie, PASSWORD)).status).toBe(200)

    const running = await openTerminal(admin.cookie, server.id)
    const resumable = await openTerminal(admin.cookie, server.id)
    resumable.ws.close(4000) // detached, still resumable (ended_at stays NULL)
    const pendingRes = await call(`/api/servers/${server.id}/sessions`, { method: 'POST', cookie: admin.cookie })
    const pending = await pendingRes.json<{ id: number }>()
    const finished = await openTerminal(admin.cookie, server.id)
    agent.send(FRAME.exit, finished.id, JSON.stringify({ code: 0 }))
    await until(async () => await ended(finished.id) === 'exit')

    // Single delete refuses all active states with 409.
    for (const id of [running.id, resumable.id, pending.id]) {
      const res = await call(`/api/admin/servers/${server.id}/sessions/${id}`, { method: 'DELETE', cookie: admin.cookie })
      expect(res.status).toBe(409)
    }

    // Bulk preview reports 1 deletable and 3 skipped.
    const preview = await (await call(`/api/admin/servers/${server.id}/sessions/delete?range=all`, { cookie: admin.cookie })).json<HistoryDeletePreview>()
    expect(preview).toEqual({ range: 'all', count: 1, skipped: 3 })

    // Bulk delete deletes only the finished session and reports 3 skipped.
    const result = await (await call(`/api/admin/servers/${server.id}/sessions/delete`, { method: 'POST', cookie: admin.cookie, body: { range: 'all' } })).json<HistoryDeleteResult>()
    expect(result).toEqual({ deleted: 1, skipped: 3, range: 'all' })

    const remaining = await dbSql(sql => sql.exec<{ id: number }>('SELECT id FROM srv_sessions WHERE server_id = ? ORDER BY id', server.id).toArray().map(r => r.id))
    expect(remaining).toEqual([running.id, resumable.id, pending.id].sort((a, b) => a - b))
  })

  it('respects exact age borders for 7, 30, and 90 days (counted from ended_at)', async () => {
    const { admin, server } = await setup()
    const now = Date.parse('2027-01-01T12:00:00.000Z')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
    expect((await reauth(admin.cookie, PASSWORD)).status).toBe(200)

    const insertEnded = (endedMs: number) => dbSql(sql =>
      sql.exec<{ id: number }>(
        `INSERT INTO srv_sessions (server_id, server_name, user_id, user_name, linux_user, created_at, started_at, ended_at, end_reason, recording_purged)
         VALUES (?, 'Web 1', ?, 'owner', 'root', ?, ?, ?, 'exit', 1) RETURNING id`,
        server.id, admin.user.id, endedMs - 60_000, new Date(endedMs - 60_000).toISOString(), new Date(endedMs).toISOString(),
      ).one().id,
    )

    const at7 = await insertEnded(now - 7 * DAY)
    const old7 = await insertEnded(now - 7 * DAY - 1)
    const at30 = await insertEnded(now - 30 * DAY)
    const old30 = await insertEnded(now - 30 * DAY - 1)
    const at90 = await insertEnded(now - 90 * DAY)
    const old90 = await insertEnded(now - 90 * DAY - 1)

    const idsLeft = () => dbSql(sql => sql.exec<{ id: number }>('SELECT id FROM srv_sessions WHERE server_id = ? ORDER BY id', server.id).toArray().map(r => r.id))

    // 90 days: only old90 is deleted; at90 stays.
    expect((await (await call(`/api/admin/servers/${server.id}/sessions/delete?range=90`, { cookie: admin.cookie })).json<HistoryDeletePreview>()).count).toBe(1)
    expect((await call(`/api/admin/servers/${server.id}/sessions/delete`, { method: 'POST', cookie: admin.cookie, body: { range: 90 } })).status).toBe(200)
    expect(await idsLeft()).toEqual([at7, old7, at30, old30, at90].sort((a, b) => a - b))

    // 30 days: old30 and at90 are deleted; at30 stays.
    expect((await (await call(`/api/admin/servers/${server.id}/sessions/delete?range=30`, { cookie: admin.cookie })).json<HistoryDeletePreview>()).count).toBe(2)
    expect((await call(`/api/admin/servers/${server.id}/sessions/delete`, { method: 'POST', cookie: admin.cookie, body: { range: 30 } })).status).toBe(200)
    expect(await idsLeft()).toEqual([at7, old7, at30].sort((a, b) => a - b))

    // 7 days: old7 and at30 are deleted; at7 stays.
    expect((await (await call(`/api/admin/servers/${server.id}/sessions/delete?range=7`, { cookie: admin.cookie })).json<HistoryDeletePreview>()).count).toBe(2)
    expect((await call(`/api/admin/servers/${server.id}/sessions/delete`, { method: 'POST', cookie: admin.cookie, body: { range: 7 } })).status).toBe(200)
    expect(await idsLeft()).toEqual([at7])

    // Deletion log records each bulk choice.
    const log = await (await call(`/api/admin/servers/${server.id}/sessions/deletions`, { cookie: admin.cookie })).json<HistoryDeletionEntry[]>()
    expect(log.map(entry => [entry.kind, entry.range_days, entry.deleted_count])).toEqual([
      ['bulk', 7, 2],
      ['bulk', 30, 2],
      ['bulk', 90, 1],
    ])
  })

  it('counts and deletes more than the 200-row table limit', async () => {
    const { admin, server } = await setup()
    expect((await reauth(admin.cookie, PASSWORD)).status).toBe(200)
    const iso = '2026-12-01T00:00:00.000Z'
    await dbSql(sql => {
      for (let i = 0; i < 215; i++) {
        sql.exec(
          `INSERT INTO srv_sessions (server_id, server_name, user_id, user_name, linux_user, created_at, started_at, ended_at, end_reason, recording_purged)
           VALUES (?, 'Web 1', ?, 'owner', 'root', 1000, ?, ?, 'exit', 1)`,
          server.id, admin.user.id, iso, iso,
        )
      }
    })
    const listed = await (await call(`/api/servers/${server.id}/sessions`, { cookie: admin.cookie })).json<SessionHistoryEntry[]>()
    expect(listed).toHaveLength(200)
    const preview = await (await call(`/api/admin/servers/${server.id}/sessions/delete?range=all`, { cookie: admin.cookie })).json<HistoryDeletePreview>()
    expect(preview).toEqual({ range: 'all', count: 215, skipped: 0 })
    const result = await (await call(`/api/admin/servers/${server.id}/sessions/delete`, { method: 'POST', cookie: admin.cookie, body: { range: 'all' } })).json<HistoryDeleteResult>()
    expect(result).toEqual({ deleted: 215, skipped: 0, range: 'all' })
  })
})

describe('deleted servers, restored backup message, and deleted user names', () => {
  it('supports single and bulk deletion on deleted servers and preserves server and user names', async () => {
    const { admin, member, memberId, server, agent } = await setup()
    const second = await onlineServer(admin.cookie, 'DB Lama')
    expect((await reauth(admin.cookie, PASSWORD)).status).toBe(200)

    const s1 = await openTerminal(member, server.id)
    agent.send(FRAME.data, s1.id, 'one\r\n')
    agent.send(FRAME.exit, s1.id, JSON.stringify({ code: 0 }))
    await until(async () => await ended(s1.id) === 'exit')

    const s2 = await openTerminal(admin.cookie, server.id)
    agent.send(FRAME.exit, s2.id, JSON.stringify({ code: 0 }))
    await until(async () => await ended(s2.id) === 'exit')

    const s3 = await openTerminal(admin.cookie, second.server.id)
    second.agent.send(FRAME.exit, s3.id, JSON.stringify({ code: 0 }))
    await until(async () => await ended(s3.id) === 'exit')

    // Delete alice's user account first: her copied name must remain in history and deletion audit.
    expect((await call(`/api/admin/users/${memberId}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    // Delete s1 before deleting the server, so its audit record transfers to deleted servers.
    expect((await call(`/api/admin/servers/${server.id}/sessions/${s1.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    // Delete both servers.
    expect((await call(`/api/admin/servers/${server.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    expect((await call(`/api/admin/servers/${second.server.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)

    const preview = await (await call('/api/admin/servers/deleted/sessions/delete?range=all', { cookie: admin.cookie })).json<HistoryDeletePreview>()
    expect(preview).toEqual({ range: 'all', count: 2, skipped: 0 })
    const bulk = await (await call('/api/admin/servers/deleted/sessions/delete', { method: 'POST', cookie: admin.cookie, body: { range: 'all' } })).json<HistoryDeleteResult>()
    expect(bulk).toEqual({ deleted: 2, skipped: 0, range: 'all' })

    const log = await (await call('/api/admin/servers/deleted/sessions/deletions', { cookie: admin.cookie })).json<HistoryDeletionEntry[]>()
    expect(log.map(entry => [entry.server_name, entry.kind, entry.deleted_count, entry.target_user_name])).toEqual([
      ['Web 1', 'bulk', 1, null],
      ['DB Lama', 'bulk', 1, null],
      ['Web 1', 'single', 1, 'alice'],
    ])
  })

  it('counts and deletes purged rows of deleted servers even when the list is empty', async () => {
    const admin = await bootstrapAdmin()
    expect((await reauth(admin.cookie, PASSWORD)).status).toBe(200)
    const oldIso = '2026-06-01T00:00:00.000Z'
    const purgedId = await dbSql(sql =>
      sql.exec<{ id: number }>(
        `INSERT INTO srv_sessions (server_id, server_name, user_id, user_name, linux_user, created_at, started_at, ended_at, end_reason, recording_purged)
         VALUES (NULL, 'Arsip Lama', ?, 'owner', 'root', 1000, ?, ?, 'exit', 1) RETURNING id`,
        admin.user.id, oldIso, oldIso,
      ).one().id,
    )

    // The deleted-servers list hides purged rows.
    const listed = await (await call('/api/servers/deleted/sessions', { cookie: admin.cookie })).json<SessionHistoryEntry[]>()
    expect(listed).toEqual([])

    // Preview and bulk delete still include the purged row without queueing R2 deletion.
    const preview = await (await call('/api/admin/servers/deleted/sessions/delete?range=all', { cookie: admin.cookie })).json<HistoryDeletePreview>()
    expect(preview).toEqual({ range: 'all', count: 1, skipped: 0 })
    const deleted = await (await call('/api/admin/servers/deleted/sessions/delete', { method: 'POST', cookie: admin.cookie, body: { range: 'all' } })).json<HistoryDeleteResult>()
    expect(deleted).toEqual({ deleted: 1, skipped: 0, range: 'all' })

    expect(await dbSql(sql => sql.exec('SELECT id FROM srv_sessions WHERE id = ?', purgedId).toArray())).toEqual([])
    expect(await dbSql(sql => sql.exec('SELECT session_id FROM srv_recording_deletes WHERE session_id = ?', purgedId).toArray())).toEqual([])
    const log = await (await call('/api/admin/servers/deleted/sessions/deletions', { cookie: admin.cookie })).json<HistoryDeletionEntry[]>()
    expect(log).toMatchObject([{ server_id: null, server_name: 'Arsip Lama', kind: 'bulk', range_days: null, deleted_count: 1 }])
  })

  it('answers clearly when a restored backup brings back a row whose R2 recording is gone', async () => {
    const { admin, server } = await setup()
    const iso = '2026-12-01T00:00:00.000Z'
    const sessionId = await dbSql(sql =>
      sql.exec<{ id: number }>(
        `INSERT INTO srv_sessions (server_id, server_name, user_id, user_name, linux_user, created_at, started_at, ended_at, end_reason, recording_purged)
         VALUES (?, 'Web 1', ?, 'owner', 'root', 1000, ?, ?, 'exit', 0) RETURNING id`,
        server.id, admin.user.id, iso, iso,
      ).one().id,
    )
    const existing = await env.RECORDINGS.list({ prefix: recordingPrefix(sessionId) })
    if (existing.objects.length) await env.RECORDINGS.delete(existing.objects.map(o => o.key))
    const response = await call(`/api/servers/${server.id}/sessions/${sessionId}/recording`, { cookie: admin.cookie })
    expect(response.status).toBe(404)
    expect((await response.json<{ error: string }>()).error).toContain('backup')
  })
})

describe('R2 deletion queue (multi-page, retries, late chunks)', () => {
  it('deletes chunks across multiple R2 list pages, retries after errors, and sweeps late chunks', async () => {
    const admin = await bootstrapAdmin()
    const { server } = await onlineServer(admin.cookie, 'Web 1')

    const now = Date.parse('2027-01-01T12:00:00.000Z')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
    expect((await reauth(admin.cookie, PASSWORD)).status).toBe(200)

    const oldIso = new Date(now - 2 * DAY).toISOString()
    const recentIso = new Date(now - 5_000).toISOString()

    const multiPageId = await dbSql(sql =>
      sql.exec<{ id: number }>(
        `INSERT INTO srv_sessions (server_id, server_name, user_id, user_name, linux_user, created_at, started_at, ended_at, end_reason, recording_purged)
         VALUES (?, 'Web 1', ?, 'owner', 'root', 1000, ?, ?, 'exit', 0) RETURNING id`,
        server.id, admin.user.id, oldIso, oldIso,
      ).one().id,
    )
    const recentId = await dbSql(sql =>
      sql.exec<{ id: number }>(
        `INSERT INTO srv_sessions (server_id, server_name, user_id, user_name, linux_user, created_at, started_at, ended_at, end_reason, recording_purged)
         VALUES (?, 'Web 1', ?, 'owner', 'root', 1000, ?, ?, 'exit', 0) RETURNING id`,
        server.id, admin.user.id, recentIso, recentIso,
      ).one().id,
    )

    // Seed 5 chunks for multiPageId and 1 chunk for recentId.
    for (let i = 0; i < 5; i++) {
      await env.RECORDINGS.put(`${recordingPrefix(multiPageId)}${String(i).padStart(6, '0')}`, `chunk-${i}\n`)
    }
    await env.RECORDINGS.put(`${recordingPrefix(recentId)}000000`, 'first\n')

    expect((await call(`/api/admin/servers/${server.id}/sessions/${multiPageId}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    expect((await call(`/api/admin/servers/${server.id}/sessions/${recentId}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)

    // 1. Force first R2 delete to fail on multiPageId; verify retry metadata is persisted.
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (instance, state) => {
      const real = env.RECORDINGS
      const failingBucket = {
        list: (opts?: R2ListOptions) => real.list(opts),
        delete: async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys]
          if (list.some(k => k.startsWith(recordingPrefix(multiPageId)))) throw new Error('R2 temporary outage')
          return real.delete(keys)
        },
      } as unknown as R2Bucket
      await purgeRecordings(contextOf(state, { ...env, RECORDINGS: failingBucket } as Cloudflare.Env, lockOf(instance)))
    })

    const afterFail = await dbSql(sql =>
      sql.exec<{ session_id: number; attempts: number; last_error: string | null; clean_after: number | null; next_at: number }>(
        'SELECT session_id, attempts, last_error, clean_after, next_at FROM srv_recording_deletes ORDER BY session_id',
      ).toArray(),
    )
    const failRow = afterFail.find(r => r.session_id === multiPageId)!
    expect(failRow.attempts).toBe(1)
    expect(failRow.last_error).toContain('R2 temporary outage')
    expect(failRow.next_at).toBeGreaterThan(now)
    // Recent session completed its first pass and is waiting for its second late-chunk sweep.
    const recentRow = afterFail.find(r => r.session_id === recentId)!
    expect(recentRow.clean_after).toBeNull()
    expect(recentRow.next_at).toBe(now + LATE_CHUNK_GRACE_MS)
    expect((await env.RECORDINGS.list({ prefix: recordingPrefix(recentId) })).objects).toEqual([])
    expect((await env.RECORDINGS.list({ prefix: recordingPrefix(multiPageId) })).objects).toHaveLength(5)

    // 2. Simulate a late chunk arriving after the first pass on recentId.
    await env.RECORDINGS.put(`${recordingPrefix(recentId)}000001`, 'late-flush\n')

    // 3. Advance past retry backoff (1 min) and run with a multi-page list (2 items per page).
    vi.setSystemTime(now + 60_000)
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (instance, state) => {
      const real = env.RECORDINGS
      const pagedBucket = {
        list: (opts?: R2ListOptions) => real.list({ ...opts, limit: 2 }),
        delete: (keys: string | string[]) => real.delete(keys),
      } as unknown as R2Bucket
      await purgeRecordings(contextOf(state, { ...env, RECORDINGS: pagedBucket } as Cloudflare.Env, lockOf(instance)))
    })
    expect((await env.RECORDINGS.list({ prefix: recordingPrefix(multiPageId) })).objects).toEqual([])
    expect(await dbSql(sql => sql.exec<{ session_id: number }>('SELECT session_id FROM srv_recording_deletes').toArray().map(r => r.session_id))).toEqual([recentId])

    // 4. Advance to the late-chunk sweep time and run the alarm; the late chunk must be gone and queue empty.
    vi.setSystemTime(now + LATE_CHUNK_GRACE_MS)
    await runDurableObjectAlarm(env.DB.get(env.DB.idFromName('main')))
    expect((await env.RECORDINGS.list({ prefix: recordingPrefix(recentId) })).objects).toEqual([])
    expect(await dbSql(sql => sql.exec('SELECT session_id FROM srv_recording_deletes').toArray())).toEqual([])
  })
})
