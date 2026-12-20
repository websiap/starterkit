// Comments (`ak_comments`), in-app notifications (`ak_notifications`), and Global Search (`⌘+K`).
// Runs inside the Durable Object (`AlurkerjaDb`); access is enforced here.

import { expandPrincipalUserIds, logActivity, notifyUsers } from './activity'
import {
  EMPTY_WORKFLOW_SCHEMA,
  parseWorkflowSchema,
  type CommentEntityType,
  type CommentInput,
  type CommentItem,
  type GlobalSearchItem,
  type GlobalSearchPayload,
  type LibraryScope,
  type NotificationsPayload,
  type OrgMembership,
  type PageStatus,
  type PrincipalRef,
} from './contract'
import { canViewPage } from './pages'
import { emitChange } from './realtime'
import { canAccessRun, canViewTask } from './runs'
import { getMembership } from './server'
import { canViewWorkflow } from './workflows'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

type EntityAccess = {
  allowed: true
  title: string
  href: string
  notifyUserIds: number[]
  runId?: number
  pageId?: number
}

function resolveCommentEntity(
  sql: SqlStorage,
  actor: OrgMembership,
  entityType: CommentEntityType,
  entityId: number,
): EntityAccess | null {
  if (entityType === 'run') {
    const run = sql.exec<{ id: number; title: string; started_by: number }>(
      'SELECT id, title, started_by FROM ak_workflow_runs WHERE id = ?',
      entityId,
    ).toArray()[0]
    if (!run || !canAccessRun(sql, actor, run)) return null
    const assignees = sql.exec<{ principal_type: 'user' | 'group'; principal_id: number }>(
      `SELECT DISTINCT a.principal_type, a.principal_id
       FROM ak_task_runs tr
       JOIN ak_task_assignees a ON a.task_run_id = tr.id
       WHERE tr.run_id = ?`,
      run.id,
    ).toArray().map((r): PrincipalRef => ({ type: r.principal_type, id: r.principal_id }))
    const notifyUserIds = [run.started_by, ...expandPrincipalUserIds(sql, assignees)]
    return {
      allowed: true,
      title: run.title,
      href: `/app/runs/${run.id}`,
      notifyUserIds,
      runId: run.id,
    }
  }

  if (entityType === 'task_run') {
    const task = sql.exec<{
      id: number
      run_id: number
      task_key: string
      title: string
      run_title: string
      started_by: number
      schema_json: string
    }>(
      `SELECT tr.id, tr.run_id, tr.task_key, tr.title, r.title AS run_title, r.started_by, v.schema_json
       FROM ak_task_runs tr
       JOIN ak_workflow_runs r ON r.id = tr.run_id
       JOIN ak_workflow_versions v ON v.id = r.version_id
       WHERE tr.id = ?`,
      entityId,
    ).toArray()[0]
    if (!task || !canAccessRun(sql, actor, { id: task.run_id, started_by: task.started_by })) return null
    let schema = EMPTY_WORKFLOW_SCHEMA
    try {
      const parsed = parseWorkflowSchema(JSON.parse(task.schema_json))
      if (parsed.ok) schema = parsed.schema
    } catch {
      // keep empty
    }
    const taskDef = schema.tasks.find((t) => t.key === task.task_key)
    if (!canViewTask(actor, taskDef)) return null
    const assignees = sql.exec<{ principal_type: 'user' | 'group'; principal_id: number }>(
      'SELECT principal_type, principal_id FROM ak_task_assignees WHERE task_run_id = ?',
      task.id,
    ).toArray().map((r): PrincipalRef => ({ type: r.principal_type, id: r.principal_id }))
    const notifyUserIds = [task.started_by, ...expandPrincipalUserIds(sql, assignees)]
    return {
      allowed: true,
      title: `${task.title} (${task.run_title})`,
      href: `/app/runs/${task.run_id}?task=${encodeURIComponent(task.task_key)}`,
      notifyUserIds,
      runId: task.run_id,
    }
  }

  // entityType === 'page'
  const page = sql.exec<{ id: number; title: string; scope: LibraryScope; owner_id: number; status: PageStatus }>(
    'SELECT id, title, scope, owner_id, status FROM ak_pages WHERE id = ?',
    entityId,
  ).toArray()[0]
  if (!page || !canViewPage(actor, page)) return null
  return {
    allowed: true,
    title: page.title,
    href: `/app/pages/${page.id}`,
    notifyUserIds: [page.owner_id],
    pageId: page.id,
  }
}

export function listComments(
  sql: SqlStorage,
  actorId: number,
  entityType: CommentEntityType,
  entityId: number,
): Result<CommentItem[]> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Tidak ditemukan.' }
  const target = resolveCommentEntity(sql, actor, entityType, entityId)
  if (!target) return { ok: false, status: 404, error: 'Tidak ditemukan.' }

  const rows = sql.exec<{
    id: number
    entity_type: CommentEntityType
    entity_id: number
    author_id: number
    author_name: string
    body: string
    created_at: number
  }>(
    `SELECT c.id, c.entity_type, c.entity_id, c.author_id,
            COALESCE(NULLIF(u.display_name, ''), u.username) AS author_name,
            c.body, c.created_at
     FROM ak_comments c
     JOIN users u ON u.id = c.author_id
     WHERE c.entity_type = ? AND c.entity_id = ? AND c.deleted_at IS NULL
     ORDER BY c.created_at ASC, c.id ASC
     LIMIT 200`,
    entityType,
    entityId,
  ).toArray()

  return {
    ok: true,
    data: rows.map((r) => ({
      id: r.id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      authorId: r.author_id,
      authorName: r.author_name,
      body: r.body,
      createdAt: r.created_at,
      canDelete: actor.orgRole === 'admin' || r.author_id === actor.userId,
    })),
  }
}

export function addComment(
  sql: SqlStorage,
  actorId: number,
  input: CommentInput,
  now = Date.now(),
): Result<CommentItem> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Tidak ditemukan.' }
  const target = resolveCommentEntity(sql, actor, input.entityType, input.entityId)
  if (!target) return { ok: false, status: 404, error: 'Tidak ditemukan.' }

  const inserted = sql.exec<{ id: number }>(
    `INSERT INTO ak_comments (entity_type, entity_id, author_id, body, created_at)
     VALUES (?, ?, ?, ?, ?)
     RETURNING id`,
    input.entityType,
    input.entityId,
    actorId,
    input.body,
    now,
  ).one()

  const authorRow = sql.exec<{ name: string }>(
    "SELECT COALESCE(NULLIF(display_name, ''), username) AS name FROM users WHERE id = ?",
    actorId,
  ).toArray()[0]
  const authorName = authorRow?.name ?? `User #${actorId}`

  notifyUsers(
    sql,
    target.notifyUserIds,
    'comment',
    `${authorName} mengomentari "${target.title}"`,
    target.href,
    actorId,
    now,
  )
  logActivity(
    sql,
    actorId,
    'comment.created',
    'comment',
    inserted.id,
    `Mengomentari "${target.title}"`,
    { entityType: input.entityType, entityId: input.entityId },
    now,
  )
  emitChange(sql, { t: 'comments', entityType: input.entityType, entityId: input.entityId })
  if (target.runId) emitChange(sql, { t: 'run', runId: target.runId })
  if (target.pageId) emitChange(sql, { t: 'page', pageId: target.pageId })

  return {
    ok: true,
    data: {
      id: inserted.id,
      entityType: input.entityType,
      entityId: input.entityId,
      authorId: actorId,
      authorName,
      body: input.body,
      createdAt: now,
      canDelete: true,
    },
  }
}

export function deleteComment(sql: SqlStorage, actorId: number, commentId: number, now = Date.now()): Result<{ deleted: true }> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Komentar tidak ditemukan.' }

  const row = sql.exec<{ id: number; entity_type: CommentEntityType; entity_id: number; author_id: number }>(
    'SELECT id, entity_type, entity_id, author_id FROM ak_comments WHERE id = ? AND deleted_at IS NULL',
    commentId,
  ).toArray()[0]
  if (!row) return { ok: false, status: 404, error: 'Komentar tidak ditemukan.' }

  const target = resolveCommentEntity(sql, actor, row.entity_type, row.entity_id)
  if (!target) return { ok: false, status: 404, error: 'Komentar tidak ditemukan.' }

  if (actor.orgRole !== 'admin' && row.author_id !== actor.userId) {
    return { ok: false, status: 403, error: 'Anda tidak memiliki izin menghapus komentar ini.' }
  }

  sql.exec('UPDATE ak_comments SET deleted_at = ? WHERE id = ?', now, commentId)
  logActivity(
    sql,
    actorId,
    'comment.deleted',
    'comment',
    commentId,
    `Menghapus komentar pada "${target.title}"`,
    { entityType: row.entity_type, entityId: row.entity_id },
    now,
  )
  emitChange(sql, { t: 'comments', entityType: row.entity_type, entityId: row.entity_id })
  return { ok: true, data: { deleted: true } }
}

// --- Notifications ---

export function listNotifications(sql: SqlStorage, actorId: number): Result<NotificationsPayload> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Tidak ditemukan.' }

  const unread = sql.exec<{ n: number }>(
    'SELECT COUNT(*) AS n FROM ak_notifications WHERE user_id = ? AND read_at IS NULL',
    actorId,
  ).one().n

  const rows = sql.exec<{ id: number; kind: string; title: string; href: string; read_at: number | null; created_at: number }>(
    `SELECT id, kind, title, href, read_at, created_at
     FROM ak_notifications
     WHERE user_id = ?
     ORDER BY created_at DESC, id DESC
     LIMIT 50`,
    actorId,
  ).toArray()

  return {
    ok: true,
    data: {
      unread,
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        href: r.href,
        readAt: r.read_at,
        createdAt: r.created_at,
      })),
    },
  }
}

export function markNotificationsRead(
  sql: SqlStorage,
  actorId: number,
  notificationId?: number,
  now = Date.now(),
): Result<{ unread: number }> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Tidak ditemukan.' }

  if (notificationId !== undefined) {
    sql.exec(
      'UPDATE ak_notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?',
      now,
      notificationId,
      actorId,
    )
  } else {
    sql.exec('UPDATE ak_notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', now, actorId)
  }

  const unread = sql.exec<{ n: number }>(
    'SELECT COUNT(*) AS n FROM ak_notifications WHERE user_id = ? AND read_at IS NULL',
    actorId,
  ).one().n
  emitChange(sql, { t: 'notifications', userId: actorId })
  return { ok: true, data: { unread } }
}

// --- Global Search (⌘+K) ---

export function globalSearch(sql: SqlStorage, actorId: number, rawQuery: string): Result<GlobalSearchPayload> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Tidak ditemukan.' }

  const q = rawQuery.trim()
  if (q.length < 2) return { ok: true, data: { items: [] } }
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`
  const items: GlobalSearchItem[] = []

  // 1. Workflows (hidden from guest)
  if (actor.orgRole !== 'guest') {
    const workflows = sql.exec<{
      id: number
      scope: LibraryScope
      owner_id: number
      title: string
      emoji: string
      published_version_id: number | null
    }>(
      `SELECT id, scope, owner_id, title, emoji, published_version_id
       FROM ak_workflows
       WHERE status = 'active' AND (title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')
       ORDER BY updated_at DESC
       LIMIT 20`,
      like,
      like,
    ).toArray()

    for (const w of workflows) {
      if (!canViewWorkflow(actor, w)) continue
      items.push({
        id: `wf:${w.id}`,
        kind: 'workflow',
        label: w.emoji ? `${w.emoji} ${w.title}` : w.title,
        description: w.published_version_id ? 'Alur kerja terbit' : 'Draft alur kerja',
        href: `/app/workflows/${w.id}`,
      })
      if (items.length >= 5) break
    }
  }

  // 2. SOP Pages (hidden from guest)
  if (actor.orgRole !== 'guest') {
    const pages = sql.exec<{
      id: number
      scope: LibraryScope
      owner_id: number
      title: string
      status: PageStatus
      current_version_no: number
    }>(
      `SELECT id, scope, owner_id, title, status, current_version_no
       FROM ak_pages
       WHERE status != 'archived' AND title LIKE ? ESCAPE '\\'
       ORDER BY updated_at DESC
       LIMIT 20`,
      like,
    ).toArray()

    let pageCount = 0
    for (const p of pages) {
      if (!canViewPage(actor, p)) continue
      items.push({
        id: `page:${p.id}`,
        kind: 'page',
        label: p.title,
        description: `Halaman SOP · v${p.current_version_no}`,
        href: `/app/pages/${p.id}`,
      })
      pageCount += 1
      if (pageCount >= 5) break
    }
  }

  // 3. Workflow Runs (filtered by canAccessRun — works for guest too!)
  const runs = sql.exec<{
    id: number
    title: string
    status: string
    started_by: number
    workflow_title: string
  }>(
    `SELECT r.id, r.title, r.status, r.started_by, w.title AS workflow_title
     FROM ak_workflow_runs r
     JOIN ak_workflows w ON w.id = r.workflow_id
     WHERE r.title LIKE ? ESCAPE '\\' OR w.title LIKE ? ESCAPE '\\'
     ORDER BY r.updated_at DESC
     LIMIT 30`,
    like,
    like,
  ).toArray()

  let runCount = 0
  for (const r of runs) {
    if (!canAccessRun(sql, actor, r)) continue
    items.push({
      id: `run:${r.id}`,
      kind: 'run',
      label: r.title,
      description: `${r.workflow_title} · ${r.status === 'completed' ? 'Selesai' : 'Berjalan'}`,
      href: `/app/runs/${r.id}`,
    })
    runCount += 1
    if (runCount >= 5) break
  }

  // 4. Data Sets (hidden from guest)
  if (actor.orgRole !== 'guest') {
    const datasets = sql.exec<{ id: number; name: string; description: string }>(
      `SELECT id, name, description
       FROM ak_data_sets
       WHERE name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\'
       ORDER BY lower(name) ASC
       LIMIT 5`,
      like,
      like,
    ).toArray()

    for (const ds of datasets) {
      items.push({
        id: `ds:${ds.id}`,
        kind: 'dataset',
        label: ds.name,
        description: ds.description || 'Data Set',
        href: `/app/datasets/${ds.id}`,
      })
    }
  }

  return { ok: true, data: { items } }
}
