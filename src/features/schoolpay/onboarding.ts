import { administrator, confirmAdmin, sessionHash } from '@/features/auth/server'
import { getSetting } from '@/features/settings/read'
import { allow } from './access'
import { writeAudit } from './audit'
import { pay, voidTransaction } from './cashier'
import { asRecord, conflict, DEMO_BATCH_MAX, invalid, isError, RESET_WORD, type DemoState, type SchoolpayError, type SetupStatus } from './contract'
import { yearStatus } from './preparation'
import { recordSavings } from './savings'
import declaration from './settings'

// Onboarding, sample data and reset (SPEC 13). State lives in `schoolpay_state`; where the wizard stands is read from
// the data. Password checks are the only `await`, and they run before every check and write that depends on them.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type StateKey = 'onboarding' | 'demo' | 'demo_started_at' | 'setup_hidden'

const stateValue = (sql: SqlStorage, key: StateKey) =>
  sql.exec<{ value: string }>('SELECT value FROM schoolpay_state WHERE key = ?', key).toArray()[0]?.value ?? null
const setState = (sql: SqlStorage, key: StateKey, value: string) =>
  sql.exec('INSERT INTO schoolpay_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value)
const count = (sql: SqlStorage, query: string) => sql.exec<{ n: number }>(query).one().n

export const onboardingDone = (sql: SqlStorage) => stateValue(sql, 'onboarding') === 'done'
export const demoState = (sql: SqlStorage): DemoState => {
  const value = stateValue(sql, 'demo')
  return value === 'running' || value === 'ready' ? value : null
}
export const hasYear = (sql: SqlStorage) => count(sql, 'SELECT count(*) AS n FROM schoolpay_academic_years') > 0

/** A cashier payment (voided ones too), a savings entry, or a guardian transfer request: real money has moved. */
function hasTransactions(sql: SqlStorage) {
  return count(sql, `SELECT (SELECT count(*) FROM schoolpay_transactions) + (SELECT count(*) FROM schoolpay_savings)
    + (SELECT count(*) FROM schoolpay_payment_requests) AS n`) > 0
}

/** A reset is allowed on sample data, or while no money has moved (SPEC 13.3). */
const resettable = (sql: SqlStorage) => demoState(sql) !== null || !hasTransactions(sql)

/** Every fact the wizard and the remaining-steps card need. Call after the role check. */
export function setupFacts(sql: SqlStorage): SetupStatus {
  const active = sql.exec<{ start_year: number }>('SELECT start_year FROM schoolpay_academic_years WHERE active = 1').toArray()[0]
  const year = active ? yearStatus(sql, active.start_year, false) : { id: null, name: '', classes: 0, types: 0, students: 0, uninvoiced: 0, late: false }
  return {
    done: onboardingDone(sql), demo: demoState(sql), hidden: stateValue(sql, 'setup_hidden') === '1', resettable: resettable(sql),
    profile: getSetting(sql, 'schoolpay.schoolName') !== declaration.settings['schoolpay.schoolName'].default,
    year, transactions: count(sql, 'SELECT count(*) AS n FROM schoolpay_transactions'),
    transferMethods: count(sql, "SELECT count(*) AS n FROM schoolpay_methods WHERE kind = 'transfer' AND active = 1"),
    cashiers: count(sql, 'SELECT count(*) AS n FROM schoolpay_staff'),
  }
}

/**
 * Beranda's remaining-steps card: after onboarding, until it is hidden or every item is done. The year's own steps
 * (classes, types, students, invoices) lead to a first payment, so the card ends with a payment, a transfer method and a
 * cashier account; a student invoiced late after that is Beranda's ordinary "belum ditagih" task. Null otherwise.
 */
export function remainingSteps(sql: SqlStorage): SetupStatus | null {
  const facts = setupFacts(sql)
  if (!facts.done || facts.hidden) return null
  return !facts.transactions || !facts.transferMethods || !facts.cashiers ? facts : null
}

/** `GET /api/schoolpay/onboarding`. Bendahara only. */
export function onboardingOf(sql: SqlStorage, userId: number): SetupStatus | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  return isError(actor) ? actor : setupFacts(sql)
}

/** Leaving or finishing the wizard; needs an academic year (the profile and the year are required). */
export function finishOnboarding(sql: SqlStorage, userId: number): SetupStatus | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (!hasYear(sql)) return conflict('Buat tahun ajaran dulu sebelum keluar dari panduan.')
  setState(sql, 'onboarding', 'done')
  return setupFacts(sql)
}

/** "Sembunyikan" on the remaining-steps card. */
export function hideSetup(sql: SqlStorage, userId: number): { success: true } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  setState(sql, 'setup_hidden', '1')
  return { success: true }
}

/** The signed-in bendahara's own password, retyped; shares the starter's per-session attempt limit (`confirmAdmin`). */
async function passwordProblem(storage: Storage, pepper: string, hash: string | null, password: unknown): Promise<SchoolpayError | null> {
  const refused = await confirmAdmin(storage, pepper, hash, password)
  if (!refused) return null
  return refused.status === 400 ? { error: refused.error, status: 400, errors: { password: refused.error } }
    : { error: refused.error, status: refused.status as SchoolpayError['status'] }
}

/**
 * Starts sample data (`{ password }`): the bendahara's password, retyped, is checked here and then used by the browser's
 * seed for the demo accounts. Only on an empty school. Always the small seed: the five-year one writes more rows than
 * Cloudflare's free daily quota (SPEC 13.2).
 */
export async function startDemo(storage: Storage, pepper: string, userId: number, token: string | null, value: unknown): Promise<{ ok: true } | SchoolpayError> {
  const sql = storage.sql
  const input = asRecord(value)
  const hash = await sessionHash(token)
  const problem = await passwordProblem(storage, pepper, hash, input?.password)
  if (problem) return problem
  return storage.transactionSync(() => {
    const current = administrator(sql, hash)
    if ('error' in current) return { error: current.error, status: current.status as SchoolpayError['status'] }
    const actor = allow(sql, userId, 'bendahara')
    if (isError(actor)) return actor
    if (hasYear(sql) || hasTransactions(sql)) return conflict('Data contoh hanya bisa dibuat pada sekolah yang masih kosong. Reset dulu bila perlu.')
    sql.exec(`INSERT INTO schoolpay_state (key, value) VALUES ('demo', 'running'), ('demo_started_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
    writeAudit(sql, actor, { action: 'data.demo' })
    return { ok: true as const }
  })
}

/**
 * A batch of the seed's payments and savings entries (`{ ops: DemoBatchOp[] }`, in date order), in one write instead of
 * one request each: the seed's time is round trips, not work. Each runs through the same function as its own route, as
 * the bendahara; the first that fails stops the batch (the ones before it stay, as they would one request each).
 */
export function demoBatch(sql: SqlStorage, userId: number, value: unknown): { done: number } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const ops = asRecord(value)?.ops
  if (!Array.isArray(ops) || ops.length > DEMO_BATCH_MAX) return invalid(`Kirim paling banyak ${DEMO_BATCH_MAX} langkah.`)
  for (const [index, op] of ops.entries()) {
    const item = asRecord(op)
    const result = item?.pay !== undefined ? payOnce(sql, userId, item.pay, item.voidReason)
      : item?.savings !== undefined ? recordSavings(sql, userId, item.savings) : invalid('Langkah tidak dikenal.')
    if (isError(result)) return { ...result, error: `Langkah ${index + 1}: ${result.error}` }
  }
  return { done: ops.length }
}

/** A payment; with a void reason, recorded, voided and recorded again (a cashier's corrected mistake). */
function payOnce(sql: SqlStorage, userId: number, body: unknown, voidReason: unknown) {
  const receipt = pay(sql, userId, body)
  if (isError(receipt) || voidReason === undefined) return receipt
  const voided = voidTransaction(sql, userId, receipt.id, { reason: voidReason })
  return isError(voided) ? voided : pay(sql, userId, body)
}

/** The browser's seed finished: the sample data is complete and onboarding is done. */
export function finishDemo(sql: SqlStorage, userId: number): SetupStatus | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (demoState(sql) === null) return conflict('Tidak ada data contoh yang sedang dibuat.')
  setState(sql, 'demo', 'ready')
  setState(sql, 'onboarding', 'done')
  return setupFacts(sql)
}

/** Child tables first. Payment methods are re-created after; the audit log is handled on its own (append-only triggers). */
const SCHOOL_TABLES = [
  'schoolpay_payment_request_lines', 'schoolpay_transaction_lines', 'schoolpay_savings', 'schoolpay_transactions',
  'schoolpay_payment_requests', 'schoolpay_guardians', 'schoolpay_scholarships', 'schoolpay_invoice_lines', 'schoolpay_invoices',
  'schoolpay_type_grade_tariffs', 'schoolpay_payment_types', 'schoolpay_enrollments', 'schoolpay_students', 'schoolpay_classes',
  'schoolpay_academic_years', 'schoolpay_scholarship_categories', 'schoolpay_counters', 'schoolpay_methods',
]

/**
 * Resets the school (SPEC 13.3), in one write: `{ password, confirm: 'RESET' }`, on sample data or while no money has
 * moved. Deletes the school's data, guardian accounts and (with sample data) the cashier accounts the seed made; keeps
 * the bendahara, earlier cashiers and every setting. Returns the proof files the route then deletes from R2.
 */
export async function resetSchool(storage: Storage, pepper: string, userId: number, token: string | null, value: unknown): Promise<{ proofKeys: string[] } | SchoolpayError> {
  const sql = storage.sql
  const input = asRecord(value)
  const hash = await sessionHash(token)
  const problem = await passwordProblem(storage, pepper, hash, input?.password)
  if (problem) return problem
  return storage.transactionSync(() => {
    const current = administrator(sql, hash)
    if ('error' in current) return { error: current.error, status: current.status as SchoolpayError['status'] }
    const actor = allow(sql, userId, 'bendahara')
    if (isError(actor)) return actor
    if (input?.confirm !== RESET_WORD) return invalid(`Ketik ${RESET_WORD} untuk melanjutkan.`, { confirm: `Ketik ${RESET_WORD}.` })
    if (!resettable(sql)) return conflict('Reset tidak tersedia: sudah ada transaksi sungguhan. Catatan keuangan tidak pernah dihapus.')
    const demo = demoState(sql)
    const started = stateValue(sql, 'demo_started_at')
    const proofKeys = sql.exec<{ proof_key: string }>('SELECT proof_key FROM schoolpay_payment_requests').toArray().map(row => row.proof_key)
    const guardians = count(sql, `SELECT count(*) AS n FROM users WHERE role <> 'admin' AND id IN (SELECT user_id FROM schoolpay_guardians)
      AND id NOT IN (SELECT user_id FROM schoolpay_staff)`)
    sql.exec(`DELETE FROM users WHERE role <> 'admin' AND id IN (SELECT user_id FROM schoolpay_guardians) AND id NOT IN (SELECT user_id FROM schoolpay_staff)`)
    const demoCashiers = demo && started ? sql.exec('DELETE FROM users WHERE role <> ? AND id IN (SELECT user_id FROM schoolpay_staff WHERE created_at >= ?) RETURNING id', 'admin', started).toArray().length : 0
    for (const table of SCHOOL_TABLES) sql.exec(`DELETE FROM ${table}`)
    sql.exec("INSERT INTO schoolpay_methods (name, kind, sort) VALUES ('Tunai', 'cash', 0), ('Tabungan', 'savings', 90), ('Pemindahan', 'offset', 99)")
    // The audit log is append-only; a reset is the one time it is cleared, inside this same write.
    sql.exec('DROP TRIGGER schoolpay_audit_no_delete')
    sql.exec('DELETE FROM schoolpay_audit')
    sql.exec("CREATE TRIGGER schoolpay_audit_no_delete BEFORE DELETE ON schoolpay_audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END")
    sql.exec('DELETE FROM schoolpay_state')
    writeAudit(sql, actor, { action: 'data.reset', detail: { sampleData: demo !== null, guardians, demoCashiers, proofFiles: proofKeys.length } })
    return { proofKeys }
  })
}
