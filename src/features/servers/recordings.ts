import type { RpcContext } from '@/server/plugin'
import { DELETED_HISTORY_MAX, RECORDING_DAYS, recordingPrefix, type SessionHistoryEntry } from './contract'
import type { Viewer } from './server'

// The session history, and the daily purge of recordings older than RECORDING_DAYS (the servers plugin's alarm).

const DAY = 24 * 60 * 60 * 1000
/** Sessions whose recordings one alarm run deletes at most; the next run continues. */
const PURGE_BATCH = 50

type HistoryRow = Omit<SessionHistoryEntry, 'recording'> & { recording: number }
const HISTORY_COLUMNS = 'id, server_id, server_name, user_id, user_name, linux_user, started_at, ended_at, end_reason, recording_purged = 0 AS recording'
const toEntry = (row: HistoryRow): SessionHistoryEntry => ({ ...row, recording: !!row.recording })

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

/** At each start: book the daily purge when no alarm is set. Scheduling writes no table, so `init` may call it. */
export function bookPurge(ctx: RpcContext) {
  void ctx.state.storage.getAlarm().then(at => { if (at === null) return ctx.state.storage.setAlarm(Date.now() + DAY) })
}

/** The alarm: deletes the recordings of sessions that ended more than RECORDING_DAYS ago, then books the next run. */
export async function purgeRecordings(ctx: RpcContext) {
  let next = Date.now() + DAY
  try {
    const cutoff = new Date(Date.now() - RECORDING_DAYS * DAY).toISOString()
    // Read under the lock: the alarm counts as a write and must take the lock at least once, even with nothing due.
    const due = await ctx.write(() => ctx.sql.exec<{ id: number }>(`SELECT id FROM srv_sessions WHERE recording_purged = 0 AND ended_at IS NOT NULL
      AND ended_at < ? ORDER BY id LIMIT ?`, cutoff, PURGE_BATCH).toArray().map(row => row.id))
    for (const id of due) {
      let cursor: string | undefined
      do {
        const page = await ctx.env.RECORDINGS.list({ prefix: recordingPrefix(id), cursor })
        if (page.objects.length) await ctx.env.RECORDINGS.delete(page.objects.map(object => object.key))
        cursor = page.truncated ? page.cursor : undefined
      } while (cursor)
      await ctx.write(() => ctx.sql.exec('UPDATE srv_sessions SET recording_purged = 1 WHERE id = ?', id))
    }
    if (due.length === PURGE_BATCH) next = Date.now() + 60_000
  } catch (error) {
    console.error('servers: recording purge failed', error)
    next = Date.now() + 60 * 60 * 1000
  } finally {
    await ctx.state.storage.setAlarm(next)
  }
}
