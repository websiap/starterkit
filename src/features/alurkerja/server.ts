import { administrator, confirmAdmin, sessionHash } from '@/features/auth/server'
import { getSetting } from '@/features/settings/read'
import type { DirectoryPayload, GroupInput, OrgGroup, OrgMember, OrgMembership, OrgRole } from './contract'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

const membershipCache = new WeakMap<SqlStorage, Map<number, OrgMembership>>()

const USER_MUTATION_METHODS = new Set([
  'createUser',
  'updateUser',
  'deleteUser',
  'register',
  'authGoogleLogin',
  'authRecover',
  'recoverAdmin',
])

function cacheOf(sql: SqlStorage): Map<number, OrgMembership> {
  let cache = membershipCache.get(sql)
  if (!cache) {
    cache = new Map()
    membershipCache.set(sql, cache)
  }
  return cache
}

export function invalidateMembershipCache(sql: SqlStorage, userId?: number): void {
  if (userId === undefined) membershipCache.delete(sql)
  else membershipCache.get(sql)?.delete(userId)
}

function resolveRole(starterRole: string, storedRole: string | null): OrgRole {
  if (starterRole === 'admin') return 'admin'
  if (storedRole === 'builder' || storedRole === 'user' || storedRole === 'guest') return storedRole
  return 'user'
}

export function getMembership(sql: SqlStorage, userId: number): OrgMembership | null {
  const cache = cacheOf(sql)
  const cached = cache.get(userId)
  if (cached) return { userId: cached.userId, orgRole: cached.orgRole, groupIds: [...cached.groupIds] }

  const user = sql.exec<{ id: number; role: string; org_role: string | null }>(
    `SELECT u.id, u.role, m.org_role
     FROM users u
     LEFT JOIN ak_memberships m ON m.user_id = u.id
     WHERE u.id = ?`,
    userId,
  ).toArray()[0]
  if (!user) return null
  const groupIds = sql.exec<{ group_id: number }>(
    'SELECT group_id FROM ak_group_members WHERE user_id = ? ORDER BY group_id',
    userId,
  ).toArray().map((row) => row.group_id)
  const membership: OrgMembership = { userId: user.id, orgRole: resolveRole(user.role, user.org_role), groupIds }
  cache.set(userId, membership)
  return { userId: membership.userId, orgRole: membership.orgRole, groupIds: [...membership.groupIds] }
}

/** Gate of every `alurkerja.*` MCP tool: a guest may work on assigned runs in the browser, never through MCP (SPEC decision 10). */
export function checkMcpAccess(sql: SqlStorage, actorId: number): Result<{ orgRole: OrgRole }> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Pengguna tidak ditemukan.' }
  if (actor.orgRole === 'guest') return { ok: false, status: 403, error: 'Peran Tamu tidak bisa menghubungkan aplikasi AI (MCP).' }
  return { ok: true, data: { orgRole: actor.orgRole } }
}

/** Keeps `ak_memberships` and the DO membership cache in sync after starter auth writes. Runs inside WriteLock. */
export function syncAfterWrite(sql: SqlStorage, method: string, result: unknown): void {
  if (method === 'updateUser' && result && typeof result === 'object' && (result as { success?: unknown }).success === true) {
    const now = Date.now()
    sql.exec(
      `UPDATE ak_memberships SET org_role = 'admin', updated_at = ?
       WHERE org_role != 'admin' AND user_id IN (SELECT id FROM users WHERE role = 'admin')`,
      now,
    )
    sql.exec(
      `UPDATE ak_memberships SET org_role = 'user', updated_at = ?
       WHERE org_role = 'admin' AND user_id IN (SELECT id FROM users WHERE role = 'member')`,
      now,
    )
    invalidateMembershipCache(sql)
    return
  }
  if (USER_MUTATION_METHODS.has(method)) {
    invalidateMembershipCache(sql)
  }
}

export function listMembers(sql: SqlStorage): OrgMember[] {
  const rows = sql.exec<{
    id: number
    username: string
    display_name: string
    profile_email: string
    role: 'admin' | 'member'
    active: number
    org_role: string | null
  }>(
    `SELECT u.id, u.username, u.display_name, u.profile_email, u.role, u.active, m.org_role
     FROM users u
     LEFT JOIN ak_memberships m ON m.user_id = u.id
     ORDER BY u.active DESC, lower(COALESCE(NULLIF(u.display_name, ''), u.username)), u.id`,
  ).toArray()

  const memberships = sql.exec<{ group_id: number; user_id: number }>(
    'SELECT group_id, user_id FROM ak_group_members ORDER BY group_id',
  ).toArray()
  const groupsByUser = new Map<number, number[]>()
  for (const row of memberships) {
    const list = groupsByUser.get(row.user_id)
    if (list) list.push(row.group_id)
    else groupsByUser.set(row.user_id, [row.group_id])
  }

  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.profile_email,
    starterRole: row.role,
    orgRole: resolveRole(row.role, row.org_role),
    active: row.active === 1,
    groupIds: groupsByUser.get(row.id) ?? [],
  }))
}

/**
 * Sets a member's role. The org role `admin` is the starter's admin role (`users.role`), so making somebody an admin asks
 * for the acting admin's own password in the same cases as the starter's `updateUser` (`auth.confirmAdminChanges`).
 */
export async function setMemberRole(storage: DurableObjectStorage, pepper: string, token: string | null, targetUserId: number, orgRole: OrgRole, password: unknown): Promise<Result<OrgMember>> {
  const { sql } = storage
  const hash = await sessionHash(token)
  const target = sql.exec<{ role: string }>('SELECT role FROM users WHERE id = ?', targetUserId).toArray()[0]
  if (orgRole === 'admin' && target && target.role !== 'admin' && getSetting(sql, 'auth.confirmAdminChanges')) {
    const refused = await confirmAdmin(storage, pepper, hash, password)
    if (refused) return { ok: false, ...refused }
  }
  // Without a password check nothing was awaited since the target and the setting were read, so they still hold here.
  return storage.transactionSync(() => {
    const actor = administrator(sql, hash)
    if ('error' in actor) return { ok: false, ...actor }
    return writeMemberRole(sql, targetUserId, orgRole)
  })
}

function writeMemberRole(sql: SqlStorage, targetUserId: number, orgRole: OrgRole): Result<OrgMember> {
  const target = sql.exec<{ id: number; role: string; active: number }>(
    'SELECT id, role, active FROM users WHERE id = ?',
    targetUserId,
  ).toArray()[0]
  if (!target) return { ok: false, status: 404, error: 'Pengguna tidak ditemukan.' }

  // As the starter's `updateUser`: whoever takes over a waiting account is known only by an address an admin typed.
  if (orgRole === 'admin' && sql.exec('SELECT 1 FROM auth_google_waiting WHERE user_id = ?', targetUserId).toArray().length) {
    return { ok: false, status: 409, error: 'Akun ini masih menunggu login Google pertama. Ubah perannya setelah orangnya masuk.' }
  }

  if (target.role === 'admin' && orgRole !== 'admin' && target.active === 1) {
    const activeAdmins = sql.exec<{ total: number }>(
      `SELECT COUNT(*) AS total FROM users WHERE role = 'admin' AND active = 1`,
    ).one().total
    if (activeAdmins <= 1) {
      return { ok: false, status: 400, error: 'Admin aktif terakhir tidak dapat diturunkan perannya.' }
    }
  }

  const starterRole: 'admin' | 'member' = orgRole === 'admin' ? 'admin' : 'member'
  const now = Date.now()

  if (target.role !== starterRole) {
    sql.exec('UPDATE users SET role = ? WHERE id = ?', starterRole, targetUserId)
    // Role changes revoke sessions so stale elevated rights never linger.
    sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', targetUserId)
  }

  sql.exec(
    `INSERT INTO ak_memberships (user_id, org_role, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET org_role = excluded.org_role, updated_at = excluded.updated_at`,
    targetUserId,
    orgRole,
    now,
  )
  invalidateMembershipCache(sql, targetUserId)

  const updated = listMembers(sql).find((member) => member.id === targetUserId)
  if (!updated) return { ok: false, status: 404, error: 'Pengguna tidak ditemukan.' }
  return { ok: true, data: updated }
}

export function listGroups(sql: SqlStorage): OrgGroup[] {
  const groups = sql.exec<{ id: number; name: string; description: string; created_at: number }>(
    'SELECT id, name, description, created_at FROM ak_groups ORDER BY lower(name), id',
  ).toArray()
  const members = sql.exec<{ group_id: number; user_id: number }>(
    'SELECT group_id, user_id FROM ak_group_members ORDER BY user_id',
  ).toArray()
  const byGroup = new Map<number, number[]>()
  for (const row of members) {
    const list = byGroup.get(row.group_id)
    if (list) list.push(row.user_id)
    else byGroup.set(row.group_id, [row.user_id])
  }
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    description: g.description,
    memberIds: byGroup.get(g.id) ?? [],
    createdAt: g.created_at,
  }))
}

function validUserIds(sql: SqlStorage, ids: number[]): number[] {
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(', ')
  return sql.exec<{ id: number }>(`SELECT id FROM users WHERE id IN (${placeholders})`, ...ids).toArray().map((r) => r.id)
}

export function saveGroup(sql: SqlStorage, input: GroupInput, id?: number): Result<OrgGroup> {
  const existingName = sql.exec<{ id: number }>(
    'SELECT id FROM ak_groups WHERE lower(name) = lower(?) AND id != ?',
    input.name,
    id ?? -1,
  ).toArray()[0]
  if (existingName) return { ok: false, status: 400, error: 'Nama grup sudah digunakan.' }

  let groupId = id
  const now = Date.now()

  if (groupId === undefined) {
    const inserted = sql.exec<{ id: number }>(
      'INSERT INTO ak_groups (name, description, created_at, updated_at) VALUES (?, ?, ?, ?) RETURNING id',
      input.name,
      input.description,
      now,
      now,
    ).one()
    groupId = inserted.id
  } else {
    const found = sql.exec<{ id: number }>('SELECT id FROM ak_groups WHERE id = ?', groupId).toArray()[0]
    if (!found) return { ok: false, status: 404, error: 'Grup tidak ditemukan.' }
    sql.exec(
      'UPDATE ak_groups SET name = ?, description = ?, updated_at = ? WHERE id = ?',
      input.name,
      input.description,
      now,
      groupId,
    )
  }

  const allowedIds = validUserIds(sql, input.memberIds)
  sql.exec('DELETE FROM ak_group_members WHERE group_id = ?', groupId)
  for (const userId of allowedIds) {
    sql.exec('INSERT INTO ak_group_members (group_id, user_id) VALUES (?, ?)', groupId, userId)
  }
  invalidateMembershipCache(sql)

  const saved = listGroups(sql).find((g) => g.id === groupId)
  if (!saved) return { ok: false, status: 404, error: 'Grup tidak ditemukan.' }
  return { ok: true, data: saved }
}

export function deleteGroup(sql: SqlStorage, id: number): boolean {
  const found = sql.exec<{ id: number }>('SELECT id FROM ak_groups WHERE id = ?', id).toArray()[0]
  if (!found) return false
  sql.exec('DELETE FROM ak_groups WHERE id = ?', id)
  invalidateMembershipCache(sql)
  return true
}

export function listDirectory(sql: SqlStorage, actorId: number): Result<DirectoryPayload> {
  const actor = getMembership(sql, actorId)
  if (!actor || actor.orgRole === 'guest') return { ok: false, status: 404, error: 'Tidak ditemukan.' }
  const users = listMembers(sql)
    .filter((m) => m.active)
    .map((m) => ({
      id: m.id,
      username: m.username,
      displayName: m.displayName || m.username,
      orgRole: m.orgRole,
    }))
  const groups = listGroups(sql).map((g) => ({
    id: g.id,
    name: g.name,
    memberIds: g.memberIds,
  }))
  return { ok: true, data: { users, groups } }
}
