// File metadata & access control inside the Durable Object (`AlurkerjaDb`).
// Actual bytes live in Cloudflare R2 (`FILES`, handled in `uploads.ts`).

import { getSetting } from '@/features/settings/read'
import { canEditOrCompleteTask, canViewTask } from './access'
import { logActivity } from './activity'
import {
  parseStoredSchema,
  type FileFieldValue,
  type FileMeta,
  type FileUploadTarget,
  type LibraryScope,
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
      return { ok: false, status: 403, error: 'Hanya Admin atau Builder yang dapat mengunggah file ke alur kerja organisasi.' }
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
  }>(
    `SELECT r.id, r.workflow_id, r.started_by, w.scope, w.owner_id, v.schema_json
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
    return { ok: false, status: 400, error: 'Field unggahan file tidak ditemukan pada tugas ini.' }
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
      let values: RunValues = {}
      try {
        const parsed = JSON.parse(run.values_json)
        if (parsed && typeof parsed === 'object') values = parsed as RunValues
      } catch {
        values = {}
      }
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
  return { ok: true, data: mapFileMeta(row) }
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

/** Deletes a file record after checking edit permissions; returns its `r2Key` for R2 deletion. */
export function deleteFile(
  sql: SqlStorage,
  actorId: number,
  fileId: number,
  now = Date.now(),
): Result<{ deleted: true; r2Key: string }> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'File tidak ditemukan.' }

  const row = sql.exec<FileRow>(
    `SELECT id, r2_key, owner_id, workflow_id, run_id, task_key, widget_key, filename, content_type, size_bytes, created_at
     FROM ak_files
     WHERE id = ?`,
    fileId,
  ).toArray()[0]
  if (!row) return { ok: false, status: 404, error: 'File tidak ditemukan.' }

  let allowed = actor.orgRole === 'admin'
  if (!allowed && row.run_id !== null && row.task_key) {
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
    const schema = parseStoredSchema(run.schema_json)
    const taskDef = schema.tasks.find((t) => t.key === row.task_key)
    if (!canViewTask(actor, taskDef)) return { ok: false, status: 404, error: 'File tidak ditemukan.' }
    const taskRun = loadTaskRunsForFileCheck(sql, run.id).find((t) => t.taskKey === row.task_key)
    if (taskDef && taskRun && canEditOrCompleteTask(actor, taskDef, taskRun)) allowed = true
  } else if (!allowed && row.workflow_id !== null) {
    const wf = sql.exec<{ scope: LibraryScope; owner_id: number }>(
      'SELECT scope, owner_id FROM ak_workflows WHERE id = ?',
      row.workflow_id,
    ).toArray()[0]
    if (!wf) return { ok: false, status: 404, error: 'File tidak ditemukan.' }
    if (wf.scope === 'private' && wf.owner_id !== actor.userId) {
      return { ok: false, status: 404, error: 'File tidak ditemukan.' }
    }
    allowed = canManageScope(actor, wf.scope, wf.owner_id)
  } else if (!allowed && row.owner_id === actor.userId) {
    allowed = true
  }

  if (!allowed) {
    return { ok: false, status: 403, error: 'Anda tidak memiliki izin menghapus file ini.' }
  }

  sql.exec('DELETE FROM ak_files WHERE id = ?', row.id)

  if (row.run_id !== null && row.widget_key) {
    const run = sql.exec<{ id: number; status: 'active' | 'completed' | 'archived'; values_json: string; schema_json: string }>(
      `SELECT r.id, r.status, r.values_json, v.schema_json
       FROM ak_workflow_runs r
       JOIN ak_workflow_versions v ON v.id = r.version_id
       WHERE r.id = ?`,
      row.run_id,
    ).toArray()[0]
    if (run) {
      let values: RunValues = {}
      try {
        const parsed = JSON.parse(run.values_json)
        if (parsed && typeof parsed === 'object') values = parsed as RunValues
      } catch {
        values = {}
      }
      const current = values[row.widget_key]
      if (current && typeof current === 'object' && !Array.isArray(current) && 'fileId' in current && current.fileId === row.id) {
        values[row.widget_key] = null
        sql.exec('UPDATE ak_workflow_runs SET values_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(values), now, run.id)
        syncVisibilityAndRunStatus(sql, run.id, run.status, parseStoredSchema(run.schema_json), values, now)
      }
      emitChange(sql, { t: 'run', runId: run.id })
    }
  }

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
