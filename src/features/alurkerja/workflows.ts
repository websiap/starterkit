// Library, folders, workflow templates, drafts, and immutable version publishing.
// Runs inside the Durable Object (AlurkerjaDb); access is enforced here.

import {
  parseStoredSchema,
  parseWorkflowSchema,
  type Folder,
  type FolderInput,
  type LibraryPayload,
  type LibraryScope,
  type OrgMembership,
  type WorkflowDetail,
  type WorkflowSaveInput,
  type WorkflowSchemaV1,
  type WorkflowSummary,
  type WorkflowWidgetV1,
} from './contract'
import { restrictedParts, withoutRestricted } from './access'
import { logActivity } from './activity'
import { dropReplacedFiles, fileExists } from './files'
import { emitChange } from './realtime'
import { getMembership } from './server'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

type FolderRow = {
  id: number
  parent_id: number | null
  scope: LibraryScope
  owner_id: number
  name: string
  position: number
  archived_at: number | null
  created_at: number
  updated_at: number
}

type WorkflowRow = {
  id: number
  folder_id: number | null
  scope: LibraryScope
  owner_id: number
  title: string
  emoji: string
  description: string
  published_version_id: number | null
  published_version_no: number | null
  published_schema_json: string | null
  published_at: number | null
  draft_json: string
  status: 'active' | 'archived'
  created_at: number
  updated_at: number
}

function mapFolder(row: FolderRow): Folder {
  return {
    id: row.id,
    parentId: row.parent_id,
    scope: row.scope,
    ownerId: row.owner_id,
    name: row.name,
    position: row.position,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/**
 * A template as `actor` may read it. Who may edit the workflow gets all of it: they set the permissions, and saving a
 * reduced draft would delete tasks. Anyone else gets it without the tasks restricted to others, but with every role slot:
 * whoever starts a run fills them.
 */
function readableSchema(actor: OrgMembership, row: WorkflowRow, raw: string): WorkflowSchemaV1 {
  const schema = parseStoredSchema(raw)
  if (canManageScope(actor, row.scope, row.owner_id)) return schema
  return { ...withoutRestricted(schema, restrictedParts(actor, schema)), roleSlots: schema.roleSlots }
}

function mapWorkflowSummary(actor: OrgMembership, row: WorkflowRow): WorkflowSummary {
  const hasDraftChanges = row.published_schema_json === null || row.published_schema_json !== row.draft_json
  return {
    id: row.id,
    folderId: row.folder_id,
    scope: row.scope,
    ownerId: row.owner_id,
    title: row.title,
    emoji: row.emoji,
    description: row.description,
    publishedVersionId: row.published_version_id,
    publishedVersionNo: row.published_version_no,
    hasDraftChanges,
    taskCount: readableSchema(actor, row, row.draft_json).tasks.length,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapWorkflowDetail(actor: OrgMembership, row: WorkflowRow): WorkflowDetail {
  return {
    ...mapWorkflowSummary(actor, row),
    draft: readableSchema(actor, row, row.draft_json),
    publishedSchema: row.published_schema_json ? readableSchema(actor, row, row.published_schema_json) : null,
    publishedAt: row.published_at,
  }
}

export function canManageScope(actor: OrgMembership, scope: LibraryScope, ownerId: number): boolean {
  if (actor.orgRole === 'admin') return true
  if (scope === 'org') return actor.orgRole === 'builder'
  return actor.orgRole !== 'guest' && ownerId === actor.userId
}

export function canViewWorkflow(actor: OrgMembership, row: { scope: LibraryScope; owner_id: number; published_version_id: number | null }): boolean {
  if (actor.orgRole === 'admin') return true
  if (actor.orgRole === 'guest') return false
  if (row.scope === 'private') return row.owner_id === actor.userId
  if (actor.orgRole === 'builder') return true
  return row.published_version_id !== null
}

function queryWorkflowRow(sql: SqlStorage, id: number): WorkflowRow | null {
  return (
    sql.exec<WorkflowRow>(
      `SELECT w.id, w.folder_id, w.scope, w.owner_id, w.title, w.emoji, w.description,
              w.published_version_id, v.version_no AS published_version_no,
              v.schema_json AS published_schema_json, v.published_at,
              w.draft_json, w.status, w.created_at, w.updated_at
       FROM ak_workflows w
       LEFT JOIN ak_workflow_versions v ON v.id = w.published_version_id
       WHERE w.id = ?`,
      id,
    ).toArray()[0] ?? null
  )
}

function hasFolderCycle(sql: SqlStorage, folderId: number, candidateParentId: number | null): boolean {
  let cursor = candidateParentId
  let guard = 0
  while (cursor !== null && guard++ < 100) {
    if (cursor === folderId) return true
    const parent = sql.exec<{ parent_id: number | null }>('SELECT parent_id FROM ak_folders WHERE id = ?', cursor).toArray()[0]
    cursor = parent ? parent.parent_id : null
  }
  return false
}

export function listLibrary(
  sql: SqlStorage,
  actorId: number,
  options?: { scope?: LibraryScope; includeArchived?: boolean; search?: string },
): Result<LibraryPayload> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Pustaka tidak ditemukan.' }
  }

  const includeArchived = Boolean(options?.includeArchived)
  const scopeFilter = options?.scope
  const search = options?.search?.trim().toLowerCase() ?? ''

  const folderRows = sql.exec<FolderRow>(
    `SELECT id, parent_id, scope, owner_id, name, position, archived_at, created_at, updated_at
     FROM ak_folders
     WHERE (? = 1 OR archived_at IS NULL)
     ORDER BY position ASC, lower(name) ASC, id ASC`,
    includeArchived ? 1 : 0,
  ).toArray()

  const folders = folderRows
    .filter((f) => {
      if (scopeFilter && f.scope !== scopeFilter) return false
      if (actor.orgRole === 'admin') return true
      if (f.scope === 'org') return true
      return f.owner_id === actor.userId
    })
    .map(mapFolder)

  const wfRows = sql.exec<WorkflowRow>(
    `SELECT w.id, w.folder_id, w.scope, w.owner_id, w.title, w.emoji, w.description,
            w.published_version_id, v.version_no AS published_version_no,
            v.schema_json AS published_schema_json, v.published_at,
            w.draft_json, w.status, w.created_at, w.updated_at
     FROM ak_workflows w
     LEFT JOIN ak_workflow_versions v ON v.id = w.published_version_id
     WHERE (? = 1 OR w.status = 'active')
     ORDER BY w.updated_at DESC, w.id DESC`,
    includeArchived ? 1 : 0,
  ).toArray()

  const workflows = wfRows
    .filter((w) => {
      if (scopeFilter && w.scope !== scopeFilter) return false
      if (!canViewWorkflow(actor, w)) return false
      if (search && !w.title.toLowerCase().includes(search) && !w.description.toLowerCase().includes(search)) return false
      return true
    })
    .map((w) => mapWorkflowSummary(actor, w))

  return {
    ok: true,
    data: {
      folders,
      workflows,
      canCreateOrg: actor.orgRole === 'admin' || actor.orgRole === 'builder',
      orgRole: actor.orgRole,
    },
  }
}

export function saveFolder(sql: SqlStorage, actorId: number, input: FolderInput, id?: number): Result<Folder> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Folder tidak ditemukan.' }
  }

  let existing: FolderRow | null = null
  if (id !== undefined) {
    existing = sql.exec<FolderRow>(
      'SELECT id, parent_id, scope, owner_id, name, position, archived_at, created_at, updated_at FROM ak_folders WHERE id = ?',
      id,
    ).toArray()[0] ?? null
    if (!existing) return { ok: false, status: 404, error: 'Folder tidak ditemukan.' }
    if (existing.scope === 'private' && existing.owner_id !== actor.userId && actor.orgRole !== 'admin') {
      return { ok: false, status: 404, error: 'Folder tidak ditemukan.' }
    }
    if (!canManageScope(actor, existing.scope, existing.owner_id)) {
      return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengelola folder organisasi.' }
    }
  }

  const targetScope = existing ? existing.scope : input.scope
  const targetOwnerId = existing ? existing.owner_id : actor.userId

  if (existing && input.scope !== existing.scope) {
    return { ok: false, status: 400, error: 'Folder organisasi tidak bisa dijadikan pribadi, dan sebaliknya.' }
  }
  if (!canManageScope(actor, targetScope, targetOwnerId)) {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengelola folder organisasi.' }
  }

  if (input.parentId !== null) {
    const parent = sql.exec<FolderRow>(
      'SELECT id, parent_id, scope, owner_id, name, position, archived_at, created_at, updated_at FROM ak_folders WHERE id = ?',
      input.parentId,
    ).toArray()[0]
    if (!parent) return { ok: false, status: 404, error: 'Folder induk tidak ditemukan.' }
    if (parent.scope === 'private' && parent.owner_id !== actor.userId && actor.orgRole !== 'admin') {
      return { ok: false, status: 404, error: 'Folder induk tidak ditemukan.' }
    }
    if (parent.scope !== targetScope || (targetScope === 'private' && parent.owner_id !== targetOwnerId)) {
      return { ok: false, status: 400, error: 'Folder organisasi dan folder pribadi tidak bisa dicampur.' }
    }
    if (id !== undefined && hasFolderCycle(sql, id, input.parentId)) {
      return { ok: false, status: 400, error: 'Folder tidak dapat dipindahkan ke dalam dirinya sendiri.' }
    }
  }

  const now = Date.now()
  if (id === undefined) {
    const row = sql.exec<FolderRow>(
      `INSERT INTO ak_folders (parent_id, scope, owner_id, name, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       RETURNING id, parent_id, scope, owner_id, name, position, archived_at, created_at, updated_at`,
      input.parentId,
      targetScope,
      targetOwnerId,
      input.name,
      input.position ?? 0,
      now,
      now,
    ).one()
    return { ok: true, data: mapFolder(row) }
  }

  const row = sql.exec<FolderRow>(
    `UPDATE ak_folders
     SET parent_id = ?, name = ?, position = ?, updated_at = ?
     WHERE id = ?
     RETURNING id, parent_id, scope, owner_id, name, position, archived_at, created_at, updated_at`,
    input.parentId,
    input.name,
    input.position ?? existing!.position,
    now,
    id,
  ).one()
  return { ok: true, data: mapFolder(row) }
}

export function deleteFolder(sql: SqlStorage, actorId: number, id: number): Result<{ deleted: true }> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Folder tidak ditemukan.' }
  }

  const folder = sql.exec<FolderRow>(
    'SELECT id, parent_id, scope, owner_id, name, position, archived_at, created_at, updated_at FROM ak_folders WHERE id = ?',
    id,
  ).toArray()[0]
  if (!folder) return { ok: false, status: 404, error: 'Folder tidak ditemukan.' }
  if (folder.scope === 'private' && folder.owner_id !== actor.userId && actor.orgRole !== 'admin') {
    return { ok: false, status: 404, error: 'Folder tidak ditemukan.' }
  }
  if (!canManageScope(actor, folder.scope, folder.owner_id)) {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat menghapus folder organisasi.' }
  }

  const childFolders = sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM ak_folders WHERE parent_id = ?', id).one().c
  const childWorkflows = sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM ak_workflows WHERE folder_id = ?', id).one().c
  const childPages = sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM ak_pages WHERE folder_id = ?', id).one().c
  if (childFolders > 0 || childWorkflows > 0 || childPages > 0) {
    return { ok: false, status: 400, error: 'Folder masih berisi item. Pindahkan atau hapus isinya terlebih dahulu.' }
  }

  sql.exec('DELETE FROM ak_folders WHERE id = ?', id)
  return { ok: true, data: { deleted: true } }
}

export function getWorkflow(sql: SqlStorage, actorId: number, id: number): Result<WorkflowDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  const row = queryWorkflowRow(sql, id)
  if (!row || !canViewWorkflow(actor, row)) {
    return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  }
  return { ok: true, data: mapWorkflowDetail(actor, row) }
}

type FileWidget = Extract<WorkflowWidgetV1, { type: 'file' }>

/** The file widgets of a schema by key. */
const fileWidgets = (schema: WorkflowSchemaV1 | null): Map<string, FileWidget> =>
  new Map((schema?.tasks ?? []).flatMap((t) => t.widgets).filter((w): w is FileWidget => w.kind === 'content' && w.type === 'file').map((w) => [w.key, w]))

export function saveWorkflow(sql: SqlStorage, actorId: number, input: WorkflowSaveInput, id?: number): Result<WorkflowDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  }

  let existing: WorkflowRow | null = null
  if (id !== undefined) {
    existing = queryWorkflowRow(sql, id)
    if (!existing) return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
    if (existing.scope === 'private' && existing.owner_id !== actor.userId && actor.orgRole !== 'admin') {
      return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
    }
    if (!canManageScope(actor, existing.scope, existing.owner_id)) {
      return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengubah alur kerja organisasi.' }
    }
  }

  const targetScope = input.scope
  const targetOwnerId = existing ? existing.owner_id : actor.userId
  if (!canManageScope(actor, targetScope, targetOwnerId)) {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengelola alur kerja organisasi.' }
  }

  if (input.folderId !== null) {
    const folder = sql.exec<FolderRow>(
      'SELECT id, parent_id, scope, owner_id, name, position, archived_at, created_at, updated_at FROM ak_folders WHERE id = ?',
      input.folderId,
    ).toArray()[0]
    if (!folder) return { ok: false, status: 404, error: 'Folder tujuan tidak ditemukan.' }
    if (folder.scope === 'private' && folder.owner_id !== actor.userId && actor.orgRole !== 'admin') {
      return { ok: false, status: 404, error: 'Folder tujuan tidak ditemukan.' }
    }
    if (folder.scope !== targetScope || (targetScope === 'private' && folder.owner_id !== targetOwnerId)) {
      return { ok: false, status: 400, error: 'Alur kerja organisasi harus disimpan di folder organisasi, dan alur kerja pribadi di folder pribadi.' }
    }
  }

  const parsed = parseWorkflowSchema(input.draft)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }
  const oldFiles = fileWidgets(existing ? parseStoredSchema(existing.draft_json) : null)
  const newFiles = fileWidgets(parsed.schema)
  for (const [key, widget] of newFiles) {
    // A builder opened before the file was replaced still sends the old one: the new one stays.
    const old = oldFiles.get(key)
    if (old && old.fileId !== widget.fileId && !fileExists(sql, widget.fileId)) {
      Object.assign(widget, { fileId: old.fileId, filename: old.filename, contentType: old.contentType, sizeBytes: old.sizeBytes })
    }
  }
  const draftJson = JSON.stringify(parsed.schema)
  const now = Date.now()

  if (id === undefined) {
    const inserted = sql.exec<{ id: number }>(
      `INSERT INTO ak_workflows (folder_id, scope, owner_id, title, emoji, description, draft_json, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
       RETURNING id`,
      input.folderId,
      targetScope,
      targetOwnerId,
      input.title,
      input.emoji,
      input.description,
      draftJson,
      now,
      now,
    ).one()
    const created = queryWorkflowRow(sql, inserted.id)!
    logActivity(sql, actorId, 'workflow.created', 'workflow', inserted.id, `Membuat alur kerja "${input.title}"`, undefined, now)
    emitChange(sql, { t: 'library' })
    return { ok: true, data: mapWorkflowDetail(actor, created) }
  }

  sql.exec(
    `UPDATE ak_workflows
     SET folder_id = ?, scope = ?, title = ?, emoji = ?, description = ?, draft_json = ?, updated_at = ?
     WHERE id = ?`,
    input.folderId,
    targetScope,
    input.title,
    input.emoji,
    input.description,
    draftJson,
    now,
    id,
  )
  for (const [key, { fileId }] of newFiles) {
    if (oldFiles.get(key)?.fileId !== fileId) dropReplacedFiles(sql, actorId, { workflowId: id }, key, fileId, now)
  }
  emitChange(sql, { t: 'library' })
  return { ok: true, data: mapWorkflowDetail(actor, queryWorkflowRow(sql, id)!) }
}

export function archiveWorkflow(sql: SqlStorage, actorId: number, id: number, archived: boolean): Result<WorkflowSummary> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  }
  const existing = queryWorkflowRow(sql, id)
  if (!existing) return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  if (existing.scope === 'private' && existing.owner_id !== actor.userId && actor.orgRole !== 'admin') {
    return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  }
  if (!canManageScope(actor, existing.scope, existing.owner_id)) {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengarsipkan alur kerja organisasi.' }
  }

  const now = Date.now()
  sql.exec(
    'UPDATE ak_workflows SET status = ?, updated_at = ? WHERE id = ?',
    archived ? 'archived' : 'active',
    now,
    id,
  )
  logActivity(
    sql,
    actorId,
    archived ? 'workflow.archived' : 'workflow.unarchived',
    'workflow',
    id,
    archived ? `Mengarsipkan alur kerja "${existing.title}"` : `Memulihkan alur kerja "${existing.title}"`,
    undefined,
    now,
  )
  emitChange(sql, { t: 'library' })
  return { ok: true, data: mapWorkflowSummary(actor, queryWorkflowRow(sql, id)!) }
}

export function publishWorkflow(sql: SqlStorage, actorId: number, id: number): Result<WorkflowDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  }
  const existing = queryWorkflowRow(sql, id)
  if (!existing) return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  if (existing.scope === 'private' && existing.owner_id !== actor.userId && actor.orgRole !== 'admin') {
    return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  }
  if (!canManageScope(actor, existing.scope, existing.owner_id)) {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat menerbitkan alur kerja organisasi.' }
  }

  let parsedRaw: unknown
  try {
    parsedRaw = JSON.parse(existing.draft_json)
  } catch {
    return { ok: false, status: 400, error: 'Draf alur kerja tidak valid.' }
  }
  const parsed = parseWorkflowSchema(parsedRaw)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }
  if (parsed.schema.tasks.length === 0) {
    return { ok: false, status: 400, error: 'Tambahkan minimal satu tugas sebelum menerbitkan alur kerja.' }
  }
  const emptyMail = parsed.schema.tasks.find((t) => t.widgets.some((w) => w.type === 'send_email' && (!w.to || !w.subject || !w.body)))
  if (emptyMail) {
    return { ok: false, status: 400, error: `Lengkapi penerima, subjek, dan isi email pada tugas "${emptyMail.title}".` }
  }

  const nextVersionNo = sql.exec<{ next: number }>(
    'SELECT COALESCE(MAX(version_no), 0) + 1 AS next FROM ak_workflow_versions WHERE workflow_id = ?',
    id,
  ).one().next
  const now = Date.now()
  const canonicalJson = JSON.stringify(parsed.schema)

  const inserted = sql.exec<{ id: number }>(
    `INSERT INTO ak_workflow_versions (workflow_id, version_no, schema_json, published_by, published_at)
     VALUES (?, ?, ?, ?, ?)
     RETURNING id`,
    id,
    nextVersionNo,
    canonicalJson,
    actorId,
    now,
  ).one()

  sql.exec(
    'UPDATE ak_workflows SET published_version_id = ?, draft_json = ?, updated_at = ? WHERE id = ?',
    inserted.id,
    canonicalJson,
    now,
    id,
  )
  logActivity(
    sql,
    actorId,
    'workflow.published',
    'workflow',
    id,
    `Menerbitkan alur kerja "${existing.title}" v${nextVersionNo}`,
    { versionNo: nextVersionNo },
    now,
  )
  emitChange(sql, { t: 'library' })

  return { ok: true, data: mapWorkflowDetail(actor, queryWorkflowRow(sql, id)!) }
}
