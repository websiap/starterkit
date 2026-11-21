// The administrator's member list and the CS capability (docs/donations/DESIGN.md §2). Runs inside the Durable Object.
// Account operations (create, reset password, deactivate, delete) stay on the starter's users page.
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { ListPage } from '@/features/list/contract'
import { actorOf, adminOnly, signedOut } from './accounts'
import type { DomainError, Member, StaffInput } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// Every account (with or without a profile yet) and every party whose login was deleted.
const MEMBERS = `(
  SELECT 'u' || users.id AS key, users.id AS user_id, donations_parties.id AS party_id,
    coalesce(donations_parties.name, nullif(users.display_name, ''), users.username) AS name,
    coalesce(donations_parties.whatsapp, users.username) AS whatsapp, donations_parties.whatsapp_verified_at,
    CASE WHEN users.role = 'admin' THEN 'admin' WHEN donations_staff.user_id IS NOT NULL THEN 'cs' ELSE 'member' END AS kind,
    users.active, coalesce(donations_staff.can_mark_paid, 0) AS can_mark_paid, coalesce(donations_parties.created_at, 0) AS created_at
  FROM users
  LEFT JOIN donations_parties ON donations_parties.user_id = users.id
  LEFT JOIN donations_staff ON donations_staff.user_id = users.id
  UNION ALL
  SELECT 'p' || id, NULL, id, name, whatsapp, whatsapp_verified_at, 'none', 0, 0, created_at FROM donations_parties WHERE user_id IS NULL
) AS members`

const MEMBER_LIST: ListSpec = {
  search: "(name || ' ' || coalesce(whatsapp, ''))",
  sort: { name: 'name COLLATE NOCASE', kind: 'kind', created_at: 'created_at' },
  defaultSort: 'name',
  facets: { kind: { column: 'kind', values: { admin: 'admin', cs: 'cs', member: 'member', none: 'none' } } },
  tieBreaker: 'key',
}

type MemberRow = { key: string; user_id: number | null; party_id: number | null; name: string; whatsapp: string | null; whatsapp_verified_at: number | null; kind: Member['kind']; active: number; can_mark_paid: number }

export function listMembers(sql: SqlStorage, userId: number, search: string): ListPage<Member> | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return signedOut
  if (actor.role !== 'admin') return adminOnly
  const page = listPage<MemberRow>(sql, MEMBERS, 'key, user_id, party_id, name, whatsapp, whatsapp_verified_at, kind, active, can_mark_paid', MEMBER_LIST, parseListQuery(new URLSearchParams(search), MEMBER_LIST))
  return {
    total: page.total,
    items: page.items.map(row => ({
      key: row.key, userId: row.user_id, partyId: row.party_id, name: row.name, whatsapp: row.whatsapp, whatsappVerified: row.whatsapp_verified_at !== null,
      kind: row.kind, active: row.active === 1, canMarkPaid: row.can_mark_paid === 1,
    })),
  }
}

/** Gives or takes a member's CS capability. Administrators already have every CS permission; deactivated accounts cannot be CS. */
export function setStaff(storage: Storage, userId: number, targetId: number, input: StaffInput): { success: true } | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    if (actor.role !== 'admin') return adminOnly
    const target = sql.exec<{ role: string; active: number }>('SELECT role, active FROM users WHERE id = ?', targetId).toArray()[0]
    if (!target) return { error: 'Anggota tidak ditemukan.', status: 404 }
    if (target.role === 'admin') return { error: 'Admin sudah punya semua akses CS.', status: 409 }
    const now = Date.now()
    if (!input.cs) sql.exec('DELETE FROM donations_staff WHERE user_id = ?', targetId)
    else if (!target.active) return { error: 'Aktifkan akun ini terlebih dahulu.', status: 409 }
    else sql.exec(`INSERT INTO donations_staff (user_id, can_mark_paid, created_at, updated_at, changed_by) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET can_mark_paid = excluded.can_mark_paid, updated_at = excluded.updated_at, changed_by = excluded.changed_by`,
      targetId, input.canMarkPaid ? 1 : 0, now, now, userId)
    return { success: true }
  })
}
