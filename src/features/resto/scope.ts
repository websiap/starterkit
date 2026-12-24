import type { Access, Me, MeCompany, RestoError, RestoRole } from './contract'
import { satisfies } from './contract'

// Every restaurant server function starts here. Membership is read from the database on every call, so a
// deactivated membership or account loses access on the very next request, whatever the session says.

export const notFound: RestoError = { error: 'Tidak ditemukan.', status: 404 }
export const forbidden: RestoError = { error: 'Tidak berwenang.', status: 403 }

export type Target = { companyId: number } | { outletId: number }

type Row = { company_id: number; is_admin: number; role: RestoRole | null }

/**
 * The company, outlet, and role `userId` acts as for `target`, or null. Unknown ids, other companies,
 * other outlets, inactive memberships, and inactive accounts all give null (callers answer 404).
 */
export function access(sql: SqlStorage, userId: number, target: Target): Access | null {
  const row = 'outletId' in target
    ? sql.exec<Row>(`SELECT o.company_id, m.is_admin, s.role FROM resto_outlets o
        JOIN resto_members m ON m.company_id = o.company_id AND m.user_id = ? AND m.active = 1
        JOIN users u ON u.id = m.user_id AND u.active = 1
        LEFT JOIN resto_outlet_staff s ON s.outlet_id = o.id AND s.user_id = m.user_id
        WHERE o.id = ?`, userId, target.outletId).toArray()[0]
    : sql.exec<Row>(`SELECT m.company_id, m.is_admin, NULL AS role FROM resto_members m
        JOIN users u ON u.id = m.user_id AND u.active = 1
        WHERE m.company_id = ? AND m.user_id = ? AND m.active = 1`, target.companyId, userId).toArray()[0]
  if (!row) return null
  const role: RestoRole | null = row.is_admin ? 'company_admin' : row.role
  if (!role) return null
  return 'outletId' in target ? { companyId: row.company_id, outletId: target.outletId, role } : { companyId: row.company_id, role }
}

/** An active member of the company who holds no company-wide role: the company exists for them, the action is not theirs. */
function isMember(sql: SqlStorage, userId: number, companyId: number): boolean {
  return sql.exec(`SELECT 1 FROM resto_members m JOIN users u ON u.id = m.user_id AND u.active = 1
    WHERE m.company_id = ? AND m.user_id = ? AND m.active = 1`, companyId, userId).toArray().length === 1
}

/** `access` plus a role check: 404 out of scope (including a company the user does not belong to), 403 when none of `needs` is satisfied by the user's role. */
export function authorize(sql: SqlStorage, userId: number, target: Target, ...needs: RestoRole[]): Access | RestoError {
  const found = access(sql, userId, target)
  if (!found) return 'companyId' in target && isMember(sql, userId, target.companyId) ? forbidden : notFound
  if (needs.length && !needs.some(need => satisfies(found.role, need))) return forbidden
  return found
}

/** Companies and outlets the user may act in, for the outlet selector. */
export function me(sql: SqlStorage, userId: number): Me {
  const rows = sql.exec<{ company_id: number; company_name: string; is_admin: number; outlet_id: number | null; code: string | null; name: string | null; timezone: string | null; active: number | null; role: RestoRole | null; t: number | null; w: number | null; a: number | null }>(
    `SELECT c.id AS company_id, c.name AS company_name, m.is_admin, o.id AS outlet_id, o.code, o.name, o.timezone, o.active, o.two_step_kitchen AS t, o.waiter_screen AS w, o.auto_close AS a,
        CASE WHEN m.is_admin = 1 THEN 'company_admin' ELSE s.role END AS role
      FROM resto_members m
      JOIN users u ON u.id = m.user_id AND u.active = 1
      JOIN resto_companies c ON c.id = m.company_id
      LEFT JOIN resto_outlets o ON o.company_id = c.id
      LEFT JOIN resto_outlet_staff s ON s.outlet_id = o.id AND s.user_id = m.user_id
      WHERE m.user_id = ? AND m.active = 1 AND (m.is_admin = 1 OR s.role IS NOT NULL)
      ORDER BY c.id, o.id`, userId).toArray()
  const companies: MeCompany[] = []
  for (const row of rows) {
    let company = companies.at(-1)
    if (company?.id !== row.company_id) companies.push(company = { id: row.company_id, name: row.company_name, admin: row.is_admin === 1, outlets: [] })
    if (row.outlet_id !== null && row.role) company.outlets.push({ id: row.outlet_id, code: row.code!, name: row.name!, timezone: row.timezone!, active: row.active === 1, role: row.role,
      flow: { twoStepKitchen: row.t === 1, waiterScreen: row.w === 1, autoClose: row.a === 1 } })
  }
  return { companies }
}
