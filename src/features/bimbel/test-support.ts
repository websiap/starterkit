import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { database } from '@/server/db'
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

/** Inserts a tariff row directly. */
export const insertTariff = (level: string, gradeMin: number, gradeMax: number, amount: number, validFrom = '2020-01-01') => withSql(sql => sql.exec(
  'INSERT INTO bimbel_tariffs (level, grade_min, grade_max, amount, valid_from) VALUES (?, ?, ?, ?, ?)', level, gradeMin, gradeMax, amount, validFrom))

export const studentBody = (over: Record<string, unknown> = {}) => ({
  name: 'Budi Santoso', birthPlace: 'Surabaya', birthDate: '2015-04-12', address: 'Jl. Mawar 3',
  parentName: 'Ibu Santoso', parentPhone: '081234567890', grade: 3, ...over,
})

/** Registers a student through the API (central admin, branch `branchId`). Returns the student. */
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

export type World2 = { a: Api; branch: number; student: import('./contract').Student }

/** A branch with SD tariff Rp 250.000 and one active student in grade 3 (the current month's bill exists). */
export async function billed(over: Record<string, unknown> = {}) {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  await insertTariff('SD', 1, 6, 250000)
  const student = await newStudent(a, branch, { fee: 0, ...over })
  return { a, branch, student }
}

export async function currentMonth(a: Api) {
  const defaults = await (await a.get('/api/bimbel/defaults')).json<import('./contract').Defaults>()
  return { year: Number(defaults.today.slice(0, 4)), month: Number(defaults.today.slice(5, 7)), today: defaults.today }
}

export const pay = (a: Api, studentId: number, lines: { billId: number; amount: number }[], over: Record<string, unknown> = {}, cookie = a.admin) =>
  a.post(`/api/bimbel/students/${studentId}/pay`, { payerName: 'Ibu Santoso', method: 'tunai', lines, ...over }, cookie)
