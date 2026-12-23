import { getSetting } from '@/features/settings/read'
import { forbidden, isError, notFound, type BimbelError, type BimbelRole, type Me, type StudentStatus, type WaitingSum } from './contract'

// Runs inside the Durable Object. The browser's session hint only hides menu entries: every RPC method resolves the
// actor again from the user id, and a record outside the actor's reach answers like a missing one (404).

export type Actor = {
  userId: number
  username: string
  role: BimbelRole | null
  /** The branch admin's branch; null for pusat and guru. */
  branchId: number | null
  /** The teacher record linked to the account; null unless guru. */
  teacherId: number | null
}

export type BranchRow = { id: number; code: string; name: string; address: string; active: number }

/** Central admin: a core admin. Branch admin: a `bimbel_staff` row. Teacher: an active `bimbel_teachers` row. Else null. */
export function actorOf(sql: SqlStorage, userId: number): Actor {
  const user = sql.exec<{ username: string; role: string; active: number }>('SELECT username, role, active FROM users WHERE id = ?', userId).toArray()[0]
  const none: Actor = { userId, username: user?.username ?? '', role: null, branchId: null, teacherId: null }
  if (!user || user.active !== 1) return none
  if (user.role === 'admin') return { ...none, role: 'pusat' }
  const staff = sql.exec<{ branch_id: number }>('SELECT branch_id FROM bimbel_staff WHERE user_id = ?', userId).toArray()[0]
  if (staff) return { ...none, role: 'cabang', branchId: staff.branch_id }
  const teacher = sql.exec<{ id: number }>('SELECT id FROM bimbel_teachers WHERE user_id = ? AND active = 1', userId).toArray()[0]
  if (teacher) return { ...none, role: 'guru', teacherId: teacher.id }
  return none
}

/** What `GET /api/bimbel/me` returns. */
export function meOf(sql: SqlStorage, userId: number): Me {
  const actor = actorOf(sql, userId)
  const columns = 'SELECT b.id, b.code, b.name, b.active FROM bimbel_branches b'
  const rows = actor.role === 'pusat' ? sql.exec<BranchRow>(`${columns} ORDER BY b.name`).toArray()
    : actor.role === 'cabang' ? sql.exec<BranchRow>(`${columns} WHERE b.id = ?`, actor.branchId).toArray()
    : actor.role === 'guru' ? sql.exec<BranchRow>(`${columns} JOIN bimbel_teacher_branches tb ON tb.branch_id = b.id WHERE tb.teacher_id = ? ORDER BY b.name`, actor.teacherId).toArray()
    : []
  return {
    role: actor.role, branchId: actor.branchId, teacherId: actor.teacherId,
    branches: rows.map(row => ({ id: row.id, code: row.code, name: row.name, active: row.active === 1 })),
    transfers: (actor.role === 'pusat' || actor.role === 'cabang') && (getSetting(sql, 'bimbel.verifyTransfers') || waitingSum(sql, actor.branchId).count > 0),
  }
}

/** Transfers that wait for verification, in one branch or (`null`) in all. */
export const waitingSum = (sql: SqlStorage, branchId: number | null) =>
  sql.exec<WaitingSum>(`SELECT count(*) AS count, coalesce(sum(amount), 0) AS amount FROM bimbel_payments WHERE status = 'menunggu' ${branchId ? 'AND branch_id = ?' : ''}`, ...(branchId ? [branchId] : [])).one()

/** Only these roles pass; anything else gets 403. */
export function allow(actor: Actor, ...roles: BimbelRole[]): BimbelError | null {
  return actor.role && roles.includes(actor.role) ? null : forbidden
}

/** The actor of a page of the central admin and the branch admins; a teacher or stranger gets 403. */
export function manager(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat', 'cabang') ?? actor
}

export type StudentRow = { id: number; branch_id: number; name: string; grade: number; status: StudentStatus; archived_at: string | null; parent_name: string }

/** A student within the actor's reach, or null (answer 404). */
export function studentOf(sql: SqlStorage, actor: Actor, id: number): StudentRow | null {
  const row = sql.exec<StudentRow>('SELECT id, branch_id, name, grade, status, archived_at, parent_name FROM bimbel_students WHERE id = ?', id).toArray()[0]
  return row && reaches(actor, row.branch_id) ? row : null
}

export function branchOf(sql: SqlStorage, branchId: number): BranchRow | null {
  return sql.exec<BranchRow>('SELECT id, code, name, address, active FROM bimbel_branches WHERE id = ?', branchId).toArray()[0] ?? null
}

/**
 * The branch a request is about. A branch admin always gets their own; naming another branch answers 404, like a
 * missing one. The central admin names a branch (`requested`), or `null` for all branches when `all` is allowed.
 * A teacher is refused here: pages that take a branch are not theirs.
 */
export function scopeBranch(sql: SqlStorage, actor: Actor, requested: number | null, all = false): { branch: BranchRow | null } | BimbelError {
  if (actor.role === 'cabang') {
    if (requested !== null && requested !== actor.branchId) return notFound('Cabang')
    return { branch: branchOf(sql, actor.branchId!) }
  }
  if (actor.role !== 'pusat') return forbidden
  if (requested === null) return all ? { branch: null } : { error: 'Pilih satu cabang dulu.', status: 400 }
  const branch = branchOf(sql, requested)
  return branch ? { branch } : notFound('Cabang')
}

/** Like `scopeBranch` for a write: one branch, and it must be active. */
export function activeBranch(sql: SqlStorage, actor: Actor, requested: number | null): { branch: BranchRow } | BimbelError {
  const scope = scopeBranch(sql, actor, requested)
  if (isError(scope)) return scope
  if (scope.branch!.active !== 1) return { error: `Cabang ${scope.branch!.name} sudah dinonaktifkan.`, status: 409 }
  return { branch: scope.branch! }
}

/** Whether a record of `branchId` is inside the actor's reach (pusat: any; cabang: the own branch). */
export const reaches = (actor: Actor, branchId: number) => actor.role === 'pusat' || (actor.role === 'cabang' && actor.branchId === branchId)
