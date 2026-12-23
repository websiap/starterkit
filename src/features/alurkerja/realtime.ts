// Realtime WebSocket Hibernation inside the Durable Object (`AlurkerjaDb`).
// One socket per open browser tab, tagged `alurkerja` and `u:<userId>`.
// Sockets receive short invalidation descriptors only — NEVER content (comment bodies, titles, field values).
// Socket handlers (`connect`, `receive`, `disconnect`) NEVER write to SQLite.

import { canViewTask } from './access'
import { parseStoredSchema, type CommentEntityType, type OrgMembership, type WorkflowTaskV1 } from './contract'
import { getMembership } from './server'

export const SOCKET_TAG = 'alurkerja'
export const LIVE_PATH = '/api/alurkerja/live'
const userTag = (userId: number) => `u:${userId}`

export type Change =
  | { t: 'run'; runId: number }
  | { t: 'page'; pageId: number }
  | { t: 'comments'; entityType: CommentEntityType; entityId: number }
  | { t: 'dataset'; dataSetId: number }
  | { t: 'library' }
  | { t: 'notifications'; userId: number }
  | { t: 'me'; userId: number }

export type LiveEvent =
  | { t: 'ready' }
  | { t: 'run'; runId: number }
  | { t: 'page'; pageId: number }
  | { t: 'comments'; entityType: CommentEntityType; entityId: number }
  | { t: 'dataset'; dataSetId: number }
  | { t: 'library' }
  | { t: 'notifications'; unread: number }
  | { t: 'me' }

type Attachment = { hash: string; userId: number }

const pending = new WeakMap<SqlStorage, Change[]>()

/** Records a change during a DO write transaction; flushed to open sockets inside `afterWrite`. */
export function emitChange(sql: SqlStorage, change: Change): void {
  const list = pending.get(sql)
  if (list) list.push(change)
  else pending.set(sql, [change])
}

/** Active session lookup for WebSocket connections (read-only). */
export function activeSessionUserId(sql: SqlStorage, hash: string | null): number | null {
  if (!hash) return null
  return (
    sql.exec<{ id: number }>(
      `SELECT u.id
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1 AND u.must_change_password = 0`,
      hash,
      Date.now(),
    ).toArray()[0]?.id ?? null
  )
}

function openSockets(state: DurableObjectState, tag = SOCKET_TAG): WebSocket[] {
  return state.getWebSockets(tag).filter((ws) => ws.readyState === WebSocket.OPEN)
}

function send(socket: WebSocket, event: LiveEvent): void {
  try {
    socket.send(JSON.stringify(event))
  } catch {
    // Socket may have closed concurrently.
  }
}

/** Accepts a WebSocket upgrade for a valid session hash; returns 401 otherwise. Zero writes. */
export function connect(state: DurableObjectState, sql: SqlStorage, hash: string | null): Response {
  const userId = activeSessionUserId(sql, hash)
  if (!userId || !hash) {
    return Response.json({ error: 'Silakan login.' }, { status: 401 })
  }
  const pair = new WebSocketPair()
  pair[1].serializeAttachment({ hash, userId } satisfies Attachment)
  state.acceptWebSocket(pair[1], [SOCKET_TAG, userTag(userId)])
  send(pair[1], { t: 'ready' })
  return new Response(null, { status: 101, webSocket: pair[0] })
}

/** Re-verifies the session on any non-ping client message; closes 4001 if revoked. Zero writes. */
export function receive(sql: SqlStorage, socket: WebSocket): void {
  const attachment = socket.deserializeAttachment() as Attachment | null
  if (!attachment || activeSessionUserId(sql, attachment.hash) !== attachment.userId) {
    socket.close(4001, 'Sesi berakhir')
  }
}

function canSocketSeeRun(sql: SqlStorage, actor: OrgMembership, runId: number): boolean {
  if (actor.orgRole === 'admin') return true
  const run = sql.exec<{ id: number; started_by: number }>(
    'SELECT id, started_by FROM ak_workflow_runs WHERE id = ?',
    runId,
  ).toArray()[0]
  if (!run) return false
  if (actor.orgRole !== 'guest' && run.started_by === actor.userId) return true
  if (actor.groupIds.length === 0) {
    return Boolean(
      sql.exec<{ ok: number }>(
        `SELECT 1 AS ok
         FROM ak_task_runs tr
         JOIN ak_task_assignees a ON a.task_run_id = tr.id
         WHERE tr.run_id = ? AND a.principal_type = 'user' AND a.principal_id = ?
         LIMIT 1`,
        runId,
        actor.userId,
      ).toArray()[0],
    )
  }
  const ph = actor.groupIds.map(() => '?').join(', ')
  return Boolean(
    sql.exec<{ ok: number }>(
      `SELECT 1 AS ok
       FROM ak_task_runs tr
       JOIN ak_task_assignees a ON a.task_run_id = tr.id
       WHERE tr.run_id = ?
         AND (
           (a.principal_type = 'user' AND a.principal_id = ?)
           OR (a.principal_type = 'group' AND a.principal_id IN (${ph}))
         )
       LIMIT 1`,
      runId,
      actor.userId,
      ...actor.groupIds,
    ).toArray()[0],
  )
}

function canSocketSeePage(sql: SqlStorage, actor: OrgMembership, pageId: number): boolean {
  if (actor.orgRole === 'guest') return false
  if (actor.orgRole === 'admin') return true
  const page = sql.exec<{ scope: string; owner_id: number; status: string }>(
    'SELECT scope, owner_id, status FROM ak_pages WHERE id = ?',
    pageId,
  ).toArray()[0]
  if (!page) return false
  if (page.scope === 'private') return page.owner_id === actor.userId
  if (actor.orgRole === 'builder') return true
  return page.status === 'published'
}

function unreadCount(sql: SqlStorage, userId: number): number {
  return sql.exec<{ n: number }>(
    'SELECT COUNT(*) AS n FROM ak_notifications WHERE user_id = ? AND read_at IS NULL',
    userId,
  ).one().n
}

/**
 * Flushes pending changes to open sockets inside `afterWrite`.
 * Filters every event against the socket's session validity and record-level access rules.
 */
export function flush(state: DurableObjectState, sql: SqlStorage, recheckSessions: boolean): void {
  const changes = pending.get(sql)
  pending.delete(sql)
  const sockets = openSockets(state)
  if (!sockets.length) return
  if (!changes?.length && !recheckSessions) return

  const unique = changes?.length
    ? [...new Map(changes.map((c) => [JSON.stringify(c), c])).values()]
    : []

  const sessions = new Map<string, number | null>()
  const unreadCache = new Map<number, number>()
  const taskRuns = new Map<number, { runId: number; def: WorkflowTaskV1 | undefined } | null>()

  const getTaskRun = (taskRunId: number) => {
    if (!taskRuns.has(taskRunId)) {
      const row = sql.exec<{ run_id: number; task_key: string; schema_json: string }>(
        `SELECT tr.run_id, tr.task_key, v.schema_json
         FROM ak_task_runs tr
         JOIN ak_workflow_runs r ON r.id = tr.run_id
         JOIN ak_workflow_versions v ON v.id = r.version_id
         WHERE tr.id = ?`,
        taskRunId,
      ).toArray()[0]
      taskRuns.set(taskRunId, row
        ? { runId: row.run_id, def: parseStoredSchema(row.schema_json).tasks.find((t) => t.key === row.task_key) }
        : null)
    }
    return taskRuns.get(taskRunId) ?? null
  }

  for (const socket of sockets) {
    const attachment = socket.deserializeAttachment() as Attachment | null
    if (!attachment) continue
    if (!sessions.has(attachment.hash)) {
      sessions.set(attachment.hash, activeSessionUserId(sql, attachment.hash))
    }
    if (sessions.get(attachment.hash) !== attachment.userId) {
      socket.close(4001, 'Sesi berakhir')
      continue
    }
    if (!unique.length) continue

    const actor = getMembership(sql, attachment.userId)
    if (!actor) {
      socket.close(4001, 'Sesi berakhir')
      continue
    }

    for (const change of unique) {
      switch (change.t) {
        case 'run':
          if (canSocketSeeRun(sql, actor, change.runId)) {
            send(socket, { t: 'run', runId: change.runId })
          }
          break
        case 'page':
          if (canSocketSeePage(sql, actor, change.pageId)) {
            send(socket, { t: 'page', pageId: change.pageId })
          }
          break
        case 'comments': {
          let allowed = false
          if (change.entityType === 'run') {
            allowed = canSocketSeeRun(sql, actor, change.entityId)
          } else if (change.entityType === 'task_run') {
            const taskRun = getTaskRun(change.entityId)
            allowed = taskRun !== null && canViewTask(actor, taskRun.def) && canSocketSeeRun(sql, actor, taskRun.runId)
          } else if (change.entityType === 'page') {
            allowed = canSocketSeePage(sql, actor, change.entityId)
          }
          if (allowed) {
            send(socket, { t: 'comments', entityType: change.entityType, entityId: change.entityId })
          }
          break
        }
        case 'dataset':
          if (actor.orgRole !== 'guest') {
            send(socket, { t: 'dataset', dataSetId: change.dataSetId })
          }
          break
        case 'library':
          if (actor.orgRole !== 'guest') {
            send(socket, { t: 'library' })
          }
          break
        case 'notifications':
          if (change.userId === actor.userId) {
            if (!unreadCache.has(actor.userId)) {
              unreadCache.set(actor.userId, unreadCount(sql, actor.userId))
            }
            send(socket, { t: 'notifications', unread: unreadCache.get(actor.userId)! })
          }
          break
        case 'me':
          if (change.userId === actor.userId) {
            send(socket, { t: 'me' })
          }
          break
      }
    }
  }
}
