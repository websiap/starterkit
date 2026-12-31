import { sessionHash } from '@/features/auth/server'
import type { RpcContext } from '@/server/plugin'
import {
  DELETED_HISTORY_MAX,
  RECORDING_DAYS,
  SESSION_CONNECT_MS,
  recordingPrefix,
  type HistoryDeletePreview,
  type HistoryDeleteRange,
  type HistoryDeleteResult,
  type HistoryDeletionEntry,
  type SessionHistoryEntry,
} from './contract'
import type { Viewer } from './server'
import { reauthUntil, type Refusal } from './sessions'

// The session history, admin deletions with audit records, and the unified R2 purge queue (the servers plugin's alarm).

const DAY = 24 * 60 * 60 * 1000
/** Sessions marked due for the 90-day daily purge per alarm run. */
const DAILY_BATCH = 50
/** Queued R2 deletions read per alarm run. */
const QUEUE_BATCH = 20
/** Maximum R2 list/delete subrequests per alarm run (safe under the Free plan limit of 50). */
const MAX_R2_OPS = 40
/** Sessions ended less than this long ago get a second R2 sweep so late relay flushes never stay behind. */
export const LATE_CHUNK_GRACE_MS = 5 * 60 * 1000
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000]
const retryDelayMs = (attempts: number) => RETRY_DELAYS_MS[Math.min(Math.max(attempts - 1, 0), RETRY_DELAYS_MS.length - 1)]!

type HistoryRow = Omit<SessionHistoryEntry, 'recording'> & { recording: number }
const HISTORY_COLUMNS = 'id, server_id, server_name, user_id, user_name, linux_user, started_at, ended_at, end_reason, recording_purged = 0 AS recording'
const toEntry = (row: HistoryRow): SessionHistoryEntry => ({ ...row, recording: !!row.recording })

const actorNameOf = (sql: SqlStorage, userId: number) =>
  sql.exec<{ name: string }>("SELECT coalesce(nullif(display_name, ''), username) AS name FROM users WHERE id = ?", userId).toArray()[0]?.name ?? '?'

const serverWhere = (serverId: number | null): { clause: string; params: (number | string)[] } =>
  serverId === null ? { clause: 'server_id IS NULL', params: [] } : { clause: 'server_id = ?', params: [serverId] }

const serverExists = (sql: SqlStorage, serverId: number) =>
  sql.exec('SELECT 1 FROM srv_servers WHERE id = ?', serverId).toArray().length > 0

const activeCountSql = (serverId: number | null, now: number) => {
  const scope = serverWhere(serverId)
  return {
    sql: `SELECT count(*) AS n FROM srv_sessions WHERE ${scope.clause} AND ended_at IS NULL AND (started_at IS NOT NULL OR created_at > ?)`,
    params: [...scope.params, now - SESSION_CONNECT_MS],
  }
}

const deletableWhere = (serverId: number | null, range: HistoryDeleteRange, now: number) => {
  const scope = serverWhere(serverId)
  if (range === 'all') {
    return {
      clause: `${scope.clause} AND started_at IS NOT NULL AND ended_at IS NOT NULL`,
      params: [...scope.params],
    }
  }
  const cutoff = new Date(now - range * DAY).toISOString()
  return {
    clause: `${scope.clause} AND started_at IS NOT NULL AND ended_at IS NOT NULL AND ended_at < ?`,
    params: [...scope.params, cutoff],
  }
}

/** Sessions on a server that started, newest first: everyone's for an admin, the viewer's own for a member. */
export function sessionHistory(sql: SqlStorage, viewer: Viewer, serverId: number): SessionHistoryEntry[] {
  return sql.exec<HistoryRow>(`SELECT ${HISTORY_COLUMNS} FROM srv_sessions WHERE server_id = ? AND started_at IS NOT NULL AND (? = 'admin' OR user_id = ?)
    ORDER BY started_at DESC LIMIT 200`, serverId, viewer.role, viewer.id).toArray().map(toEntry)
}

/** Sessions on servers deleted since, newest first, until their recordings are purged. For admins. */
export function deletedHistory(sql: SqlStorage): SessionHistoryEntry[] {
  return sql.exec<HistoryRow>(`SELECT ${HISTORY_COLUMNS} FROM srv_sessions
    WHERE server_id IS NULL AND started_at IS NOT NULL AND recording_purged = 0 ORDER BY started_at DESC LIMIT ?`, DELETED_HISTORY_MAX).toArray().map(toEntry)
}

/** Whether the viewer may play the session's recording: an admin any, a member their own; null when there is none. `serverId` null: a deleted server's. */
export function recordingOf(sql: SqlStorage, viewer: Viewer, serverId: number | null, sessionId: number): { available: boolean } | null {
  const row = sql.exec<{ purged: number }>(`SELECT recording_purged AS purged FROM srv_sessions WHERE id = ? AND server_id IS ?
    AND started_at IS NOT NULL AND (? = 'admin' OR user_id = ?)`, sessionId, serverId, viewer.role, viewer.id).toArray()[0]
  return row ? { available: !row.purged } : null
}

/** Deletion audit entries for a server, or for deleted servers (`serverId` null), newest first. */
export function historyDeletions(sql: SqlStorage, serverId: number | null): HistoryDeletionEntry[] | null {
  if (serverId !== null && !serverExists(sql, serverId)) return null
  const scope = serverWhere(serverId)
  return sql.exec<HistoryDeletionEntry>(
    `SELECT id, server_id, server_name, actor_name, at, kind, range_days, deleted_count, target_user_name, target_started_at
     FROM srv_history_deletions WHERE ${scope.clause} ORDER BY id DESC LIMIT 100`,
    ...scope.params,
  ).toArray()
}

/** Exact count of finished sessions matching a bulk deletion range, plus active sessions that would be skipped. */
export function previewDeleteHistory(sql: SqlStorage, serverId: number | null, range: HistoryDeleteRange, now = Date.now()): HistoryDeletePreview | null {
  if (serverId !== null && !serverExists(sql, serverId)) return null
  const target = deletableWhere(serverId, range, now)
  const count = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM srv_sessions WHERE ${target.clause}`, ...target.params).one().n
  const active = activeCountSql(serverId, now)
  const skipped = sql.exec<{ n: number }>(active.sql, ...active.params).one().n
  return { range, count, skipped }
}

/** Moves the Durable Object alarm earlier (never pushes an earlier alarm forward). */
async function setAlarmEarlier(ctx: RpcContext, at: number) {
  const current = await ctx.state.storage.getAlarm()
  if (current === null || current > at) await ctx.state.storage.setAlarm(at)
}

/**
 * Deletes one finished session immediately (row + audit record + R2 queue entry in one transaction) and schedules
 * the alarm right away to remove its R2 chunks. Refuses running, resumable, and pending sessions (409).
 */
export async function deleteOneSession(
  ctx: RpcContext,
  token: string | null,
  actorId: number,
  serverId: number | null,
  sessionId: number,
): Promise<HistoryDeleteResult | Refusal> {
  const hash = await sessionHash(token)
  const now = Date.now()
  const outcome = ctx.storage.transactionSync((): HistoryDeleteResult | Refusal => {
    const sql = ctx.sql
    if (!reauthUntil(sql, hash)) return { error: 'Konfirmasi kata sandi dulu.', status: 403, code: 'reauth' }
    if (serverId !== null && !serverExists(sql, serverId)) return { error: 'Server tidak ditemukan.', status: 404 }
    const scope = serverWhere(serverId)
    const row = sql.exec<{
      id: number; server_id: number | null; server_name: string; user_name: string
      started_at: string | null; ended_at: string | null; recording_purged: number
    }>(
      `SELECT id, server_id, server_name, user_name, started_at, ended_at, recording_purged
       FROM srv_sessions WHERE id = ? AND ${scope.clause}`,
      sessionId, ...scope.params,
    ).toArray()[0]
    if (!row) return { error: 'Sesi tidak ditemukan.', status: 404 }
    if (row.started_at === null || row.ended_at === null) {
      return { error: 'Sesi yang masih berjalan, bisa dilanjutkan, atau menunggu koneksi tidak bisa dihapus.', status: 409 }
    }
    const isoNow = new Date(now).toISOString()
    if (!row.recording_purged) {
      const recentCutoff = new Date(now - LATE_CHUNK_GRACE_MS).toISOString()
      const cleanAfter = row.ended_at >= recentCutoff ? now + LATE_CHUNK_GRACE_MS : null
      sql.exec(
        `INSERT INTO srv_recording_deletes (session_id, queued_at, attempts, next_at, clean_after)
         VALUES (?, ?, 0, ?, ?) ON CONFLICT(session_id) DO NOTHING`,
        row.id, now, now, cleanAfter,
      )
    }
    sql.exec('DELETE FROM srv_sessions WHERE id = ?', row.id)
    sql.exec(
      `INSERT INTO srv_history_deletions (server_id, server_name, actor_name, at, kind, range_days, deleted_count, target_user_name, target_started_at)
       VALUES (?, ?, ?, ?, 'single', NULL, 1, ?, ?)`,
      row.server_id, row.server_name, actorNameOf(sql, actorId), isoNow, row.user_name, row.started_at,
    )
    return { deleted: 1, skipped: 0 }
  })
  if (!('error' in outcome)) await setAlarmEarlier(ctx, now)
  return outcome
}

/**
 * Deletes all finished sessions matching `range` for a server (or for deleted servers when `serverId` is null)
 * atomically in one transaction, queues unpurged session IDs for R2 deletion, records audit row(s), and schedules
 * the alarm right away. Active sessions (running, resumable, pending) are always skipped.
 */
export async function deleteHistoryBulk(
  ctx: RpcContext,
  token: string | null,
  actorId: number,
  serverId: number | null,
  range: HistoryDeleteRange,
): Promise<HistoryDeleteResult | Refusal> {
  const hash = await sessionHash(token)
  const now = Date.now()
  const outcome = ctx.storage.transactionSync((): (HistoryDeleteResult & { queued: boolean }) | Refusal => {
    const sql = ctx.sql
    if (!reauthUntil(sql, hash)) return { error: 'Konfirmasi kata sandi dulu.', status: 403, code: 'reauth' }
    if (serverId !== null && !serverExists(sql, serverId)) return { error: 'Server tidak ditemukan.', status: 404 }
    const target = deletableWhere(serverId, range, now)
    const active = activeCountSql(serverId, now)
    const skipped = sql.exec<{ n: number }>(active.sql, ...active.params).one().n
    const groups = sql.exec<{ server_name: string; n: number }>(
      `SELECT server_name, count(*) AS n FROM srv_sessions WHERE ${target.clause} GROUP BY server_name ORDER BY server_name`,
      ...target.params,
    ).toArray()
    const total = groups.reduce((sum, group) => sum + group.n, 0)
    if (!total) return { deleted: 0, skipped, range, queued: false }

    const recentCutoff = new Date(now - LATE_CHUNK_GRACE_MS).toISOString()
    const recheckAt = now + LATE_CHUNK_GRACE_MS
    const queued = sql.exec(
      `INSERT INTO srv_recording_deletes (session_id, queued_at, attempts, next_at, clean_after)
       SELECT id, ?, 0, ?, CASE WHEN ended_at >= ? THEN ? ELSE NULL END
       FROM srv_sessions WHERE ${target.clause} AND recording_purged = 0
       ON CONFLICT(session_id) DO NOTHING`,
      now, now, recentCutoff, recheckAt, ...target.params,
    ).rowsWritten > 0
    sql.exec(`DELETE FROM srv_sessions WHERE ${target.clause}`, ...target.params)

    const isoNow = new Date(now).toISOString()
    const actor = actorNameOf(sql, actorId)
    const rangeDays = range === 'all' ? null : range
    for (const group of groups) {
      sql.exec(
        `INSERT INTO srv_history_deletions (server_id, server_name, actor_name, at, kind, range_days, deleted_count, target_user_name, target_started_at)
         VALUES (?, ?, ?, ?, 'bulk', ?, ?, NULL, NULL)`,
        serverId, group.server_name, actor, isoNow, rangeDays, group.n,
      )
    }
    return { deleted: total, skipped, range, queued }
  })
  if ('error' in outcome) return outcome
  if (outcome.queued) await setAlarmEarlier(ctx, now)
  return { deleted: outcome.deleted, skipped: outcome.skipped, range: outcome.range }
}

/** At each start: book the daily purge when no alarm is set. Scheduling writes no table, so `init` may call it. */
export function bookPurge(ctx: RpcContext) {
  void ctx.state.storage.getAlarm().then(at => { if (at === null) return ctx.state.storage.setAlarm(Date.now() + DAY) })
}

type QueueRow = { session_id: number; attempts: number; clean_after: number | null }

/** Deletes R2 chunks for one session within the per-run subrequest budget. */
async function deleteChunksForSession(
  bucket: R2Bucket,
  sessionId: number,
  budget: { ops: number },
): Promise<{ done: boolean }> {
  let cursor: string | undefined
  do {
    if (budget.ops + 2 > MAX_R2_OPS) return { done: false }
    budget.ops += 1
    const page = await bucket.list({ prefix: recordingPrefix(sessionId), cursor })
    if (!page.objects.length) return { done: true }
    budget.ops += 1
    await bucket.delete(page.objects.map(object => object.key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return { done: true }
}

/**
 * The alarm: single deletion path for both the 90-day daily purge and admin-deleted session history.
 * Enqueues expired 90-day sessions (marking `recording_purged = 1` at once so players stop serving them), then drains
 * `srv_recording_deletes` in bounded R2 subrequest batches with retry backoff and an optional second sweep for recently
 * ended sessions.
 */
export async function purgeRecordings(ctx: RpcContext) {
  let next = Date.now() + DAY
  try {
    const now = Date.now()
    const cutoff = new Date(now - RECORDING_DAYS * DAY).toISOString()
    // Read and enqueue under the lock: the alarm counts as a write and must take the lock at least once, even when empty.
    const { moreDaily, queue } = await ctx.write(() => {
      const due = ctx.sql.exec<{ id: number }>(
        `SELECT id FROM srv_sessions WHERE recording_purged = 0 AND ended_at IS NOT NULL
         AND ended_at < ? ORDER BY id LIMIT ?`,
        cutoff, DAILY_BATCH,
      ).toArray().map(row => row.id)
      for (const id of due) {
        ctx.sql.exec('UPDATE srv_sessions SET recording_purged = 1 WHERE id = ?', id)
        ctx.sql.exec(
          `INSERT INTO srv_recording_deletes (session_id, queued_at, attempts, next_at, clean_after)
           VALUES (?, ?, 0, ?, NULL) ON CONFLICT(session_id) DO NOTHING`,
          id, now, now,
        )
      }
      const rows = ctx.sql.exec<QueueRow>(
        `SELECT session_id, attempts, clean_after FROM srv_recording_deletes
         WHERE next_at <= ? ORDER BY next_at, session_id LIMIT ?`,
        now, QUEUE_BATCH,
      ).toArray()
      return { moreDaily: due.length === DAILY_BATCH, queue: rows }
    })

    const budget = { ops: 0 }
    let hitOpsCap = false
    for (const item of queue) {
      if (budget.ops + 2 > MAX_R2_OPS) {
        hitOpsCap = true
        break
      }
      try {
        const result = await deleteChunksForSession(ctx.env.RECORDINGS, item.session_id, budget)
        if (!result.done) {
          hitOpsCap = true
          break
        }
        const doneAt = Date.now()
        await ctx.write(() => {
          if (item.clean_after !== null && doneAt < item.clean_after) {
            ctx.sql.exec(
              `UPDATE srv_recording_deletes SET next_at = ?, clean_after = NULL, attempts = 0, last_error = NULL
               WHERE session_id = ?`,
              item.clean_after, item.session_id,
            )
          } else {
            ctx.sql.exec('DELETE FROM srv_recording_deletes WHERE session_id = ?', item.session_id)
          }
        })
      } catch (error) {
        const message = (error instanceof Error ? error.message : String(error)).slice(0, 300)
        console.error('servers: recording delete failed', item.session_id, error)
        const nextAttempts = item.attempts + 1
        const nextAt = Date.now() + retryDelayMs(nextAttempts)
        await ctx.write(() => {
          ctx.sql.exec(
            `UPDATE srv_recording_deletes SET attempts = ?, next_at = ?, last_error = ? WHERE session_id = ?`,
            nextAttempts, nextAt, message, item.session_id,
          )
        })
      }
    }

    const remaining = await ctx.write(() =>
      ctx.sql.exec<{ at: number | null }>('SELECT min(next_at) AS at FROM srv_recording_deletes').one().at,
    )
    if (hitOpsCap || moreDaily) {
      next = Math.min(next, Date.now() + 10_000)
    } else if (remaining !== null) {
      next = Math.min(next, Math.max(Date.now() + 1_000, remaining))
    }
  } catch (error) {
    console.error('servers: recording purge failed', error)
    next = Date.now() + 60 * 60 * 1000
  } finally {
    await setAlarmEarlier(ctx, next)
  }
}
