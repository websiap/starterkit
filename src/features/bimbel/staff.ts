import { hashPassword, insertAccount, loginValue, validPassword } from '@/features/auth/server'
import { actorOf, branchOf, allow, scopeBranch } from './access'
import { writeAudit } from './audit'
import { conflict, invalid, isError, notFound, parseId, asRecord, type BimbelError, type StaffMember } from './contract'

// Branch admin accounts (core `member` + a `bimbel_staff` row). Created and moved by the central admin only.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = { user_id: number; username: string; active: number; branch_id: number; branch_name: string; created_at: string }

const SELECT = `SELECT s.user_id, u.username, u.active, s.branch_id, b.name AS branch_name, s.created_at
  FROM bimbel_staff s JOIN users u ON u.id = s.user_id JOIN bimbel_branches b ON b.id = s.branch_id`

const member = (row: Row): StaffMember => ({ userId: row.user_id, username: row.username, active: row.active === 1, branchId: row.branch_id, branchName: row.branch_name, createdAt: row.created_at })

/** Central admin: every branch admin, or one branch's. Branch admin: the own branch's. Another branch answers 404. */
export function listStaff(sql: SqlStorage, userId: number, branchId: number | null): { items: StaffMember[] } | BimbelError {
  const actor = actorOf(sql, userId)
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const rows = scope.branch
    ? sql.exec<Row>(`${SELECT} WHERE s.branch_id = ? ORDER BY u.username`, scope.branch.id).toArray()
    : sql.exec<Row>(`${SELECT} ORDER BY b.name COLLATE NOCASE, u.username`).toArray()
  return { items: rows.map(member) }
}

export async function createStaff(storage: Storage, pepper: string, userId: number, value: unknown): Promise<StaffMember | BimbelError> {
  const input = asRecord(value)
  const username = loginValue(input?.username)
  const branchId = parseId(input?.branchId)
  if (!username) return invalid('Username 3–40 karakter: huruf kecil, angka, _ atau -.')
  if (!validPassword(input?.password)) return invalid('Kata sandi awal tidak memenuhi aturan panjang (12–128 karakter).')
  if (branchId === null) return invalid('Pilih cabang.')
  const first = allow(actorOf(storage.sql, userId), 'pusat')
  if (first) return first
  const hash = await hashPassword(input!.password as string, pepper)
  return storage.transactionSync(() => {
    const actor = actorOf(storage.sql, userId)
    const denied = allow(actor, 'pusat')
    if (denied) return denied
    const branch = branchOf(storage.sql, branchId)
    if (!branch) return notFound('Cabang')
    if (branch.active !== 1) return conflict(`Cabang ${branch.name} sudah dinonaktifkan.`)
    const account = insertAccount(storage.sql, username, hash, 'member')
    if ('error' in account) return account as BimbelError
    storage.sql.exec('INSERT INTO bimbel_staff (user_id, branch_id) VALUES (?, ?)', account.user.id, branchId)
    writeAudit(storage.sql, actor, { action: 'Admin cabang dibuat', branchId, detail: { username } })
    return member(storage.sql.exec<Row>(`${SELECT} WHERE s.user_id = ?`, account.user.id).one())
  })
}

export function moveStaff(sql: SqlStorage, userId: number, staffId: number, value: unknown): StaffMember | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const branchId = parseId(asRecord(value)?.branchId)
  if (branchId === null) return invalid('Pilih cabang tujuan.')
  const current = sql.exec<Row>(`${SELECT} WHERE s.user_id = ?`, staffId).toArray()[0]
  if (!current) return notFound('Admin cabang')
  const branch = branchOf(sql, branchId)
  if (!branch) return notFound('Cabang')
  if (branch.active !== 1) return conflict(`Cabang ${branch.name} sudah dinonaktifkan.`)
  if (branchId !== current.branch_id) {
    sql.exec('UPDATE bimbel_staff SET branch_id = ? WHERE user_id = ?', branchId, staffId)
    writeAudit(sql, actor, { action: 'Admin cabang dipindah', branchId, detail: { username: current.username, from: current.branch_id, to: branchId } })
  }
  return member(sql.exec<Row>(`${SELECT} WHERE s.user_id = ?`, staffId).one())
}
