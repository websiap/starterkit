import { hashPassword, insertAccount, loginValue, validPassword } from '@/features/auth/server'
import { allow } from './access'
import { writeAudit } from './audit'
import { asRecord, conflict, invalid, isError, notFound, parseId, type Cashier, type CashierList, type SchoolpayError } from './contract'

// Cashier accounts (SPEC 2): a core `member` with a `schoolpay_staff` row. The bendahara creates one with a first
// password, or makes an existing member a cashier; removing the role keeps the account (the users page deletes it).

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = { user_id: number; username: string; active: number; created_at: string }
const SELECT = 'SELECT s.user_id, u.username, u.active, s.created_at FROM schoolpay_staff s JOIN users u ON u.id = s.user_id'
const cashier = (row: Row): Cashier => ({ userId: row.user_id, username: row.username, active: row.active === 1, createdAt: row.created_at })
const findCashier = (sql: SqlStorage, userId: number) => sql.exec<Row>(`${SELECT} WHERE s.user_id = ?`, userId).toArray()[0]

export function listCashiers(sql: SqlStorage, userId: number): CashierList | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  return {
    items: sql.exec<Row>(`${SELECT} ORDER BY u.username`).toArray().map(cashier),
    candidates: sql.exec<{ id: number; username: string }>(`SELECT id, username FROM users
      WHERE role = 'member' AND NOT EXISTS (SELECT 1 FROM schoolpay_staff s WHERE s.user_id = users.id) ORDER BY username`).toArray()
      .map(row => ({ userId: row.id, username: row.username })),
  }
}

/** `{ username, password }` creates a member account that must change its password; `{ userId }` takes an existing member. */
export async function addCashier(storage: Storage, pepper: string, userId: number, value: unknown): Promise<Cashier | SchoolpayError> {
  const input = asRecord(value)
  const existing = input && 'userId' in input ? parseId(input.userId) : undefined
  if (existing === null) return invalid('Akun tidak valid.')
  if (existing !== undefined) return storage.transactionSync(() => promote(storage.sql, userId, existing))
  const username = loginValue(input?.username)
  if (!username) return invalid('Username 3–40 karakter: huruf kecil, angka, _ atau -.', { username: 'Username 3–40 karakter: huruf kecil, angka, _ atau -.' })
  if (!validPassword(input?.password)) return invalid('Kata sandi awal tidak memenuhi aturan panjang (12–128 karakter).', { password: 'Kata sandi 12–128 karakter.' })
  const first = allow(storage.sql, userId, 'bendahara')
  if (isError(first)) return first
  const hash = await hashPassword(input!.password as string, pepper)
  return storage.transactionSync(() => {
    const actor = allow(storage.sql, userId, 'bendahara')
    if (isError(actor)) return actor
    const account = insertAccount(storage.sql, username, hash, 'member')
    if ('error' in account) return account as SchoolpayError
    storage.sql.exec('INSERT INTO schoolpay_staff (user_id) VALUES (?)', account.user.id)
    writeAudit(storage.sql, actor, { action: 'Kasir ditambahkan', detail: { username, akunBaru: true } })
    return cashier(findCashier(storage.sql, account.user.id)!)
  })
}

function promote(sql: SqlStorage, userId: number, memberId: number): Cashier | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const user = sql.exec<{ username: string; role: string }>('SELECT username, role FROM users WHERE id = ?', memberId).toArray()[0]
  if (!user) return notFound('Akun')
  if (user.role !== 'member') return conflict(`${user.username} adalah admin (bendahara), bukan akun staf.`)
  if (findCashier(sql, memberId)) return conflict(`${user.username} sudah menjadi kasir.`)
  sql.exec('INSERT INTO schoolpay_staff (user_id) VALUES (?)', memberId)
  writeAudit(sql, actor, { action: 'Kasir ditambahkan', detail: { username: user.username } })
  return cashier(findCashier(sql, memberId)!)
}

/** Takes the cashier role away; the account and what it recorded stay. */
export function removeCashier(sql: SqlStorage, userId: number, memberId: number): { ok: true } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = findCashier(sql, memberId)
  if (!row) return notFound('Kasir')
  sql.exec('DELETE FROM schoolpay_staff WHERE user_id = ?', memberId)
  writeAudit(sql, actor, { action: 'Kasir dilepas', detail: { username: row.username } })
  return { ok: true }
}
