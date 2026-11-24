import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { actorOf, allow, type Actor } from './access'
import { dateValue, parseId, type AuditRow, type BimbelError } from './contract'

// Append-only log of sensitive changes, read by the central admin. Call it in the same write as the change.

export type AuditEntry = { action: string; branchId?: number | null; detail?: Record<string, unknown> }

export function writeAudit(sql: SqlStorage, actor: Pick<Actor, 'userId' | 'username'>, entry: AuditEntry) {
  const detail = JSON.stringify(entry.detail ?? {})
  sql.exec('INSERT INTO bimbel_audit (user_id, username, branch_id, action, detail) VALUES (?, ?, ?, ?, ?)',
    actor.userId, actor.username, entry.branchId ?? null, entry.action, detail.length > 4000 ? '{"truncated":true}' : detail)
}

// ---------- Reading the log (central admin) ----------
const AUDIT_LIST: ListSpec = {
  search: "(action || ' ' || username || ' ' || detail)",
  sort: { at: 'a.id' },
  defaultSort: '-at',
  facets: {},
  tieBreaker: 'a.id',
}

type Row = { id: number; at: string; user_id: number | null; username: string; branch_id: number | null; branch_name: string | null; action: string; detail: string }

/** `search` is the request's query string: q, page, size, and the extras action, cabang, user, from, to (dates). */
export function listAudit(sql: SqlStorage, userId: number, search: string): ListPage<AuditRow> | BimbelError {
  const denied = allow(actorOf(sql, userId), 'pusat')
  if (denied) return denied
  const params = new URLSearchParams(search)
  const where: string[] = ['1 = 1']
  const values: SqlStorageValue[] = []
  const action = params.get('action')
  if (action) { where.push('a.action = ?'); values.push(action) }
  const branch = parseId(params.get('cabang'))
  if (branch) { where.push('a.branch_id = ?'); values.push(branch) }
  const user = params.get('user')?.trim().toLowerCase()
  if (user) { where.push('lower(a.username) = ?'); values.push(user) }
  const from = dateValue(params.get('from'))
  if (from) { where.push('a.at >= ?'); values.push(from) }
  const to = dateValue(params.get('to'))
  if (to) { where.push('a.at < date(?, \'+1 day\')'); values.push(to) }
  const page = listPage<Row>(sql, 'bimbel_audit a LEFT JOIN bimbel_branches b ON b.id = a.branch_id',
    'a.id, a.at, a.user_id, a.username, a.branch_id, b.name AS branch_name, a.action, a.detail', AUDIT_LIST, parseListQuery(params, AUDIT_LIST),
    { where: where.join(' AND '), params: values })
  return {
    total: page.total,
    items: page.items.map(row => ({
      id: row.id, at: row.at, username: row.username, branchId: row.branch_id, branchName: row.branch_name, action: row.action,
      detail: (() => { try { return JSON.parse(row.detail) as Record<string, unknown> } catch { return {} } })(),
    })),
  }
}

/** The distinct actions in the log, for the filter. */
export function auditActions(sql: SqlStorage, userId: number): { actions: string[] } | BimbelError {
  const denied = allow(actorOf(sql, userId), 'pusat')
  if (denied) return denied
  return { actions: sql.exec<{ action: string }>('SELECT DISTINCT action FROM bimbel_audit ORDER BY action').toArray().map(row => row.action) }
}
