// Versioned SOP Pages (TipTap JSON allowlist validated, revisions, review cycles).
// Runs inside the Durable Object (AlurkerjaDb); access is enforced here.

import type {
  LibraryScope,
  LinkedPagePreview,
  OrgMembership,
  PageDetail,
  PageRevision,
  PageSaveInput,
  PagesListPayload,
  PageStatus,
  PageSummary,
} from './contract'
import { logActivity } from './activity'
import { emitChange } from './realtime'
import { parseRichDoc, type RichDoc } from './richtext'
import { getMembership } from './server'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

const DAY_MS = 24 * 60 * 60 * 1000
const EMPTY_DOC: RichDoc = { type: 'doc', content: [] }

type PageRow = {
  id: number
  folder_id: number | null
  scope: LibraryScope
  owner_id: number
  title: string
  current_version_no: number
  content_json: string
  review_cycle_days: number | null
  next_review_at: number | null
  status: PageStatus
  created_at: number
  updated_at: number
}

function parseStoredDoc(raw: string): RichDoc {
  try {
    return parseRichDoc(JSON.parse(raw)) ?? EMPTY_DOC
  } catch {
    return EMPTY_DOC
  }
}

function mapSummary(row: PageRow): PageSummary {
  return {
    id: row.id,
    folderId: row.folder_id,
    scope: row.scope,
    ownerId: row.owner_id,
    title: row.title,
    currentVersionNo: row.current_version_no,
    reviewCycleDays: row.review_cycle_days,
    nextReviewAt: row.next_review_at,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapDetail(row: PageRow): PageDetail {
  return {
    ...mapSummary(row),
    content: parseStoredDoc(row.content_json),
  }
}

function canManagePage(actor: OrgMembership, scope: LibraryScope, ownerId: number): boolean {
  if (actor.orgRole === 'admin') return true
  if (scope === 'org') return actor.orgRole === 'builder'
  return actor.orgRole !== 'guest' && ownerId === actor.userId
}

export function canViewPage(actor: OrgMembership, row: { scope: LibraryScope; owner_id: number; status: PageStatus }): boolean {
  if (actor.orgRole === 'admin') return true
  if (actor.orgRole === 'guest') return false
  if (row.scope === 'private') return row.owner_id === actor.userId
  if (actor.orgRole === 'builder') return true
  return row.status === 'published'
}

function queryPage(sql: SqlStorage, id: number): PageRow | null {
  return (
    sql.exec<PageRow>(
      `SELECT id, folder_id, scope, owner_id, title, current_version_no, content_json,
              review_cycle_days, next_review_at, status, created_at, updated_at
       FROM ak_pages
       WHERE id = ?`,
      id,
    ).toArray()[0] ?? null
  )
}

/** Loads visible SOP pages referenced by `page` widgets in a workflow run. */
export function loadLinkedPages(sql: SqlStorage, actor: OrgMembership, pageIds: number[]): Record<string, LinkedPagePreview> {
  const unique = [...new Set(pageIds.filter((id) => Number.isSafeInteger(id) && id > 0))]
  if (!unique.length || actor.orgRole === 'guest') return {}
  const ph = unique.map(() => '?').join(', ')
  const rows = sql.exec<PageRow>(
    `SELECT id, folder_id, scope, owner_id, title, current_version_no, content_json,
            review_cycle_days, next_review_at, status, created_at, updated_at
     FROM ak_pages
     WHERE id IN (${ph}) AND status != 'archived'`,
    ...unique,
  ).toArray()
  const out: Record<string, LinkedPagePreview> = {}
  for (const row of rows) {
    if (!canViewPage(actor, row)) continue
    out[String(row.id)] = {
      id: row.id,
      title: row.title,
      versionNo: row.current_version_no,
      content: parseStoredDoc(row.content_json),
    }
  }
  return out
}

export function listPages(
  sql: SqlStorage,
  actorId: number,
  options?: { scope?: LibraryScope; includeArchived?: boolean; search?: string },
): Result<PagesListPayload> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  }
  const includeArchived = Boolean(options?.includeArchived)
  const search = options?.search?.trim().toLowerCase() ?? ''

  const rows = sql.exec<PageRow>(
    `SELECT id, folder_id, scope, owner_id, title, current_version_no, content_json,
            review_cycle_days, next_review_at, status, created_at, updated_at
     FROM ak_pages
     WHERE (? = 1 OR status != 'archived')
     ORDER BY updated_at DESC, id DESC
     LIMIT 300`,
    includeArchived ? 1 : 0,
  ).toArray()

  const pages = rows
    .filter((row) => {
      if (options?.scope && row.scope !== options.scope) return false
      if (!canViewPage(actor, row)) return false
      if (search && !row.title.toLowerCase().includes(search)) return false
      return true
    })
    .map(mapSummary)

  return {
    ok: true,
    data: {
      pages,
      canCreateOrg: actor.orgRole === 'admin' || actor.orgRole === 'builder',
      orgRole: actor.orgRole,
    },
  }
}

export function getPage(sql: SqlStorage, actorId: number, id: number): Result<PageDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  const row = queryPage(sql, id)
  if (!row || !canViewPage(actor, row)) {
    return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  }
  return { ok: true, data: mapDetail(row) }
}

export function savePage(
  sql: SqlStorage,
  actorId: number,
  input: PageSaveInput,
  id?: number,
  now = Date.now(),
): Result<PageDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  }

  let existing: PageRow | null = null
  if (id !== undefined) {
    existing = queryPage(sql, id)
    if (!existing) return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
    if (existing.scope === 'private' && existing.owner_id !== actor.userId && actor.orgRole !== 'admin') {
      return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
    }
    if (!canManagePage(actor, existing.scope, existing.owner_id)) {
      return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengubah halaman SOP organisasi.' }
    }
  }

  const targetScope = input.scope
  const targetOwnerId = existing ? existing.owner_id : actor.userId
  if (!canManagePage(actor, targetScope, targetOwnerId)) {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengelola halaman SOP organisasi.' }
  }

  if (input.folderId !== null) {
    const folder = sql.exec<{ id: number; scope: LibraryScope; owner_id: number }>(
      'SELECT id, scope, owner_id FROM ak_folders WHERE id = ?',
      input.folderId,
    ).toArray()[0]
    if (!folder) return { ok: false, status: 404, error: 'Folder tujuan tidak ditemukan.' }
    if (folder.scope === 'private' && folder.owner_id !== actor.userId && actor.orgRole !== 'admin') {
      return { ok: false, status: 404, error: 'Folder tujuan tidak ditemukan.' }
    }
    if (folder.scope !== targetScope || (targetScope === 'private' && folder.owner_id !== targetOwnerId)) {
      return { ok: false, status: 400, error: 'Halaman SOP organisasi harus disimpan di folder organisasi, dan halaman pribadi di folder pribadi.' }
    }
  }

  const sanitized = parseRichDoc(input.content)
  if (!sanitized) return { ok: false, status: 400, error: 'Isi dokumen SOP tidak valid.' }
  const contentJson = JSON.stringify(sanitized)
  const nextReviewAt = input.reviewCycleDays ? now + input.reviewCycleDays * DAY_MS : null

  if (id === undefined) {
    const inserted = sql.exec<{ id: number }>(
      `INSERT INTO ak_pages
        (folder_id, scope, owner_id, title, current_version_no, content_json, review_cycle_days, next_review_at, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'draft', ?, ?)
       RETURNING id`,
      input.folderId,
      targetScope,
      targetOwnerId,
      input.title,
      contentJson,
      input.reviewCycleDays,
      nextReviewAt,
      now,
      now,
    ).one()

    sql.exec(
      `INSERT INTO ak_page_revisions (page_id, version_no, title, content_json, note, created_by, created_at)
       VALUES (?, 1, ?, ?, ?, ?, ?)`,
      inserted.id,
      input.title,
      contentJson,
      input.note || 'Versi awal',
      actorId,
      now,
    )
    logActivity(sql, actorId, 'page.created', 'page', inserted.id, `Membuat halaman SOP "${input.title}"`, undefined, now)
    emitChange(sql, { t: 'page', pageId: inserted.id })
    return { ok: true, data: mapDetail(queryPage(sql, inserted.id)!) }
  }

  const changedBody = existing!.title !== input.title || existing!.content_json !== contentJson
  const nextVersionNo = changedBody ? existing!.current_version_no + 1 : existing!.current_version_no

  sql.exec(
    `UPDATE ak_pages
     SET folder_id = ?, scope = ?, title = ?, current_version_no = ?, content_json = ?,
         review_cycle_days = ?, next_review_at = ?, updated_at = ?
     WHERE id = ?`,
    input.folderId,
    targetScope,
    input.title,
    nextVersionNo,
    contentJson,
    input.reviewCycleDays,
    nextReviewAt,
    now,
    id,
  )

  if (changedBody) {
    sql.exec(
      `INSERT INTO ak_page_revisions (page_id, version_no, title, content_json, note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      nextVersionNo,
      input.title,
      contentJson,
      input.note || 'Pembaruan dokumen',
      actorId,
      now,
    )
  }
  emitChange(sql, { t: 'page', pageId: id })

  return { ok: true, data: mapDetail(queryPage(sql, id)!) }
}

export function publishPage(sql: SqlStorage, actorId: number, id: number, now = Date.now()): Result<PageDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  }
  const existing = queryPage(sql, id)
  if (!existing) return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  if (existing.scope === 'private' && existing.owner_id !== actor.userId && actor.orgRole !== 'admin') {
    return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  }
  if (!canManagePage(actor, existing.scope, existing.owner_id)) {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat menerbitkan halaman SOP organisasi.' }
  }

  const nextReviewAt = existing.review_cycle_days ? now + existing.review_cycle_days * DAY_MS : existing.next_review_at
  sql.exec(
    "UPDATE ak_pages SET status = 'published', next_review_at = ?, updated_at = ? WHERE id = ?",
    nextReviewAt,
    now,
    id,
  )
  logActivity(sql, actorId, 'page.published', 'page', id, `Menerbitkan halaman SOP "${existing.title}"`, undefined, now)
  emitChange(sql, { t: 'page', pageId: id })
  return { ok: true, data: mapDetail(queryPage(sql, id)!) }
}

export function archivePage(sql: SqlStorage, actorId: number, id: number, archived: boolean, now = Date.now()): Result<PageSummary> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  }
  const existing = queryPage(sql, id)
  if (!existing) return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  if (existing.scope === 'private' && existing.owner_id !== actor.userId && actor.orgRole !== 'admin') {
    return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  }
  if (!canManagePage(actor, existing.scope, existing.owner_id)) {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengarsipkan halaman SOP organisasi.' }
  }
  sql.exec(
    'UPDATE ak_pages SET status = ?, updated_at = ? WHERE id = ?',
    archived ? 'archived' : 'draft',
    now,
    id,
  )
  return { ok: true, data: mapSummary(queryPage(sql, id)!) }
}

export function listPageRevisions(sql: SqlStorage, actorId: number, pageId: number): Result<PageRevision[]> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  const page = queryPage(sql, pageId)
  if (!page || !canViewPage(actor, page)) {
    return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  }

  const rows = sql.exec<{
    id: number
    page_id: number
    version_no: number
    title: string
    content_json: string
    note: string
    created_by: number
    created_by_name: string
    created_at: number
  }>(
    `SELECT r.id, r.page_id, r.version_no, r.title, r.content_json, r.note,
            r.created_by, COALESCE(NULLIF(u.display_name, ''), u.username) AS created_by_name,
            r.created_at
     FROM ak_page_revisions r
     JOIN users u ON u.id = r.created_by
     WHERE r.page_id = ?
     ORDER BY r.version_no DESC
     LIMIT 100`,
    pageId,
  ).toArray()

  return {
    ok: true,
    data: rows.map((r) => ({
      id: r.id,
      pageId: r.page_id,
      versionNo: r.version_no,
      title: r.title,
      content: parseStoredDoc(r.content_json),
      note: r.note,
      createdBy: r.created_by,
      createdByName: r.created_by_name,
      createdAt: r.created_at,
    })),
  }
}

export function restorePageRevision(
  sql: SqlStorage,
  actorId: number,
  pageId: number,
  versionNo: number,
  now = Date.now(),
): Result<PageDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') {
    return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  }
  const page = queryPage(sql, pageId)
  if (!page) return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  if (page.scope === 'private' && page.owner_id !== actor.userId && actor.orgRole !== 'admin') {
    return { ok: false, status: 404, error: 'Halaman SOP tidak ditemukan.' }
  }
  if (!canManagePage(actor, page.scope, page.owner_id)) {
    return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat memulihkan versi halaman SOP organisasi.' }
  }

  const rev = sql.exec<{ title: string; content_json: string }>(
    'SELECT title, content_json FROM ak_page_revisions WHERE page_id = ? AND version_no = ?',
    pageId,
    versionNo,
  ).toArray()[0]
  if (!rev) return { ok: false, status: 404, error: 'Versi ini tidak ditemukan.' }

  const nextVersionNo = page.current_version_no + 1
  sql.exec(
    `UPDATE ak_pages
     SET title = ?, content_json = ?, current_version_no = ?, updated_at = ?
     WHERE id = ?`,
    rev.title,
    rev.content_json,
    nextVersionNo,
    now,
    pageId,
  )
  sql.exec(
    `INSERT INTO ak_page_revisions (page_id, version_no, title, content_json, note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    pageId,
    nextVersionNo,
    rev.title,
    rev.content_json,
    `Dipulihkan dari v${versionNo}`,
    actorId,
    now,
  )
  logActivity(sql, actorId, 'page.restored', 'page', pageId, `Memulihkan halaman SOP "${rev.title}" dari v${versionNo}`, { versionNo }, now)
  emitChange(sql, { t: 'page', pageId })

  return { ok: true, data: mapDetail(queryPage(sql, pageId)!) }
}
