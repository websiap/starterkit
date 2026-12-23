import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { seeing, type Actor } from './access'
import { SEES, isError, type AppError, type AuditArea, type AuditRow } from './contract'

// History (SPEC 6): append-only. Call `writeAudit` in the same write as the change. `before` and `after` are short
// Indonesian texts for people; never a house code, a token, or a letter's content.

export function writeAudit(sql: SqlStorage, actor: Pick<Actor, 'userId'>, area: AuditArea, action: string, subject: string, before = '', after = '') {
  sql.exec('INSERT INTO bukuwarga_audit (user_id, area, action, subject, before, after) VALUES (?, ?, ?, ?, ?, ?)', actor.userId, area, action, subject, before.slice(0, 500), after.slice(0, 500))
}

const SPEC: ListSpec = { search: "(a.action || ' ' || a.subject || ' ' || a.before || ' ' || a.after)", sort: { at: 'a.id' }, defaultSort: '-at', facets: {}, tieBreaker: 'a.id' }

export function listAudit(sql: SqlStorage, userId: number, search: string): ListPage<AuditRow> | AppError {
  const actor = seeing(sql, userId, 'history')
  if (isError(actor)) return actor
  const areas: AuditArea[] = ['general', ...(['dues', 'cash', 'proofs', 'letters', 'codes'] as const).filter(area => SEES[actor.role].includes(area))]
  return listPage<AuditRow>(sql, 'bukuwarga_audit a JOIN users u ON u.id = a.user_id', "a.id, a.at, coalesce(nullif(u.display_name, ''), u.username) AS by, a.action, a.subject, a.before, a.after",
    SPEC, parseListQuery(new URLSearchParams(search), SPEC), { where: `a.area IN (${areas.map(() => '?').join(', ')})`, params: areas })
}
