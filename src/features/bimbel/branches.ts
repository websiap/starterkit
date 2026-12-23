import { actorOf, branchOf, allow } from './access'
import { writeAudit } from './audit'
import { conflict, isError, notFound, parseBranch, type BimbelError, type BranchSummary } from './contract'
import { randomHex } from './crypto'

// Branches (cabang). Central admin only. A branch is never deleted, only deactivated.

type Row = { id: number; code: string; name: string; address: string; active: number; staff: number; teachers: number; students: number; numbered: number }

const SUMMARY = `SELECT b.id, b.code, b.name, b.address, b.active,
  (SELECT count(*) FROM bimbel_staff s WHERE s.branch_id = b.id) AS staff,
  (SELECT count(*) FROM bimbel_teacher_branches t JOIN bimbel_teachers x ON x.id = t.teacher_id AND x.active = 1 WHERE t.branch_id = b.id) AS teachers,
  (SELECT count(*) FROM bimbel_students st WHERE st.branch_id = b.id AND st.archived_at IS NULL AND st.status = 'aktif') AS students,
  EXISTS (SELECT 1 FROM bimbel_invoice_counters c WHERE c.branch_id = b.id) OR EXISTS (SELECT 1 FROM bimbel_receipt_counters c WHERE c.branch_id = b.id) AS numbered
  FROM bimbel_branches b`

const summary = (row: Row): BranchSummary => ({
  id: row.id, code: row.code, name: row.name, address: row.address, active: row.active === 1,
  staff: row.staff, teachers: row.teachers, students: row.students, codeLocked: row.numbered === 1,
})

export function listBranches(sql: SqlStorage, userId: number): { items: BranchSummary[] } | BimbelError {
  const denied = allow(actorOf(sql, userId), 'pusat')
  if (denied) return denied
  return { items: sql.exec<Row>(`${SUMMARY} ORDER BY b.active DESC, b.name COLLATE NOCASE`).toArray().map(summary) }
}

export function createBranch(sql: SqlStorage, userId: number, value: unknown): BranchSummary | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const input = parseBranch(value)
  if (isError(input)) return input
  if (sql.exec('SELECT 1 FROM bimbel_branches WHERE code = ?', input.code).toArray().length) return conflict(`Kode ${input.code} sudah dipakai cabang lain.`)
  const id = sql.exec<{ id: number }>('INSERT INTO bimbel_branches (code, name, address, active, qr_secret) VALUES (?, ?, ?, 1, ?) RETURNING id',
    input.code, input.name, input.address, randomHex(32)).one().id
  writeAudit(sql, actor, { action: 'Cabang dibuat', branchId: id, detail: { code: input.code, name: input.name } })
  return summary(sql.exec<Row>(`${SUMMARY} WHERE b.id = ?`, id).one())
}

export function updateBranch(sql: SqlStorage, userId: number, id: number, value: unknown): BranchSummary | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const current = sql.exec<Row>(`${SUMMARY} WHERE b.id = ?`, id).toArray()[0]
  if (!current) return notFound('Cabang')
  const input = parseBranch(value, true)
  if (isError(input)) return input
  const code = input.code || current.code
  if (code !== current.code) {
    if (current.numbered) return conflict('Kode cabang tidak dapat diubah karena sudah dipakai di nomor tagihan atau kwitansi.')
    if (sql.exec('SELECT 1 FROM bimbel_branches WHERE code = ? AND id <> ?', code, id).toArray().length) return conflict(`Kode ${code} sudah dipakai cabang lain.`)
  }
  const active = input.active ?? current.active === 1
  sql.exec('UPDATE bimbel_branches SET code = ?, name = ?, address = ?, active = ? WHERE id = ?', code, input.name, input.address, active ? 1 : 0, id)
  const changes: Record<string, unknown> = {}
  if (code !== current.code) changes.code = [current.code, code]
  if (input.name !== current.name) changes.name = [current.name, input.name]
  if (input.address !== current.address) changes.address = true
  if (active !== (current.active === 1)) changes.active = active
  if (Object.keys(changes).length) writeAudit(sql, actor, { action: active === (current.active === 1) ? 'Cabang diubah' : active ? 'Cabang diaktifkan' : 'Cabang dinonaktifkan', branchId: id, detail: changes })
  return summary(sql.exec<Row>(`${SUMMARY} WHERE b.id = ?`, id).one())
}

/** The branch of a request that must exist, for callers that only need to know it does. */
export const branchExists = (sql: SqlStorage, id: number) => branchOf(sql, id) !== null
