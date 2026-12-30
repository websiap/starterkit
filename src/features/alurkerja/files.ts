// File metadata & access control inside the Durable Object (`AlurkerjaDb`).
// Actual bytes live in Cloudflare R2 (`FILES`, handled in `uploads.ts`).

import { getSetting } from '@/features/settings/read'
import { canEditOrCompleteTask, canViewTask } from './access'
import { logActivity } from './activity'
import { addJob } from './jobs'
import {
  FILES_LOCKED_ERROR,
  fileIdOf,
  filesLocked,
  parseStoredSchema,
  type FileFieldValue,
  type FileMeta,
  type FileUploadTarget,
  type LibraryScope,
  type RunStatus,
  type RunValues,
} from './contract'
import { emitChange } from './realtime'
import { canAccessRun, loadTaskRunsForFileCheck, syncVisibilityAndRunStatus } from './runs'
import { getMembership } from './server'
import { canManageScope, canViewWorkflow } from './workflows'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

type FileRow = {
  id: number
  r2_key: string
  owner_id: number | null
  workflow_id: number | null
  run_id: number | null
  task_key: string | null
  widget_key: string | null
  filename: string
  content_type: string
  size_bytes: number
  created_at: number
}

export type PreparedUpload = {
  r2Prefix: string
  maxBytes: number
  scope: LibraryScope
  workflowId: number | null
  runId: number | null
}

function maxUploadBytes(sql: SqlStorage): number {
  const configured = Number(getSetting(sql, 'alurkerja.maxUploadMb') ?? 25)
  const clamped = Number.isFinite(configured) ? Math.min(Math.max(Math.round(configured), 1), 95) : 25
  return clamped * 1024 * 1024
}

function parseValues(json: string): RunValues {
  try {
    const parsed = JSON.parse(json)
    return parsed && typeof parsed === 'object' ? parsed as RunValues : {}
  } catch {
    return {}
  }
}

function mapFileMeta(row: FileRow): FileMeta {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workflowId: row.workflow_id,
    runId: row.run_id,
    taskKey: row.task_key,
    widgetKey: row.widget_key,
    filename: row.filename,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at,
  }
}

/** Validates upload permission & computes R2 key prefix + max size before writing bytes to R2. */
export function prepareFileUpload(sql: SqlStorage, actorId: number, target: FileUploadTarget): Result<PreparedUpload> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Tidak ditemukan.' }
  const maxBytes = maxUploadBytes(sql)

  if (target.type === 'workflow_widget') {
    if (actor.orgRole === 'guest') return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
    const wf = sql.exec<{ id: number; scope: LibraryScope; owner_id: number }>(
      'SELECT id, scope, owner_id FROM ak_workflows WHERE id = ?',
      target.workflowId,
    ).toArray()[0]
    if (!wf) return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
    if (wf.scope === 'private' && wf.owner_id !== actor.userId && actor.orgRole !== 'admin') {
      return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
    }
    if (!canManageScope(actor, wf.scope, wf.owner_id)) {
      return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengunggah file ke alur kerja organisasi.' }
    }
    const r2Prefix = wf.scope === 'private' ? `users/${wf.owner_id}/workflows/${wf.id}` : `org/workflows/${wf.id}`
    return { ok: true, data: { r2Prefix, maxBytes, scope: wf.scope, workflowId: wf.id, runId: null } }
  }

  // target.type === 'run_field'
  const run = sql.exec<{
    id: number
    workflow_id: number
    started_by: number
    scope: LibraryScope
    owner_id: number
    schema_json: string
    status: RunStatus
    values_json: string
  }>(
    `SELECT r.id, r.workflow_id, r.started_by, r.status, r.values_json, w.scope, w.owner_id, v.schema_json
     FROM ak_workflow_runs r
     JOIN ak_workflows w ON w.id = r.workflow_id
     JOIN ak_workflow_versions v ON v.id = r.version_id
     WHERE r.id = ?`,
    target.runId,
  ).toArray()[0]
  if (!run || !canAccessRun(sql, actor, run)) {
    return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  }

  const schema = parseStoredSchema(run.schema_json)
  const taskDef = schema.tasks.find((t) => t.key === target.taskKey)
  const taskRun = loadTaskRunsForFileCheck(sql, run.id).find((t) => t.taskKey === target.taskKey)
  if (!taskDef || !taskRun || !canViewTask(actor, taskDef)) {
    return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }
  }
  if (!canEditOrCompleteTask(actor, taskDef, taskRun)) {
    return { ok: false, status: 403, error: 'Anda tidak memiliki izin mengunggah file pada tugas ini.' }
  }
  const field = taskDef.widgets.find((w) => w.kind === 'field' && w.key === target.widgetKey && w.type === 'file_upload')
  if (!field) {
    return { ok: false, status: 400, error: 'Isian file tidak ditemukan pada tugas ini.' }
  }
  if (filesLocked(run.status, taskRun.status) && fileIdOf(parseValues(run.values_json)[target.widgetKey]) !== null) {
    return { ok: false, status: 409, error: FILES_LOCKED_ERROR }
  }

  const r2Prefix = run.scope === 'private' ? `users/${run.owner_id}/runs/${run.id}` : `org/runs/${run.id}`
  return { ok: true, data: { r2Prefix, maxBytes, scope: run.scope, workflowId: run.workflow_id, runId: run.id } }
}

/** Records an uploaded R2 object in `ak_files`, and for `run_field` atomically attaches it to `values_json`. */
export function recordUploadedFile(
  sql: SqlStorage,
  actorId: number,
  target: FileUploadTarget,
  meta: { r2Key: string; filename: string; contentType: string; sizeBytes: number },
  now = Date.now(),
): Result<FileMeta> {
  const prep = prepareFileUpload(sql, actorId, target)
  if (!prep.ok) return prep

  const row = sql.exec<FileRow>(
    `INSERT INTO ak_files (r2_key, owner_id, workflow_id, run_id, task_key, widget_key, filename, content_type, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING id, r2_key, owner_id, workflow_id, run_id, task_key, widget_key, filename, content_type, size_bytes, created_at`,
    meta.r2Key,
    actorId,
    prep.data.workflowId,
    prep.data.runId,
    target.type === 'run_field' ? target.taskKey : (target.taskKey ?? null),
    target.widgetKey,
    meta.filename,
    meta.contentType,
    meta.sizeBytes,
    now,
  ).one()

  if (target.type === 'run_field') {
    const run = sql.exec<{ id: number; status: 'active' | 'completed' | 'archived'; values_json: string; schema_json: string }>(
      `SELECT r.id, r.status, r.values_json, v.schema_json
       FROM ak_workflow_runs r
       JOIN ak_workflow_versions v ON v.id = r.version_id
       WHERE r.id = ?`,
      target.runId,
    ).toArray()[0]
    if (run) {
      const values = parseValues(run.values_json)
      const fieldVal: FileFieldValue = {
        fileId: row.id,
        filename: row.filename,
        contentType: row.content_type,
        sizeBytes: row.size_bytes,
      }
      values[target.widgetKey] = fieldVal
      sql.exec('UPDATE ak_workflow_runs SET values_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(values), now, run.id)
      syncVisibilityAndRunStatus(sql, run.id, run.status, parseStoredSchema(run.schema_json), values, now)
      emitChange(sql, { t: 'run', runId: run.id })
    }
  } else {
    // The file it replaces goes when the draft that uses the new one is saved (saveWorkflow).
    emitChange(sql, { t: 'library' })
  }

  logActivity(
    sql,
    actorId,
    'file.uploaded',
    'file',
    row.id,
    `Mengunggah file "${row.filename}"`,
    { runId: row.run_id, workflowId: row.workflow_id, sizeBytes: row.size_bytes },
    now,
  )
  if (target.type === 'run_field') dropReplacedFiles(sql, actorId, { runId: target.runId }, target.widgetKey, row.id, now)
  return { ok: true, data: mapFileMeta(row) }
}

/** Whether a file still exists, so that a page opened before it was replaced cannot save its old number again. */
export const fileExists = (sql: SqlStorage, id: number): boolean => sql.exec('SELECT 1 FROM ak_files WHERE id = ?', id).toArray().length > 0

/**
 * Whether anything still refers to a file: a run, a version, a draft, a link typed into a page, a comment, a note, a
 * description, a task of somebody's own, or a data set, or, for a file of a run, a decision or a finished task recorded
 * while it was there. The field that lets go of the file must be written first, or it counts too.
 * It reads all those texts once, which is fine for something as rare as replacing or removing a file.
 */
function isReferenced(sql: SqlStorage, file: FileRow): boolean {
  // Stored JSON is written by JSON.stringify: no spaces, and a comma or brace after the number.
  const value = `*"fileId":${file.id}[,}]*`
  const link = `*/alurkerja/files/${file.id}[^0-9]*`
  const inText = (column: string, table: string) => `SELECT 1 FROM ${table} WHERE ${column} || ' ' GLOB ?2`
  const inJson = (column: string, table: string) => `SELECT 1 FROM ${table} WHERE ${column} GLOB ?1 OR ${column} GLOB ?2`
  const found = [
    inJson('draft_json', 'ak_workflows'),
    inJson('schema_json', 'ak_workflow_versions'),
    inJson('values_json', 'ak_workflow_runs'),
    inText('content_json', 'ak_pages'),
    inText('content_json', 'ak_page_revisions'),
    inText('body', 'ak_comments'),
    inText('note', 'ak_approvals'),
    inText('data_json', 'ak_data_set_rows'),
    inText('description', 'ak_workflows'),
    inText('description', 'ak_data_sets'),
    inText('body_json', 'ak_standalone_tasks'),
  ].some((query) => sql.exec(`${query} LIMIT 1`, value, link).toArray().length > 0)
  if (found || file.run_id === null) return found
  return sql.exec(
    `SELECT 1 FROM ak_approvals WHERE run_id = ?1 AND created_at >= ?2
     UNION ALL
     SELECT 1 FROM ak_activity_log l JOIN ak_task_runs t ON t.id = l.entity_id
     WHERE l.entity_type = 'task_run' AND l.action = 'task.completed' AND l.created_at >= ?2 AND t.run_id = ?1 AND t.task_key = ?3
     LIMIT 1`,
    file.run_id,
    file.created_at,
    file.task_key,
  ).toArray().length > 0
}

/** Removes the older files of one widget, now that it holds `currentId`, except those something still refers to. The alarm deletes the objects. */
export function dropReplacedFiles(
  sql: SqlStorage,
  actorId: number,
  owner: { runId: number } | { workflowId: number },
  widgetKey: string,
  currentId: number,
  now: number,
): void {
  const [where, id] = 'runId' in owner ? ['run_id = ?', owner.runId] as const : ['run_id IS NULL AND workflow_id = ?', owner.workflowId] as const
  const older = sql.exec<FileRow>(
    `SELECT id, r2_key, owner_id, workflow_id, run_id, task_key, widget_key, filename, content_type, size_bytes, created_at
     FROM ak_files WHERE ${where} AND widget_key = ? AND id < ? ORDER BY id DESC LIMIT 20`,
    id,
    widgetKey,
    currentId,
  ).toArray().filter((file) => !isReferenced(sql, file))
  if (!older.length) return
  for (const file of older) {
    sql.exec('DELETE FROM ak_files WHERE id = ?', file.id)
    logActivity(sql, actorId, 'file.deleted', 'file', file.id, `Menghapus file lama "${file.filename}" karena sudah diganti`, undefined, now)
  }
  addJob(sql, 'file_delete', { keys: older.map((file) => file.r2_key) }, now)
}

/** Checks if `actorId` may download `fileId`; returns R2 key + metadata or 404. */
export function getFileAccess(
  sql: SqlStorage,
  actorId: number,
  fileId: number,
): Result<{ file: FileMeta; r2Key: string }> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'File tidak ditemukan.' }

  const row = sql.exec<FileRow>(
    `SELECT id, r2_key, owner_id, workflow_id, run_id, task_key, widget_key, filename, content_type, size_bytes, created_at
     FROM ak_files
     WHERE id = ?`,
    fileId,
  ).toArray()[0]
  if (!row) return { ok: false, status: 404, error: 'File tidak ditemukan.' }

  if (actor.orgRole === 'admin') {
    return { ok: true, data: { file: mapFileMeta(row), r2Key: row.r2_key } }
  }

  if (row.run_id !== null) {
    const run = sql.exec<{ id: number; started_by: number; schema_json: string }>(
      `SELECT r.id, r.started_by, v.schema_json
       FROM ak_workflow_runs r
       JOIN ak_workflow_versions v ON v.id = r.version_id
       WHERE r.id = ?`,
      row.run_id,
    ).toArray()[0]
    if (!run || !canAccessRun(sql, actor, run)) {
      return { ok: false, status: 404, error: 'File tidak ditemukan.' }
    }
    if (row.task_key) {
      const schema = parseStoredSchema(run.schema_json)
      const taskDef = schema.tasks.find((t) => t.key === row.task_key)
      if (!canViewTask(actor, taskDef)) {
        return { ok: false, status: 404, error: 'File tidak ditemukan.' }
      }
    }
    return { ok: true, data: { file: mapFileMeta(row), r2Key: row.r2_key } }
  }

  if (row.workflow_id !== null) {
    const wf = sql.exec<{ id: number; scope: LibraryScope; owner_id: number; published_version_id: number | null; draft_json: string }>(
      'SELECT id, scope, owner_id, published_version_id, draft_json FROM ak_workflows WHERE id = ?',
      row.workflow_id,
    ).toArray()[0]
    if (!wf) return { ok: false, status: 404, error: 'File tidak ditemukan.' }
    const granted = { ok: true as const, data: { file: mapFileMeta(row), r2Key: row.r2_key } }
    if (canManageScope(actor, wf.scope, wf.owner_id)) return granted

    // Anyone else reads the `file` content widgets of the tasks they see, in the template or in a run of this workflow.
    const shownIn = (raw: string) => parseStoredSchema(raw).tasks.some(
      (t) => canViewTask(actor, t) && t.widgets.some((w) => w.kind === 'content' && w.type === 'file' && w.fileId === row.id),
    )
    const versionIds = new Set<number>()
    if (canViewWorkflow(actor, wf)) {
      if (shownIn(wf.draft_json)) return granted
      if (wf.published_version_id !== null) versionIds.add(wf.published_version_id)
    }
    const runs = sql.exec<{ id: number; started_by: number; version_id: number }>(
      'SELECT id, started_by, version_id FROM ak_workflow_runs WHERE workflow_id = ?',
      wf.id,
    )
    for (const run of runs.toArray()) {
      if (!versionIds.has(run.version_id) && canAccessRun(sql, actor, run)) versionIds.add(run.version_id)
    }
    for (const versionId of versionIds) {
      const version = sql.exec<{ schema_json: string }>('SELECT schema_json FROM ak_workflow_versions WHERE id = ?', versionId).one()
      if (shownIn(version.schema_json)) return granted
    }
    return { ok: false, status: 404, error: 'File tidak ditemukan.' }
  }

  if (row.owner_id === actor.userId) {
    return { ok: true, data: { file: mapFileMeta(row), r2Key: row.r2_key } }
  }
  return { ok: false, status: 404, error: 'File tidak ditemukan.' }
}

/**
 * "Hapus" on a file. `field`: the run and field it is removed from; without it, the ones it was uploaded to. That field
 * becomes empty. The file itself goes only when it was uploaded to that run and nothing refers to it any more: then
 * `r2Key` is the object to delete, otherwise null. A file of a template goes only when nothing shows it.
 */
export function deleteFile(
  sql: SqlStorage,
  actorId: number,
  fileId: number,
  field?: { runId: number; widgetKey: string },
  now = Date.now(),
): Result<{ deleted: boolean; r2Key: string | null }> {
  const notFound = { ok: false as const, status: 404, error: 'File tidak ditemukan.' }
  const forbidden = { ok: false as const, status: 403, error: 'Anda tidak memiliki izin menghapus file ini.' }
  const actor = getMembership(sql, actorId)
  if (!actor) return notFound

  const row = sql.exec<FileRow>(
    `SELECT id, r2_key, owner_id, workflow_id, run_id, task_key, widget_key, filename, content_type, size_bytes, created_at
     FROM ak_files
     WHERE id = ?`,
    fileId,
  ).toArray()[0]
  if (!row) return notFound

  const from = field ?? (row.run_id !== null && row.widget_key ? { runId: row.run_id, widgetKey: row.widget_key } : null)
  if (from) {
    const run = sql.exec<{ id: number; started_by: number; status: RunStatus; values_json: string; schema_json: string }>(
      `SELECT r.id, r.started_by, r.status, r.values_json, v.schema_json
       FROM ak_workflow_runs r
       JOIN ak_workflow_versions v ON v.id = r.version_id
       WHERE r.id = ?`,
      from.runId,
    ).toArray()[0]
    if (!run || !canAccessRun(sql, actor, run)) return notFound
    const schema = parseStoredSchema(run.schema_json)
    const taskDef = schema.tasks.find((t) => t.widgets.some((w) => w.kind === 'field' && w.key === from.widgetKey))
    const taskRun = loadTaskRunsForFileCheck(sql, run.id).find((t) => t.taskKey === taskDef?.key)
    if (!taskDef || !taskRun || !canViewTask(actor, taskDef)) return notFound
    if (!canEditOrCompleteTask(actor, taskDef, taskRun)) return forbidden
    const values = parseValues(run.values_json)
    const holds = fileIdOf(values[from.widgetKey]) === row.id
    if (field && !holds) return notFound
    if (filesLocked(run.status, taskRun.status)) return { ok: false, status: 409, error: FILES_LOCKED_ERROR }
    if (holds) {
      values[from.widgetKey] = null
      sql.exec('UPDATE ak_workflow_runs SET values_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(values), now, run.id)
      syncVisibilityAndRunStatus(sql, run.id, run.status, schema, values, now)
      emitChange(sql, { t: 'run', runId: run.id })
    }
    // Whoever may edit this run need not have a right to a file of another one.
    if (row.run_id !== run.id || isReferenced(sql, row)) {
      if (holds) logActivity(sql, actorId, 'file.removed', 'file', row.id, `Menghapus file "${row.filename}" dari isian`, { runId: run.id }, now)
      return { ok: true, data: { deleted: false, r2Key: null } }
    }
  } else {
    if (row.workflow_id !== null) {
      const wf = sql.exec<{ scope: LibraryScope; owner_id: number }>(
        'SELECT scope, owner_id FROM ak_workflows WHERE id = ?',
        row.workflow_id,
      ).toArray()[0]
      if (actor.orgRole !== 'admin') {
        if (!wf || (wf.scope === 'private' && wf.owner_id !== actor.userId)) return notFound
        if (!canManageScope(actor, wf.scope, wf.owner_id)) return forbidden
      }
    } else if (actor.orgRole !== 'admin' && row.owner_id !== actor.userId) {
      return forbidden
    }
    if (isReferenced(sql, row)) return { ok: false, status: 409, error: 'File ini masih dipakai, jadi tidak bisa dihapus.' }
  }

  sql.exec('DELETE FROM ak_files WHERE id = ?', row.id)
  logActivity(sql, actorId, 'file.deleted', 'file', row.id, `Menghapus file "${row.filename}"`, undefined, now)
  return { ok: true, data: { deleted: true, r2Key: row.r2_key } }
}

/** Removes any remaining user-only file metadata rows after `userDeleted`. */
export function cleanupDeletedUserFiles(sql: SqlStorage, userId: number): { removed: number } {
  const prefix = `users/${userId}/%`
  const count = sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM ak_files WHERE r2_key LIKE ?', prefix).one().c
  if (count > 0) {
    sql.exec('DELETE FROM ak_files WHERE r2_key LIKE ?', prefix)
  }
  return { removed: count }
}
