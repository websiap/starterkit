import { hashPassword, insertAccount, usernameValue, validPassword } from '@/features/auth/server'
import { parseMemberEdit, parseOutletRole, type Member, type OutletRole, type RestoError } from './contract'
import { writeAudit } from './audit'
import { authorize, notFound } from './scope'
import { clearStationAssignments } from './setup'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type MemberRow = { user_id: number; username: string; is_admin: number; active: number }

// Memberships and outlet roles are managed by company admins only. Supervisors cannot create memberships or
// grant roles (SPEC). Nothing here reads, returns, or resets another account's credentials: a new account gets a
// temporary password that must be changed at first login, and an existing account is only linked.

function memberOf(sql: SqlStorage, companyId: number, userId: number): Member | null {
  const row = sql.exec<MemberRow>(`SELECT m.user_id, u.username, m.is_admin, m.active FROM resto_members m JOIN users u ON u.id = m.user_id
    WHERE m.company_id = ? AND m.user_id = ?`, companyId, userId).toArray()[0]
  if (!row) return null
  const outlets = sql.exec<{ outlet_id: number; role: OutletRole }>('SELECT outlet_id, role FROM resto_outlet_staff WHERE company_id = ? AND user_id = ? ORDER BY outlet_id', companyId, userId).toArray()
  return { userId: row.user_id, username: row.username, admin: row.is_admin === 1, active: row.active === 1, outlets: outlets.map(o => ({ outletId: o.outlet_id, role: o.role })) }
}

export function listMembers(sql: SqlStorage, userId: number, companyId: number): { members: Member[] } | RestoError {
  const scope = authorize(sql, userId, { companyId }, 'company_admin')
  if ('error' in scope) return scope
  const ids = sql.exec<{ user_id: number }>('SELECT user_id FROM resto_members WHERE company_id = ? ORDER BY user_id', companyId).toArray()
  return { members: ids.map(row => memberOf(sql, companyId, row.user_id)!) }
}

/** Adds `{ username }` (existing account) or `{ username, password }` (new account, temporary password). */
export async function addMember(storage: Storage, pepper: string, userId: number, companyId: number, value: unknown): Promise<{ member: Member } | RestoError> {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  const username = usernameValue(input?.username)
  const creating = input !== null && 'password' in input
  if (!input || !username || Object.keys(input).some(key => key !== 'username' && key !== 'password') || (creating && !validPassword(input.password))) {
    return { error: 'Isi username yang valid, dan password 12–128 karakter bila membuat akun baru.', status: 400 }
  }
  const first = authorize(storage.sql, userId, { companyId }, 'company_admin')
  if ('error' in first) return first
  const hash = creating ? await hashPassword(input.password as string, pepper) : null
  return storage.transactionSync(() => {
    const scope = authorize(storage.sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    let target: number
    if (hash) {
      const account = insertAccount(storage.sql, username, hash, 'member')
      if ('error' in account) return account
      target = account.user.id
    } else {
      const existing = storage.sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ? AND active = 1', username).toArray()[0]
      if (!existing) return { error: 'Akun tidak ditemukan.', status: 404 }
      target = existing.id
    }
    if (storage.sql.exec('SELECT 1 FROM resto_members WHERE company_id = ? AND user_id = ?', companyId, target).toArray().length) return { error: 'Sudah menjadi anggota perusahaan.', status: 409 }
    storage.sql.exec('INSERT INTO resto_members (company_id, user_id, is_admin, active) VALUES (?, ?, 0, 1)', companyId, target)
    if (hash) writeAudit(storage.sql, { companyId, actorUserId: userId, entity: 'member', entityId: String(target), action: 'member.create_account' })
    writeAudit(storage.sql, { companyId, actorUserId: userId, entity: 'member', entityId: String(target), action: 'member.add' })
    return { member: memberOf(storage.sql, companyId, target)! }
  })
}

/** Grants or revokes company admin, activates or deactivates the membership. The last active admin stays. */
export function updateMember(storage: Storage, userId: number, companyId: number, memberId: number, value: unknown): { member: Member } | RestoError {
  const input = parseMemberEdit(value)
  if (!input) return { error: 'Perubahan anggota tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const scope = authorize(storage.sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    const current = storage.sql.exec<MemberRow>('SELECT user_id, "" AS username, is_admin, active FROM resto_members WHERE company_id = ? AND user_id = ?', companyId, memberId).toArray()[0]
    if (!current) return notFound
    const admin = input.admin ?? current.is_admin === 1
    const active = input.active ?? current.active === 1
    if (current.is_admin === 1 && current.active === 1 && !(admin && active)) {
      const others = storage.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM resto_members m JOIN users u ON u.id = m.user_id AND u.active = 1
        WHERE m.company_id = ? AND m.is_admin = 1 AND m.active = 1 AND m.user_id <> ?`, companyId, memberId).one().n
      if (others === 0) return { error: 'Admin perusahaan aktif terakhir tidak dapat dinonaktifkan atau diturunkan.', status: 409 }
    }
    storage.sql.exec('UPDATE resto_members SET is_admin = ?, active = ? WHERE company_id = ? AND user_id = ?', admin ? 1 : 0, active ? 1 : 0, companyId, memberId)
    const log = (action: string) => writeAudit(storage.sql, { companyId, actorUserId: userId, entity: 'member', entityId: String(memberId), action })
    if (admin !== (current.is_admin === 1)) log(admin ? 'member.grant_admin' : 'member.revoke_admin')
    if (active !== (current.active === 1)) log(active ? 'member.activate' : 'member.deactivate')
    return { member: memberOf(storage.sql, companyId, memberId)! }
  })
}

/** Sets (or, with `null`, removes) the one operational role a member has at an outlet of this company. */
export function setStaffRole(storage: Storage, userId: number, companyId: number, memberId: number, outletId: number, value: unknown): { member: Member } | RestoError {
  const remove = value === null
  const role = remove ? null : parseOutletRole((value as { role?: unknown } | null)?.role)
  if (!remove && !role) return { error: 'Peran outlet tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const scope = authorize(storage.sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    if (!memberOf(storage.sql, companyId, memberId)) return notFound
    if (!storage.sql.exec('SELECT 1 FROM resto_outlets WHERE id = ? AND company_id = ?', outletId, companyId).toArray().length) return notFound
    const had = storage.sql.exec<{ role: OutletRole }>('SELECT role FROM resto_outlet_staff WHERE outlet_id = ? AND user_id = ?', outletId, memberId).toArray()[0]
    if (had?.role === 'kitchen' && role !== 'kitchen') clearStationAssignments(storage.sql, companyId, outletId, userId, memberId)
    if (role) {
      storage.sql.exec(`INSERT INTO resto_outlet_staff (outlet_id, company_id, user_id, role) VALUES (?, ?, ?, ?)
        ON CONFLICT(outlet_id, user_id) DO UPDATE SET role = excluded.role`, outletId, companyId, memberId, role)
      writeAudit(storage.sql, { companyId, outletId, actorUserId: userId, entity: 'staff', entityId: String(memberId), action: `staff.${had ? 'change' : 'assign'}:${role}` })
    } else if (had) {
      storage.sql.exec('DELETE FROM resto_outlet_staff WHERE outlet_id = ? AND user_id = ?', outletId, memberId)
      writeAudit(storage.sql, { companyId, outletId, actorUserId: userId, entity: 'staff', entityId: String(memberId), action: 'staff.remove' })
    }
    return { member: memberOf(storage.sql, companyId, memberId)! }
  })
}
