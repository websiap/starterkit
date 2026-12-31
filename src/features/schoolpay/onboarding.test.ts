import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { NO_OWN_PASSWORD } from '@/features/auth/contract'
import { NO_PASSWORD } from '@/features/auth/server'
import { PASSWORD, call, cookieOf } from '../../../tests/helpers'
import type { Me, PaymentMethod, Receipt, SetupStatus } from './contract'
import { migrations } from './migrations'
import { SeedError, seedDemo, type Send } from './seed'
import { userIdOf, withSql, world } from './test-support'

const count = (query: string) => withSql(sql => sql.exec<{ n: number }>(query).one().n)

/** The seed of the wizard's "Data contoh", sent as the bendahara through the Worker (as the browser does). */
const sender = (cookie: string): Send => async (method, path, body, allow = []) => {
  const response = await call(path, { method, body, cookie })
  const text = await response.text()
  const data = text ? JSON.parse(text) : null
  if (!response.ok && !allow.includes(response.status)) throw new SeedError(`${method} ${path} → ${response.status}: ${data?.error ?? text}`)
  return { ...data, __status: response.status }
}

async function setup() {
  const w = await world()
  const json = async <T>(response: Promise<Response>) => (await response).json<T>()
  const me = (cookie = w.admin) => json<Me>(w.get('/api/schoolpay/me', cookie))
  const facts = () => json<SetupStatus>(w.get('/api/schoolpay/onboarding'))
  const reset = (body: unknown = { password: PASSWORD, confirm: 'RESET' }) => w.send('POST', '/api/schoolpay/onboarding/reset', body)
  /** A small sample school made the way the wizard makes it. */
  const demo = async () => {
    expect((await w.send('POST', '/api/schoolpay/onboarding/demo', { password: PASSWORD })).status).toBe(200)
    await seedDemo(sender(w.admin), PASSWORD, () => {}, { size: 'kecil', profile: false })
    expect((await w.send('POST', '/api/schoolpay/onboarding/demo-done')).status).toBe(200)
  }
  return { ...w, json, me, facts, reset, demo }
}

describe('onboarding', () => {
  it('starts on an empty school for the bendahara only, and finishing needs a year', async () => {
    const s = await setup()
    const kasir = await s.member('kasir1', true)
    expect(await s.me()).toMatchObject({ onboarding: true, demo: null, ready: false })
    expect(await s.me(kasir.cookie)).toMatchObject({ onboarding: false, ready: false })
    expect(await s.facts()).toMatchObject({ done: false, profile: false, resettable: true, year: { id: null } })
    expect((await s.get('/api/schoolpay/onboarding', kasir.cookie)).status).toBe(403)
    expect((await s.send('POST', '/api/schoolpay/onboarding/finish', undefined, kasir.cookie)).status).toBe(403)
    expect((await s.send('POST', '/api/schoolpay/onboarding/finish')).status).toBe(409)

    await s.send('PUT', '/api/admin/settings/schoolpay', { changes: { 'schoolpay.schoolName': 'SMP Harapan' } })
    await s.send('POST', '/api/schoolpay/years', { startYear: 2026 })
    expect(await s.facts()).toMatchObject({ done: false, profile: true, year: { name: '2026/2027', classes: 0 } })
    // The dashboard's card waits for the wizard.
    expect((await s.json<{ setup: SetupStatus | null }>(s.get('/api/schoolpay/dashboard'))).setup).toBeNull()
    expect((await s.send('POST', '/api/schoolpay/onboarding/finish')).status).toBe(200)
    expect(await s.me()).toMatchObject({ onboarding: false, ready: true })
    expect(await s.me(kasir.cookie)).toMatchObject({ ready: true })

    // Then the remaining-steps card shows until it is hidden.
    expect((await s.json<{ setup: SetupStatus | null }>(s.get('/api/schoolpay/dashboard'))).setup).toMatchObject({ done: true, hidden: false })
    expect((await s.send('POST', '/api/schoolpay/onboarding/hide', undefined, kasir.cookie)).status).toBe(403)
    expect((await s.send('POST', '/api/schoolpay/onboarding/hide')).status).toBe(200)
    expect((await s.json<{ setup: SetupStatus | null }>(s.get('/api/schoolpay/dashboard'))).setup).toBeNull()
  })

  it('marks a school that had data before as done, and one with payments as hidden', async () => {
    const statements = migrations.find(m => m.name === 'schoolpay_0004_onboarding')!.sql.split(';').filter(line => line.includes('INSERT'))
    const backfill = () => withSql(sql => { sql.exec('DELETE FROM schoolpay_state'); for (const statement of statements) sql.exec(statement) })
    await world()
    await backfill()
    expect(await count('SELECT count(*) AS n FROM schoolpay_state')).toBe(0)
    await withSql(sql => sql.exec("INSERT INTO schoolpay_academic_years (name, start_year, active) VALUES ('2026/2027', 2026, 1)"))
    await backfill()
    expect(await withSql(sql => sql.exec<{ key: string }>('SELECT key FROM schoolpay_state').toArray().map(row => row.key))).toEqual(['onboarding'])
  })
})

describe('sample data', () => {
  it('needs the password and an empty school, marks everything, and leaves the profile alone', async () => {
    const s = await setup()
    expect((await s.send('POST', '/api/schoolpay/onboarding/demo', { password: 'salah-sekali-12345' })).status).toBe(400)
    const kasir = await s.member('kasirlama', true)
    expect((await s.send('POST', '/api/schoolpay/onboarding/demo', { password: PASSWORD }, kasir.cookie)).status).toBe(403)
    await s.demo()

    expect(await count('SELECT count(*) AS n FROM schoolpay_academic_years')).toBe(2)
    expect(await count('SELECT count(*) AS n FROM schoolpay_transactions')).toBeGreaterThan(0)
    expect(await count('SELECT count(*) AS n FROM schoolpay_guardians')).toBe(2)
    const me = await s.me()
    expect(me).toMatchObject({ demo: 'ready', onboarding: false, ready: true, school: { schoolName: 'Nama Sekolah', demo: true } })
    expect(await s.me(kasir.cookie)).toMatchObject({ demo: 'ready' })
    const receiptId = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM schoolpay_transactions LIMIT 1').one().id)
    expect(await s.json<Receipt>(s.get(`/api/schoolpay/payments/${receiptId}`))).toMatchObject({ demo: true })
    // Once there is sample data, it cannot be made again on top.
    expect((await s.send('POST', '/api/schoolpay/onboarding/demo', { password: PASSWORD })).status).toBe(409)
  }, 120_000)

  it('writes the seed in batches through the usual rules, for the bendahara only', async () => {
    const s = await setup()
    const kasir = await s.member('kasir1', true)
    const year = await s.json<{ id: number }>(s.send('POST', '/api/schoolpay/years', { startYear: 2026 }))
    const klass = await s.json<{ id: number }>(s.send('POST', `/api/schoolpay/classes?tahun=${year.id}`, { name: '7A', grade: 7 }))
    const student = await s.json<{ id: number }>(s.send('POST', '/api/schoolpay/students', { nis: '1', name: 'Rina', classId: klass.id, guardianPhone: '0812 3456 7890' }))
    const cash = (await s.json<{ items: PaymentMethod[] }>(s.get('/api/schoolpay/methods'))).items.find(m => m.kind === 'cash')!
    const deposit = { savings: { studentId: student.id, type: 'deposit', amount: 10000, methodId: cash.id } }
    const batch = (ops: unknown[], cookie?: string) => s.send('POST', '/api/schoolpay/onboarding/demo-batch', { ops }, cookie)

    expect((await batch([deposit], kasir.cookie)).status).toBe(403)
    expect((await batch(Array(251).fill(deposit))).status).toBe(400)
    expect(await (await batch([deposit, deposit])).json()).toEqual({ done: 2 })
    // A withdrawal beyond the balance stops the batch at its step, after the ones before it.
    const failed = await batch([deposit, { savings: { ...deposit.savings, type: 'withdrawal', amount: 99999 } }, deposit])
    expect(failed.status).toBe(409)
    expect((await failed.json<{ error: string }>()).error).toMatch(/^Langkah 2: /)
    expect(await count('SELECT count(*) AS n FROM schoolpay_savings')).toBe(3)
  })
})

describe('reset', () => {
  it('asks for the password and RESET, and is gone once real money has moved', async () => {
    const s = await setup()
    await s.send('POST', '/api/schoolpay/years', { startYear: 2026 })
    const kasir = await s.member('kasir1', true)
    expect((await s.reset({ password: PASSWORD, confirm: 'reset' })).status).toBe(400)
    expect((await s.reset({ password: 'salah-sekali-12345', confirm: 'RESET' })).status).toBe(400)
    expect((await s.send('POST', '/api/schoolpay/onboarding/reset', { password: PASSWORD, confirm: 'RESET' }, kasir.cookie)).status).toBe(403)
    // Real data without money: allowed.
    expect((await s.facts()).resettable).toBe(true)
    expect((await s.reset()).status).toBe(200)
    expect(await count('SELECT count(*) AS n FROM schoolpay_academic_years')).toBe(0)

    // A savings deposit is real money: no reset any more.
    const year = await s.json<{ id: number }>(s.send('POST', '/api/schoolpay/years', { startYear: 2026 }))
    const klass = await s.json<{ id: number }>(s.send('POST', `/api/schoolpay/classes?tahun=${year.id}`, { name: '7A', grade: 7 }))
    const student = await s.json<{ id: number }>(s.send('POST', '/api/schoolpay/students', { nis: '1', name: 'Rina', classId: klass.id, guardianPhone: '0812 3456 7890' }))
    const cash = (await s.json<{ items: PaymentMethod[] }>(s.get('/api/schoolpay/methods'))).items.find(m => m.kind === 'cash')!
    expect((await s.send('POST', '/api/schoolpay/savings', { studentId: student.id, type: 'deposit', amount: 10000, methodId: cash.id })).status).toBe(201)
    expect((await s.facts()).resettable).toBe(false)
    expect((await s.reset()).status).toBe(409)
  })

  it('wipes sample data, its accounts and proof files, keeps earlier cashiers and the profile, and starts over', async () => {
    const s = await setup()
    await s.send('PUT', '/api/admin/settings/schoolpay', { changes: { 'schoolpay.schoolName': 'SMP Harapan' } })
    const before = await s.member('kasirlama', true)
    await s.demo()
    const proof = `proof/reset-test-${crypto.randomUUID()}`
    await env.PRIVATE_FILES.put(proof, new Uint8Array([1, 2, 3]))
    await withSql(sql => sql.exec(`INSERT INTO schoolpay_payment_requests (student_id, method_id, total, proof_key, proof_type, proof_size)
      SELECT (SELECT min(id) FROM schoolpay_students), (SELECT min(id) FROM schoolpay_methods), 1000, ?, 'image/jpeg', 3`, proof))
    const kasir1 = await userIdOf('kasir1')
    expect(kasir1).toBeGreaterThan(0)

    expect((await s.reset()).status).toBe(200)
    for (const table of ['academic_years', 'students', 'invoices', 'transactions', 'savings', 'scholarships', 'payment_requests', 'guardians', 'counters', 'scholarship_categories', 'state'])
      expect(await count(`SELECT count(*) AS n FROM schoolpay_${table}`)).toBe(0)
    expect(await count("SELECT count(*) AS n FROM schoolpay_methods WHERE name IN ('Tunai', 'Tabungan', 'Pemindahan')")).toBe(3)
    expect(await count('SELECT count(*) AS n FROM schoolpay_methods')).toBe(3)
    expect(await withSql(sql => sql.exec<{ action: string }>('SELECT action FROM schoolpay_audit').toArray().map(row => row.action))).toEqual(['data.reset'])
    // The demo cashier and guardian accounts are gone; the bendahara and the earlier cashier stay.
    expect(await count(`SELECT count(*) AS n FROM users WHERE id = ${kasir1}`)).toBe(0)
    expect(await count("SELECT count(*) AS n FROM users WHERE username = '6281200000001'")).toBe(0)
    expect(await count(`SELECT count(*) AS n FROM schoolpay_staff WHERE user_id = ${before.id}`)).toBe(1)
    expect(await env.PRIVATE_FILES.head(proof)).toBeNull()
    expect(await s.me()).toMatchObject({ onboarding: true, demo: null, ready: false, school: { schoolName: 'SMP Harapan', demo: false } })
    // The audit log is append-only again.
    await expect(withSql(sql => sql.exec('DELETE FROM schoolpay_audit'))).rejects.toThrow(/append-only/)
  }, 120_000)

  it('limits wrong password attempts per session across sample data and reset, keeps counts on refusal, and never locks out a right password', async () => {
    const s = await setup()
    const demo = (password: string, cookie = s.admin) => s.send('POST', '/api/schoolpay/onboarding/demo', { password }, cookie)
    const reset = (body: unknown, cookie = s.admin) => s.send('POST', '/api/schoolpay/onboarding/reset', body, cookie)
    const loginAgain = async () => cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'owner', password: PASSWORD } }))

    // Empty password returns 400 with field error and does not count as an attempt.
    const missing = await demo('')
    expect(missing.status).toBe(400)
    expect((await missing.json<{ errors?: { password?: string } }>()).errors?.password).toBeTruthy()

    // Five wrong attempts across demo and reset (including a reset refused for wrong confirm word) lock that session.
    for (let i = 0; i < 3; i++) {
      const r = await demo('salah-sekali-12345')
      expect(r.status).toBe(400)
      expect((await r.json<{ errors?: { password?: string } }>()).errors?.password).toBeTruthy()
    }
    for (let i = 0; i < 2; i++) {
      const r = await reset({ password: 'salah-sekali-12345', confirm: 'reset' })
      expect(r.status).toBe(400)
      expect((await r.json<{ errors?: { password?: string } }>()).errors?.password).toBeTruthy()
    }
    const blockedDemo = await demo(PASSWORD)
    expect(blockedDemo.status).toBe(429)
    expect((await blockedDemo.json<{ error: string }>()).error).toMatch(/Terlalu banyak percobaan/)
    const blockedReset = await reset({ password: PASSWORD, confirm: 'RESET' })
    expect(blockedReset.status).toBe(429)

    // A new session starts fresh; 4 wrong attempts then a right password on a refused action clears the count.
    const second = await loginAgain()
    for (let i = 0; i < 4; i++) expect((await reset({ password: 'salah-sekali-12345', confirm: 'RESET' }, second)).status).toBe(400)
    expect((await reset({ password: PASSWORD, confirm: 'wrong-word' }, second)).status).toBe(400)
    expect((await demo('salah-sekali-12345', second)).status).toBe(400)

    // A right password on a non-empty school (refused 409) never locks out, while wrong ones still count.
    await s.send('POST', '/api/schoolpay/years', { startYear: 2026 })
    const third = await loginAgain()
    for (let i = 0; i < 6; i++) expect((await demo(PASSWORD, third)).status).toBe(409)
    for (let i = 0; i < 5; i++) expect((await demo('salah-sekali-12345', third)).status).toBe(400)
    expect((await demo(PASSWORD, third)).status).toBe(429)

    // A bendahara without a password (Google-only login) gets a clear 403 explanation, not "Kata sandi salah".
    const ownerId = await userIdOf('owner')
    await withSql(sql => sql.exec('UPDATE users SET password_hash = ? WHERE id = ?', NO_PASSWORD, ownerId))
    await withSql(sql => sql.exec('DELETE FROM auth_attempts'))
    const noPwDemo = await demo('apa-saja-123456', third)
    expect(noPwDemo.status).toBe(403)
    expect((await noPwDemo.json<{ error: string }>()).error).toBe(NO_OWN_PASSWORD)
    const noPwReset = await reset({ password: 'apa-saja-123456', confirm: 'RESET' }, third)
    expect(noPwReset.status).toBe(403)
    expect((await noPwReset.json<{ error: string }>()).error).toBe(NO_OWN_PASSWORD)
    expect(NO_OWN_PASSWORD).toMatch(/bendahara/i)
    expect(NO_OWN_PASSWORD).toMatch(/Pengguna/)
  })
})
