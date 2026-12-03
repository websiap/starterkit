import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { allow, type Actor } from './access'
import { dateValue, isError, type AuditRow, type SchoolpayError } from './contract'

// Append-only log of sensitive changes (SPEC 3), as in usecase/bimbel. Call `writeAudit` in the same write as the change.

export type AuditEntry = { action: string; detail?: Record<string, unknown> }

export function writeAudit(sql: SqlStorage, actor: Pick<Actor, 'userId' | 'username'>, entry: AuditEntry) {
  const detail = JSON.stringify(entry.detail ?? {})
  sql.exec('INSERT INTO schoolpay_audit (user_id, username, action, detail) VALUES (?, ?, ?, ?)',
    actor.userId, actor.username, entry.action, detail.length > 4000 ? '{"truncated":true}' : detail)
}

const AUDIT_LIST: ListSpec = {
  search: "(action || ' ' || username || ' ' || detail)",
  sort: { at: 'id' },
  defaultSort: '-at',
  facets: {},
  tieBreaker: 'id',
}

type Row = { id: number; at: string; username: string; action: string; detail: string }

/** Bendahara only. `search` is the query string: q, page, size, and the extras action, user, from, to (dates). */
export function listAudit(sql: SqlStorage, userId: number, search: string): ListPage<AuditRow> | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const params = new URLSearchParams(search)
  const where: string[] = ['1 = 1']
  const values: SqlStorageValue[] = []
  const action = params.get('action')
  if (action) { where.push('action = ?'); values.push(action) }
  const user = params.get('user')?.trim().toLowerCase()
  if (user) { where.push('lower(username) = ?'); values.push(user) }
  const from = dateValue(params.get('from'))
  if (from) { where.push('at >= ?'); values.push(from) }
  const to = dateValue(params.get('to'))
  if (to) { where.push("at < date(?, '+1 day')"); values.push(to) }
  const page = listPage<Row>(sql, 'schoolpay_audit', 'id, at, username, action, detail', AUDIT_LIST, parseListQuery(params, AUDIT_LIST),
    { where: where.join(' AND '), params: values })
  return {
    total: page.total,
    items: page.items.map(row => ({
      id: row.id, at: row.at, username: row.username, action: row.action,
      detail: (() => { try { return JSON.parse(row.detail) as Record<string, unknown> } catch { return {} } })(),
    })),
  }
}

/** The distinct actions in the log, for the filter. */
export function auditActions(sql: SqlStorage, userId: number): { actions: string[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  return { actions: sql.exec<{ action: string }>('SELECT DISTINCT action FROM schoolpay_audit ORDER BY action').toArray().map(row => row.action) }
}
