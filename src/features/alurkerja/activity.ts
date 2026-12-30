// Append-only Activity Log and in-app notification writer inside the Durable Object (`AlurkerjaDb`).

import type { ListPage, ListState } from '@/features/list/contract'
import { listPage, type ListSpec } from '@/server/list'
import type { ActivityLogItem, PrincipalRef } from './contract'
import { addJob } from './jobs'
import { emitChange } from './realtime'

export const ACTIVITY_LIST_SPEC: ListSpec = {
  search: 'summary',
  sort: {
    created_at: 'created_at',
    action: 'action COLLATE NOCASE',
    actor_label: 'actor_label COLLATE NOCASE',
    entity_type: 'entity_type COLLATE NOCASE',
  },
  defaultSort: '-created_at',
  facets: {
    entity_type: {
      column: 'entity_type',
      values: {
        workflow: 'workflow',
        run: 'run',
        task_run: 'task_run',
        approval: 'approval',
        page: 'page',
        file: 'file',
        dataset: 'dataset',
        comment: 'comment',
        saved_view: 'saved_view',
        org: 'org',
      },
    },
  },
  tieBreaker: 'id',
}

function actorLabelOf(sql: SqlStorage, actorId: number | null): string {
  if (actorId === null) return 'Sistem'
  const row = sql.exec<{ name: string }>(
    "SELECT COALESCE(NULLIF(display_name, ''), username) AS name FROM users WHERE id = ?",
    actorId,
  ).toArray()[0]
  return (row?.name ?? `Pengguna #${actorId}`).slice(0, 160)
}

/** Appends one immutable audit row to `ak_activity_log`. Must be called inside a DO write transaction. */
export function logActivity(
  sql: SqlStorage,
  actorId: number | null,
  action: string,
  entityType: string,
  entityId: number | null,
  summary: string,
  meta?: Record<string, unknown>,
  now = Date.now(),
): void {
  const label = actorLabelOf(sql, actorId)
  const cleanSummary = summary.trim().slice(0, 400) || action
  const metaJson = meta ? JSON.stringify(meta).slice(0, 4000) : '{}'
  sql.exec(
    `INSERT INTO ak_activity_log (actor_id, actor_label, action, entity_type, entity_id, summary, meta_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    actorId,
    label,
    action.slice(0, 80),
    entityType.slice(0, 40),
    entityId,
    cleanSummary,
    metaJson,
    now,
  )
}

/** Expands a list of user/group PrincipalRefs into unique active user IDs. */
export function expandPrincipalUserIds(sql: SqlStorage, principals: PrincipalRef[]): number[] {
  const userIds = new Set<number>()
  const groupIds: number[] = []
  for (const p of principals) {
    if (p.type === 'user') userIds.add(p.id)
    else groupIds.push(p.id)
  }
  if (groupIds.length) {
    const uniqGroups = [...new Set(groupIds)]
    const ph = uniqGroups.map(() => '?').join(', ')
    const rows = sql.exec<{ user_id: number }>(
      `SELECT DISTINCT gm.user_id
       FROM ak_group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id IN (${ph}) AND u.active = 1`,
      ...uniqGroups,
    ).toArray()
    for (const r of rows) userIds.add(r.user_id)
  }
  return [...userIds]
}

/** Inserts in-app notifications for each recipient (excluding `excludeActorId`), queues them for a linked Telegram chat, and emits realtime badge updates. */
export function notifyUsers(
  sql: SqlStorage,
  recipientIds: number[],
  kind: string,
  title: string,
  href: string,
  excludeActorId?: number | null,
  now = Date.now(),
): void {
  const targets = [...new Set(recipientIds)].filter((id) => id > 0 && id !== excludeActorId)
  if (!targets.length) return
  const cleanKind = kind.slice(0, 40)
  const cleanTitle = title.trim().slice(0, 240)
  const cleanHref = href.trim().slice(0, 300)
  for (const userId of targets) {
    sql.exec(
      `INSERT INTO ak_notifications (user_id, kind, title, href, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      userId,
      cleanKind,
      cleanTitle,
      cleanHref,
      now,
    )
    if (sql.exec('SELECT 1 FROM ak_telegram_links WHERE user_id = ?', userId).toArray().length) {
      addJob(sql, 'telegram', { userId, title: cleanTitle, href: cleanHref }, now)
    }
    emitChange(sql, { t: 'notifications', userId })
  }
}

type ActivityRow = {
  id: number
  actor_id: number | null
  actor_label: string
  action: string
  entity_type: string
  entity_id: number | null
  summary: string
  created_at: number
}

export function listActivityLog(sql: SqlStorage, state: ListState): ListPage<ActivityLogItem> {
  const page = listPage<ActivityRow>(
    sql,
    'ak_activity_log',
    'id, actor_id, actor_label, action, entity_type, entity_id, summary, created_at',
    ACTIVITY_LIST_SPEC,
    state,
  )
  return {
    total: page.total,
    items: page.items.map((row) => ({
      id: row.id,
      actorId: row.actor_id,
      actorLabel: row.actor_label,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      summary: row.summary,
      createdAt: row.created_at,
    })),
  }
}
