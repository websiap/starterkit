// Reports table (`ListSpec` + `listPage`), Saved Views (`ak_saved_views`), and CSV export data.
// Runs inside the Durable Object (`AlurkerjaDb`); access is enforced here.

import type { ListPage, ListState } from '@/features/list/contract'
import { listPage, type ListSpec } from '@/server/list'
import { logActivity } from './activity'
import {
  EMPTY_WORKFLOW_SCHEMA,
  parseWorkflowSchema,
  type LibraryScope,
  type OrgMembership,
  type ReportFieldOption,
  type ReportRunRow,
  type RunStatus,
  type SavedView,
  type SavedViewInput,
} from './contract'
import { getMembership } from './server'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

export const REPORT_LIST_SPEC: ListSpec = {
  search: 'r.title',
  sort: {
    title: 'r.title COLLATE NOCASE',
    status: 'r.status',
    due_at: 'r.due_at',
    created_at: 'r.created_at',
    updated_at: 'r.updated_at',
  },
  defaultSort: '-created_at',
  facets: {
    status: {
      column: 'r.status',
      values: {
        active: 'active',
        completed: 'completed',
        archived: 'archived',
      },
    },
  },
  tieBreaker: 'r.id',
}

export type ReportExtra = {
  workflowId?: number | null
  assigned?: 'me' | ''
  overdue?: boolean
  fields?: string[]
}

type RawReportRow = {
  id: number
  workflow_id: number
  workflow_title: string
  workflow_emoji: string
  version_no: number
  title: string
  status: RunStatus
  started_by: number
  started_by_name: string
  due_at: number | null
  completed_at: number | null
  values_json: string
  created_at: number
  updated_at: number
}

const REPORT_TABLE = `ak_workflow_runs r
  JOIN ak_workflows w ON w.id = r.workflow_id
  JOIN ak_workflow_versions v ON v.id = r.version_id
  JOIN users u ON u.id = r.started_by`

const REPORT_COLUMNS = `r.id, r.workflow_id, w.title AS workflow_title, w.emoji AS workflow_emoji,
  v.version_no, r.title, r.status, r.started_by,
  COALESCE(NULLIF(u.display_name, ''), u.username) AS started_by_name,
  r.due_at, r.completed_at, r.values_json, r.created_at, r.updated_at`

function assigneeExistsClause(actor: OrgMembership): { sql: string; params: SqlStorageValue[] } {
  if (actor.groupIds.length === 0) {
    return {
      sql: `EXISTS (
        SELECT 1 FROM ak_task_runs tr
        JOIN ak_task_assignees a ON a.task_run_id = tr.id
        WHERE tr.run_id = r.id AND a.principal_type = 'user' AND a.principal_id = ?
      )`,
      params: [actor.userId],
    }
  }
  const ph = actor.groupIds.map(() => '?').join(', ')
  return {
    sql: `EXISTS (
      SELECT 1 FROM ak_task_runs tr
      JOIN ak_task_assignees a ON a.task_run_id = tr.id
      WHERE tr.run_id = r.id
        AND (
          (a.principal_type = 'user' AND a.principal_id = ?)
          OR (a.principal_type = 'group' AND a.principal_id IN (${ph}))
        )
    )`,
    params: [actor.userId, ...actor.groupIds],
  }
}

function buildReportBase(actor: OrgMembership, extra: ReportExtra, now: number): { where: string; params: SqlStorageValue[] } {
  const parts: string[] = []
  const params: SqlStorageValue[] = []

  if (actor.orgRole !== 'admin') {
    const assigned = assigneeExistsClause(actor)
    parts.push(`(r.started_by = ? OR ${assigned.sql})`)
    params.push(actor.userId, ...assigned.params)
  }

  if (extra.workflowId) {
    parts.push('r.workflow_id = ?')
    params.push(extra.workflowId)
  }

  if (extra.assigned === 'me') {
    const assigned = assigneeExistsClause(actor)
    parts.push(assigned.sql)
    params.push(...assigned.params)
  }

  if (extra.overdue) {
    parts.push("r.status = 'active' AND r.due_at IS NOT NULL AND r.due_at < ?")
    params.push(now)
  }

  return {
    where: parts.length ? parts.join(' AND ') : '1 = 1',
    params,
  }
}

function formatFieldDisplay(val: unknown): string {
  if (val === null || val === undefined) return ''
  if (typeof val === 'string') return val
  if (typeof val === 'number') return String(val)
  if (Array.isArray(val)) {
    if (!val.length) return ''
    if (typeof val[0] === 'string') return (val as string[]).join(', ')
    return `${val.length} baris`
  }
  if (typeof val === 'object' && 'filename' in (val as Record<string, unknown>)) {
    return String((val as Record<string, unknown>).filename ?? '')
  }
  return ''
}

function hydrateReportRows(sql: SqlStorage, rows: RawReportRow[], fieldKeys: string[]): ReportRunRow[] {
  if (!rows.length) return []
  const runIds = rows.map((r) => r.id)
  const ph = runIds.map(() => '?').join(', ')
  const counts = sql.exec<{ run_id: number; total: number; done: number }>(
    `SELECT run_id,
            SUM(CASE WHEN is_hidden = 0 THEN 1 ELSE 0 END) AS total,
            SUM(CASE WHEN is_hidden = 0 AND status IN ('completed', 'approved') THEN 1 ELSE 0 END) AS done
     FROM ak_task_runs
     WHERE run_id IN (${ph})
     GROUP BY run_id`,
    ...runIds,
  ).toArray()
  const countMap = new Map(counts.map((c) => [c.run_id, c]))

  return rows.map((r) => {
    const fields: Record<string, string> = {}
    if (fieldKeys.length) {
      let values: Record<string, unknown> = {}
      try {
        const parsed = JSON.parse(r.values_json)
        if (parsed && typeof parsed === 'object') values = parsed as Record<string, unknown>
      } catch {
        values = {}
      }
      for (const k of fieldKeys) {
        fields[k] = formatFieldDisplay(values[k])
      }
    }
    const c = countMap.get(r.id)
    return {
      id: r.id,
      workflowId: r.workflow_id,
      workflowTitle: r.workflow_title,
      workflowEmoji: r.workflow_emoji,
      versionNo: r.version_no,
      title: r.title,
      status: r.status,
      startedBy: r.started_by,
      startedByName: r.started_by_name,
      dueAt: r.due_at,
      completedAt: r.completed_at,
      totalTasks: c?.total ?? 0,
      completedTasks: c?.done ?? 0,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      fields,
    }
  })
}

export function listReportRuns(
  sql: SqlStorage,
  actorId: number,
  state: ListState,
  extra: ReportExtra,
  now = Date.now(),
): Result<ListPage<ReportRunRow>> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Laporan tidak ditemukan.' }
  }

  const base = buildReportBase(actor, extra, now)
  const page = listPage<RawReportRow>(sql, REPORT_TABLE, REPORT_COLUMNS, REPORT_LIST_SPEC, state, base)
  const fieldKeys = (extra.fields ?? []).slice(0, 10)
  return {
    ok: true,
    data: {
      total: page.total,
      items: hydrateReportRows(sql, page.items, fieldKeys),
    },
  }
}

export function exportReportRuns(
  sql: SqlStorage,
  actorId: number,
  state: ListState,
  extra: ReportExtra,
  now = Date.now(),
): Result<{ items: ReportRunRow[]; fieldKeys: string[] }> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Laporan tidak ditemukan.' }
  }
  const base = buildReportBase(actor, extra, now)
  const exportState: ListState = { ...state, page: 1, size: 5000 }
  const page = listPage<RawReportRow>(sql, REPORT_TABLE, REPORT_COLUMNS, REPORT_LIST_SPEC, exportState, base)
  const fieldKeys = (extra.fields ?? []).slice(0, 10)
  return {
    ok: true,
    data: {
      items: hydrateReportRows(sql, page.items, fieldKeys),
      fieldKeys,
    },
  }
}

export function getWorkflowReportFields(sql: SqlStorage, actorId: number, workflowId: number): Result<ReportFieldOption[]> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  }
  const wf = sql.exec<{
    id: number
    scope: LibraryScope
    owner_id: number
    published_version_id: number | null
    draft_json: string
    published_schema_json: string | null
  }>(
    `SELECT w.id, w.scope, w.owner_id, w.published_version_id, w.draft_json, v.schema_json AS published_schema_json
     FROM ak_workflows w
     LEFT JOIN ak_workflow_versions v ON v.id = w.published_version_id
     WHERE w.id = ?`,
    workflowId,
  ).toArray()[0]
  if (!wf) return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  if (wf.scope === 'private' && wf.owner_id !== actor.userId && actor.orgRole !== 'admin') {
    return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  }

  let schema = EMPTY_WORKFLOW_SCHEMA
  try {
    const parsed = parseWorkflowSchema(JSON.parse(wf.published_schema_json ?? wf.draft_json))
    if (parsed.ok) schema = parsed.schema
  } catch {
    // keep empty
  }

  const options: ReportFieldOption[] = []
  for (const task of schema.tasks) {
    for (const w of task.widgets) {
      if (w.kind === 'field') {
        options.push({ key: w.key, label: w.label, type: w.type })
      }
    }
  }
  return { ok: true, data: options }
}

// --- Saved Views ---

type SavedViewRow = {
  id: number
  owner_id: number
  scope: LibraryScope
  name: string
  query_string: string
  columns_json: string
  created_at: number
  updated_at: number
}

function parseColumnsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((c): c is string => typeof c === 'string') : []
  } catch {
    return []
  }
}

function mapSavedView(row: SavedViewRow, actor: OrgMembership): SavedView {
  const canDelete =
    actor.orgRole === 'admin'
    || (row.scope === 'org' ? actor.orgRole === 'builder' : row.owner_id === actor.userId)
  return {
    id: row.id,
    ownerId: row.owner_id,
    scope: row.scope,
    name: row.name,
    queryString: row.query_string,
    columns: parseColumnsJson(row.columns_json),
    canDelete,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listSavedViews(sql: SqlStorage, actorId: number): Result<{ views: SavedView[]; canCreateOrg: boolean }> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Tampilan tersimpan tidak ditemukan.' }
  }

  const rows = sql.exec<SavedViewRow>(
    `SELECT id, owner_id, scope, name, query_string, columns_json, created_at, updated_at
     FROM ak_saved_views
     WHERE scope = 'org' OR owner_id = ?
     ORDER BY scope ASC, lower(name) ASC, id ASC`,
    actorId,
  ).toArray()

  return {
    ok: true,
    data: {
      views: rows.map((r) => mapSavedView(r, actor)),
      canCreateOrg: actor.orgRole === 'admin' || actor.orgRole === 'builder',
    },
  }
}

export function saveSavedView(
  sql: SqlStorage,
  actorId: number,
  input: SavedViewInput,
  id?: number,
  now = Date.now(),
): Result<SavedView> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Tampilan tersimpan tidak ditemukan.' }
  }
  if (input.scope === 'org' && actor.orgRole !== 'admin' && actor.orgRole !== 'builder') {
    return { ok: false, status: 403, error: 'Hanya Admin atau Builder yang dapat menyimpan tampilan organisasi.' }
  }

  const columnsJson = JSON.stringify(input.columns)

  if (id === undefined) {
    const row = sql.exec<SavedViewRow>(
      `INSERT INTO ak_saved_views (owner_id, scope, name, query_string, columns_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       RETURNING id, owner_id, scope, name, query_string, columns_json, created_at, updated_at`,
      actorId,
      input.scope,
      input.name,
      input.queryString,
      columnsJson,
      now,
      now,
    ).one()
    logActivity(sql, actorId, 'saved_view.created', 'saved_view', row.id, `Menyimpan tampilan laporan "${row.name}"`, undefined, now)
    return { ok: true, data: mapSavedView(row, actor) }
  }

  const existing = sql.exec<SavedViewRow>(
    'SELECT id, owner_id, scope, name, query_string, columns_json, created_at, updated_at FROM ak_saved_views WHERE id = ?',
    id,
  ).toArray()[0]
  if (!existing) return { ok: false, status: 404, error: 'Tampilan tersimpan tidak ditemukan.' }
  if (existing.scope === 'private' && existing.owner_id !== actor.userId && actor.orgRole !== 'admin') {
    return { ok: false, status: 404, error: 'Tampilan tersimpan tidak ditemukan.' }
  }
  if (existing.scope === 'org' && actor.orgRole !== 'admin' && actor.orgRole !== 'builder') {
    return { ok: false, status: 403, error: 'Hanya Admin atau Builder yang dapat mengubah tampilan organisasi.' }
  }

  const row = sql.exec<SavedViewRow>(
    `UPDATE ak_saved_views
     SET scope = ?, name = ?, query_string = ?, columns_json = ?, updated_at = ?
     WHERE id = ?
     RETURNING id, owner_id, scope, name, query_string, columns_json, created_at, updated_at`,
    input.scope,
    input.name,
    input.queryString,
    columnsJson,
    now,
    id,
  ).one()
  return { ok: true, data: mapSavedView(row, actor) }
}

export function deleteSavedView(sql: SqlStorage, actorId: number, id: number, now = Date.now()): Result<{ deleted: true }> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Tampilan tersimpan tidak ditemukan.' }
  }
  const existing = sql.exec<SavedViewRow>(
    'SELECT id, owner_id, scope, name, query_string, columns_json, created_at, updated_at FROM ak_saved_views WHERE id = ?',
    id,
  ).toArray()[0]
  if (!existing) return { ok: false, status: 404, error: 'Tampilan tersimpan tidak ditemukan.' }
  if (existing.scope === 'private' && existing.owner_id !== actor.userId && actor.orgRole !== 'admin') {
    return { ok: false, status: 404, error: 'Tampilan tersimpan tidak ditemukan.' }
  }
  if (existing.scope === 'org' && actor.orgRole !== 'admin' && actor.orgRole !== 'builder') {
    return { ok: false, status: 403, error: 'Hanya Admin atau Builder yang dapat menghapus tampilan organisasi.' }
  }
  sql.exec('DELETE FROM ak_saved_views WHERE id = ?', id)
  logActivity(sql, actorId, 'saved_view.deleted', 'saved_view', id, `Menghapus tampilan laporan "${existing.name}"`, undefined, now)
  return { ok: true, data: { deleted: true } }
}
