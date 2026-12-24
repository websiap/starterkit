import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, vi } from 'vitest'
import { database } from '@/server/db'
import { generateFor } from './invoices'
import { PASSWORD, accountSession, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// Helpers for the plugin's tests only (never imported by the Worker).

export const db = () => database(env)

/** Runs `fn` against the Durable Object's SQLite, for arranging or checking rows the API does not expose. */
export const withSql = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(db(), (_, state) => fn(state.storage.sql))

export async function userIdOf(username: string) {
  return withSql(sql => sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', username).one().id)
}

/** Inserts a branch row directly. Returns its id. */
export const insertBranch = (code = 'PST', name = 'Cabang Pusat') => withSql(sql => sql.exec<{ id: number }>(
  'INSERT INTO bimbel_branches (code, name, qr_secret) VALUES (?, ?, ?) RETURNING id', code, name, 'a'.repeat(64)).one().id)

export type World = {
  admin: string
  /** Signs a new member account in and returns its session cookie and user id. */
  member: (name: string) => Promise<{ cookie: string; id: number }>
}

/** The first admin (central admin) and a factory for member accounts. */
export async function world(): Promise<World> {
  const { cookie: admin } = await bootstrapAdmin()
  return {
    admin,
    member: async (name) => ({ cookie: await accountSession(admin, name, 'member'), id: await userIdOf(name) }),
  }
}

export { PASSWORD }

export const json = <T = unknown>(response: Response) => response.json<T>()

/** A central admin plus helpers that go through the HTTP API, like the browser does. */
export async function api() {
  const w = await world()
  const send = (cookie: string, method: string, path: string, body?: unknown) => call(path, { method, cookie, body })
  return {
    ...w,
    get: (path: string, cookie = w.admin) => send(cookie, 'GET', path),
    post: (path: string, body: unknown, cookie = w.admin) => send(cookie, 'POST', path, body),
    put: (path: string, body: unknown, cookie = w.admin) => send(cookie, 'PUT', path, body),
    patch: (path: string, body: unknown, cookie = w.admin) => send(cookie, 'PATCH', path, body),
    del: (path: string, cookie = w.admin) => send(cookie, 'DELETE', path),
  }
}
export type Api = Awaited<ReturnType<typeof api>>

/** Creates a branch through the API and returns its id. */
export async function newBranch(a: Api, code: string, name = `Cabang ${code}`) {
  const response = await a.post('/api/bimbel/branches', { code, name, address: '' })
  if (response.status !== 201) throw new Error(`branch failed: ${response.status} ${await response.text()}`)
  return (await response.json<{ id: number }>()).id
}

/** Creates a branch admin through the API, signs them in (after the forced password change) and returns their cookie. */
export async function newStaff(a: Api, username: string, branchId: number) {
  const created = await a.post('/api/bimbel/staff', { username, password: PASSWORD, branchId })
  if (created.status !== 201) throw new Error(`staff failed: ${created.status} ${await created.text()}`)
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-staff-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-staff-123!' } }))
}

/** Inserts a teacher row directly (no account), with the levels and branches given. Returns its id. */
export const insertTeacher = (name: string, levels: string[], branchIds: number[], active = true) => withSql((sql) => {
  const id = sql.exec<{ id: number }>('INSERT INTO bimbel_teachers (name, active) VALUES (?, ?) RETURNING id', name, active ? 1 : 0).one().id
  for (const level of levels) sql.exec('INSERT INTO bimbel_teacher_levels (teacher_id, level) VALUES (?, ?)', id, level)
  for (const branchId of branchIds) sql.exec('INSERT INTO bimbel_teacher_branches (teacher_id, branch_id) VALUES (?, ?)', id, branchId)
  return id
})

export const studentBody = (over: Record<string, unknown> = {}) => ({
  name: 'Budi Santoso', birthPlace: 'Surabaya', birthDate: '2015-04-12', address: 'Jl. Mawar 3',
  parentName: 'Ibu Santoso', parentPhone: '081234567890', grade: 3, programId: null as number | null, ...over,
})

/** Registers a student through the API (central admin, branch `branchId`), without a program unless `over` names one. */
export async function newStudent(a: Api, branchId: number, over: Record<string, unknown> = {}, cookie = a.admin) {
  const response = await a.post(`/api/bimbel/students?cabang=${branchId}`, studentBody(over), cookie)
  if (response.status !== 201) throw new Error(`student failed: ${response.status} ${await response.text()}`)
  return (await response.json<{ student: import('./contract').Student }>()).student
}

export const teacherBody = (over: Record<string, unknown> = {}) => ({
  name: 'Bu Sari', phone: '0811-222-333', employeeNo: 'G-001', birthDate: '1990-05-01', address: 'Jl. Melati 5', levels: ['SD', 'SMP'], branchIds: [] as number[], ...over,
})

/** Creates a teacher through the API (central admin) teaching at `branchIds`. */
export async function newTeacher(a: Api, branchIds: number[], over: Record<string, unknown> = {}, cookie = a.admin) {
  const response = await a.post('/api/bimbel/teachers', teacherBody({ branchIds, ...over }), cookie)
  if (response.status !== 201) throw new Error(`teacher failed: ${response.status} ${await response.text()}`)
  return response.json<import('./contract').Teacher>()
}

/** Gives the teacher an account, signs in (after the forced password change) and returns the cookie. */
export async function teacherSession(a: Api, teacherId: number, username: string) {
  const created = await a.post(`/api/bimbel/teachers/${teacherId}/account`, { username, password: PASSWORD })
  if (created.status !== 201) throw new Error(`account failed: ${created.status} ${await created.text()}`)
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-guru-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-guru-123!' } }))
}

/** A branch with a program that asks Rp 250.000 at the end of each month, and one student in it since today: one open invoice. */
export async function billed(over: Record<string, unknown> = {}) {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  const program = await newProgram(a, 'Bulanan', [{ name: 'SPP', planType: 'recurring', params: { dueDay: 31 }, amount: 250000 }])
  const student = await newStudent(a, branch, { programId: program.id, ...over })
  return { a, branch, program, student, invoice: (await linesOf(student.id))[0]!.invoice }
}

export async function currentMonth(a: Api) {
  const defaults = await (await a.get('/api/bimbel/defaults')).json<import('./contract').Defaults>()
  return { year: Number(defaults.today.slice(0, 4)), month: Number(defaults.today.slice(5, 7)), today: defaults.today }
}

/** Pays invoices, `[invoiceId, amount]` each, with one receipt. */
export const pay = (a: Api, studentId: number, invoices: [number, number][], over: Record<string, unknown> = {}, cookie = a.admin) =>
  a.post(`/api/bimbel/students/${studentId}/pay`, { payerName: 'Ibu Santoso', method: 'tunai', invoices: invoices.map(([invoiceId, amount]) => ({ invoiceId, amount })), ...over }, cookie)

/** Stands still at a moment (`2026-12-24T00:10`, in the business timezone, UTC+7) until `vi.useRealTimers()`. Sessions stay signed in. */
export async function travel(at: string) {
  const now = new Date(`${at}:00+07:00`)
  vi.useFakeTimers({ toFake: ['Date'], now })
  await withSql(sql => sql.exec('UPDATE auth_sessions SET expires_at = ?', now.getTime() + 86_400_000).toArray())
}
/** The alarm of the plugin, at such a moment. */
export async function alarmAt(at: string) {
  await travel(at)
  if (!await runDurableObjectAlarm(db())) throw new Error('no alarm is set')
}
/** When the alarm is set for, in the business timezone, or null. */
export const alarmTime = () => runInDurableObject(db(), async (_, state) => { const at = await state.storage.getAlarm(); return at === null ? null : new Date(at + 7 * 3_600_000).toISOString().slice(0, 16) })

/** The same, for a payment that must succeed. */
export async function paid(a: Api, studentId: number, invoices: [number, number][], over: Record<string, unknown> = {}) {
  const response = await pay(a, studentId, invoices, over)
  if (response.status !== 201) throw new Error(`payment failed: ${response.status} ${await response.text()}`)
  return response.json<import('./contract').ReceiptSummary & { number: string }>()
}

/** Changes some options of `Transfer & denda` and keeps the others. Verification with codes needs an account. */
export async function setRules(a: Api, over: Partial<import('./contract').PaymentRules>) {
  const now = await (await a.get('/api/bimbel/payment-rules')).json<import('./contract').PaymentRules>()
  const response = await a.put('/api/bimbel/payment-rules', { ...now, transferInfo: now.transferInfo || 'BCA 123 a.n. Bimbel', ...over })
  if (response.status !== 200) throw new Error(`rules failed: ${response.status} ${await response.text()}`)
  return response.json<import('./contract').SavedRules>()
}

export type ItemSpec = { name: string; planType: 'one_time' | 'recurring' | 'installment' | 'credit' | 'usage'; params?: Record<string, unknown>; amount: number; category?: string; required?: boolean; validFrom?: string }

/** A program with fee items priced for all grades since 2020, through the API. Returns its id and the item ids by name. */
export async function newProgram(a: Api, name: string, items: ItemSpec[], branchId: number | null = null) {
  const created = async (path: string, body: unknown) => {
    const response = await a.post(path, body)
    if (response.status !== 201) throw new Error(`${path} failed: ${response.status} ${await response.text()}`)
    return (await response.json<{ id: number }>()).id
  }
  const id = await created('/api/bimbel/programs', { name, branchId })
  const itemIds: Record<string, number> = {}
  for (const item of items) itemIds[item.name] = await created(`/api/bimbel/programs/${id}/items`, { category: item.name, validFrom: '2020-01-01', ...item })
  return { id, items: itemIds }
}

/** A price for all grades from a month (`YYYY-MM`). */
export const newPrice = (a: Api, itemId: number, amount: number, month: string, grades: [number, number] = [0, 12]) =>
  a.post(`/api/bimbel/fee-items/${itemId}/prices`, { gradeMin: grades[0], gradeMax: grades[1], amount, validFrom: `${month}-01` })

/** Enrolls a student through the API. Returns the enrollment id. */
export async function enrollIn(a: Api, studentId: number, programId: number, over: Record<string, unknown> = {}) {
  const response = await a.post(`/api/bimbel/students/${studentId}/enrollments`, { programId, ...over })
  if (response.status !== 201) throw new Error(`enroll failed: ${response.status} ${await response.text()}`)
  return (await response.json<{ id: number }>()).id
}

/** Issues a month (`YYYY-MM`, also one ahead, which the API refuses) for all branches. */
export const run = (month: string) => withSql(sql => generateFor(sql, null, Number(month.slice(0, 4)), Number(month.slice(5, 7))))

export type LineRow = { invoice: number; number: string; key: string; dueOn: string; amount: number; paid: number; owed: number; voided: number; description: string }
/** Every invoice line of a student with its invoice, in due order. */
export const linesOf = (studentId: number) => withSql(sql => sql.exec<LineRow>(`SELECT x.id AS invoice, x.number, l.period_key AS key, x.due_on AS dueOn, l.amount, x.paid, x.owed, x.voided_at IS NOT NULL AS voided, l.description
  FROM bimbel_invoices x JOIN bimbel_invoice_lines l ON l.invoice_id = x.id WHERE x.student_id = ? ORDER BY x.due_on, x.id, l.id`, studentId).toArray())

/**
 * What is wrong with the money of the whole database, or nothing (SPEC 6.11). For each line and each invoice that stands
 * total = paid + owed + credited; the ledger never went below 0; what is in the cash book is what was paid plus what
 * students still have plus the rupiah of unique codes, never more than the code; and a transfer that waits or was rejected moved nothing.
 * And of the session packages (SPEC 6.15) and visits (6.16), see `sessionProblems` and `visitProblems`. Call it after every write.
 */
export const moneyProblems = () => withSql(moneyProblemsIn)
export function moneyProblemsIn(sql: SqlStorage): string[] {
  const problems: string[] = []
  const lines = sql.exec<{ id: number; invoice: number; amount: number; allocated: number; credited: number; returned: number }>(`SELECT l.id, l.invoice_id AS invoice, l.amount,
      (SELECT coalesce(sum(a.amount), 0) FROM bimbel_allocations a WHERE a.line_id = l.id AND a.voided_at IS NULL) AS allocated,
      (SELECT coalesce(sum(n.amount), 0) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.voided_at IS NULL) AS credited,
      (SELECT coalesce(sum(n.to_balance), 0) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.voided_at IS NULL) AS returned FROM bimbel_invoice_lines l`).toArray()
    .map(line => ({ ...line, paid: line.allocated - line.returned, owed: line.amount - line.credited - line.allocated + line.returned }))
  for (const line of lines) if (line.paid < 0 || line.owed < 0) problems.push(`line ${line.id}: paid ${line.paid}, owed ${line.owed}`)
  for (const invoice of sql.exec<{ id: number; total: number; paid: number; owed: number; voided: number }>('SELECT id, total, paid, owed, voided_at IS NOT NULL AS voided FROM bimbel_invoices')) {
    const own = lines.filter(line => line.invoice === invoice.id)
    const sum = (key: 'amount' | 'paid' | 'owed' | 'credited') => own.reduce((total, line) => total + line[key], 0)
    if (invoice.voided ? invoice.paid || invoice.owed || sum('paid') || sum('credited') : invoice.total !== sum('amount') || invoice.paid !== sum('paid') || invoice.owed !== sum('owed') || invoice.total !== invoice.paid + invoice.owed + sum('credited')) {
      problems.push(`invoice ${invoice.id}: ${JSON.stringify(invoice)}, lines ${JSON.stringify(own)}`)
    }
  }
  const balances = new Map<number, number>()
  for (const row of sql.exec<{ id: number; student_id: number; delta: number }>('SELECT id, student_id, delta FROM bimbel_balance ORDER BY id')) {
    const balance = (balances.get(row.student_id) ?? 0) + row.delta
    balances.set(row.student_id, balance)
    if (balance < 0) problems.push(`student ${row.student_id}: balance ${balance} after ledger row ${row.id}`)
  }
  const { cash } = sql.exec<{ cash: number }>("SELECT coalesce(sum(CASE type WHEN 'masuk' THEN amount ELSE -amount END), 0) AS cash FROM bimbel_cash WHERE source IN ('pembayaran', 'pengembalian') AND voided_at IS NULL").one()
  let codes = 0
  for (const row of sql.exec<{ id: number; rest: number; code: number }>(`SELECT p.id, p.amount - coalesce((SELECT sum(amount) FROM bimbel_allocations WHERE payment_id = p.id), 0) - coalesce((SELECT delta FROM bimbel_balance WHERE payment_id = p.id AND kind = 'lebih'), 0) AS rest,
      coalesce((SELECT code FROM bimbel_transfer_requests WHERE id = p.request_id), 0) AS code FROM bimbel_payments p WHERE p.status = 'diterima' AND p.voided_at IS NULL`)) {
    codes += row.rest
    if (row.rest < 0 || row.rest > row.code) problems.push(`payment ${row.id}: ${row.rest} went nowhere, its code is ${row.code}`)
  }
  for (const row of sql.exec<{ id: number }>(`SELECT DISTINCT q.id FROM bimbel_transfer_requests q JOIN bimbel_transfer_request_invoices i ON i.request_id = q.id JOIN bimbel_invoices x ON x.id = i.invoice_id
    WHERE q.status = 'terbuka' AND i.amount <> x.owed`)) problems.push(`request ${row.id} is open for a sum that is no longer owed`)
  const held = lines.reduce((total, line) => total + line.paid, codes) + [...balances.values()].reduce((total, balance) => total + balance, 0)
  if (cash !== held) problems.push(`cash ${cash}, paid, balances and codes ${held}`)
  for (const row of sql.exec<{ id: number; status: string }>(`SELECT id, status FROM bimbel_payments p WHERE status <> 'diterima' AND (number IS NOT NULL OR token IS NOT NULL
      OR EXISTS(SELECT 1 FROM bimbel_allocations WHERE payment_id = p.id) OR EXISTS(SELECT 1 FROM bimbel_balance WHERE payment_id = p.id) OR EXISTS(SELECT 1 FROM bimbel_cash WHERE source = 'pembayaran' AND source_id = p.id))`)) problems.push(`payment ${row.id} is ${row.status} and has moved money`)
  return [...problems, ...sessionProblems(sql, new Set(lines.filter(line => line.owed === 0).map(line => line.id))), ...visitProblems(sql)]
}

/** What is wrong with the visits: a line asks for as many as it marked, or, released to be billed again, marks none; and a marked lesson is one that its enrollment's fee counts. */
const visitProblems = (sql: SqlStorage): string[] => [
  ...sql.exec<{ id: number; qty: number; held: number; marked: number }>(`SELECT l.id, l.qty, l.holds_period AS held, (SELECT count(*) FROM bimbel_student_attendance a WHERE a.billed_line_id = l.id) AS marked
    FROM bimbel_invoice_lines l JOIN bimbel_enrollment_fees f ON f.id = l.enrollment_fee_id WHERE f.plan_type = 'usage'`).toArray().filter(line => line.marked !== (line.held ? line.qty : 0)).map(line => `line ${line.id} asks for ${line.qty} visits and marked ${line.marked}${line.held ? '' : ' although it was released'}`),
  ...sql.exec<{ id: number }>(`SELECT a.id FROM bimbel_student_attendance a WHERE a.billed_line_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM bimbel_invoice_lines l JOIN bimbel_enrollment_fees f ON f.id = l.enrollment_fee_id
    WHERE l.id = a.billed_line_id AND f.plan_type = 'usage' AND f.enrollment_id = a.enrollment_id AND (a.status = 'hadir' OR (a.status = 'alpa' AND json_extract(f.params, '$.absentCounts'))))`).toArray().map(row => `lesson ${row.id} is billed on a line that does not count it`),
]

/**
 * What is wrong with the session packages, worked out from the rows and not with `recount`: a lot stands on a line that is
 * paid (one of `paid`) and not voided, and every such line has one; no lot is used beyond its sessions; one that was credited in full
 * and never paid holds none; a lesson that takes
 * a session has a lot valid on its day or is owed, any other has neither; and nothing is owed while a session is free for it.
 */
function sessionProblems(sql: SqlStorage, paid: Set<number>): string[] {
  const problems: string[] = []
  const packages = sql.exec<{ line: number; enrollment: number; sessions: number; cancelled: number; voided: number; waived: number; lot: number | null; owner: number | null; expires: string | null; free: number | null; used: number }>(`SELECT l.id AS line, f.enrollment_id AS enrollment, l.sessions,
      (SELECT coalesce(sum(sessions), 0) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.voided_at IS NULL) AS cancelled, x.voided_at IS NOT NULL AS voided,
      l.amount > 0 AND NOT EXISTS (SELECT 1 FROM bimbel_allocations a WHERE a.line_id = l.id AND a.voided_at IS NULL) AS waived, t.id AS lot, t.enrollment_id AS owner, t.expires_on AS expires, t.free,
      (SELECT count(*) FROM bimbel_student_attendance a WHERE a.lot_id = t.id) AS used
    FROM bimbel_invoice_lines l JOIN bimbel_invoices x ON x.id = l.invoice_id JOIN bimbel_enrollment_fees f ON f.id = l.enrollment_fee_id LEFT JOIN bimbel_session_lots t ON t.line_id = l.id
    WHERE f.plan_type = 'credit'`).toArray()
  for (const row of packages) {
    const grants = !row.voided && paid.has(row.line)
    if (grants !== (row.lot !== null)) problems.push(`package line ${row.line} is ${row.voided ? 'voided' : grants ? 'paid' : 'not paid'} and has ${row.lot === null ? 'no lot' : `lot ${row.lot}`}`)
    if (row.lot !== null && row.waived && row.sessions !== row.cancelled) problems.push(`package line ${row.line} grants ${row.sessions - row.cancelled} sessions and nobody paid`)
    if (row.lot !== null && (row.owner !== row.enrollment || row.free !== row.sessions - row.cancelled - row.used || row.free < 0)) problems.push(`lot ${row.lot}: ${JSON.stringify(row)}`)
  }
  const lots = new Map(packages.filter(row => row.lot !== null).map(row => [row.lot!, row]))
  if (lots.size !== sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_session_lots').one().n) problems.push('a lot without a package line')
  for (const lesson of sql.exec<{ id: number; enrollment: number; date: string; lot: number | null; owed: number; takes: number }>(`SELECT a.id, a.enrollment_id AS enrollment, a.date, a.lot_id AS lot, a.owed,
      EXISTS(SELECT 1 FROM bimbel_enrollment_fees f WHERE f.enrollment_id = a.enrollment_id AND f.plan_type = 'credit' AND (a.status = 'hadir' OR (a.status = 'alpa' AND json_extract(f.params, '$.absentUses')))) AS takes
    FROM bimbel_student_attendance a`)) {
    const lot = lesson.lot === null ? null : lots.get(lesson.lot)
    if ((lesson.lot !== null ? 1 : 0) + lesson.owed !== lesson.takes) problems.push(`lesson ${lesson.id} takes ${lesson.takes}: lot ${lesson.lot}, owed ${lesson.owed}`)
    if (lot && (lot.enrollment !== lesson.enrollment || (lot.expires !== null && lot.expires < lesson.date))) problems.push(`lesson ${lesson.id} of ${lesson.date} is on lot ${JSON.stringify(lot)}`)
    if (lesson.owed) for (const free of lots.values()) if (free.enrollment === lesson.enrollment && free.free! > 0 && (free.expires === null || free.expires >= lesson.date)) problems.push(`lesson ${lesson.id} is owed while lot ${free.lot} has ${free.free} free`)
  }
  return problems
}

/** A write that must succeed and leave the money sound. */
export async function done<T = unknown>(response: Response | Promise<Response>): Promise<T> {
  const answer = await response
  const body = await answer.json<T>()
  expect([answer.status, body]).toEqual([expect.toBeOneOf([200, 201]), body])
  expect(await moneyProblems()).toEqual([])
  return body
}
/** A write that must be refused with this message, and change nothing. */
export async function refused(send: () => Promise<Response>, status: number, error: string) {
  const before = await withSql(snapshot)
  const answer = await send()
  expect([answer.status, (await answer.json<{ error: string }>()).error]).toEqual([status, error])
  expect(await withSql(snapshot)).toEqual(before)
}
const TABLES = ['invoices', 'invoice_lines', 'allocations', 'payments', 'receipt_counters', 'cash', 'balance', 'credit_notes', 'session_lots', 'student_attendance', 'audit', 'transfer_requests', 'transfer_request_invoices']
export const snapshot = (sql: SqlStorage) => TABLES.map(name => JSON.stringify(sql.exec(`SELECT * FROM bimbel_${name}`).toArray()))
