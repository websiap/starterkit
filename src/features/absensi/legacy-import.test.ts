import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import bcrypt from 'bcryptjs'
import { describe, expect, it } from 'vitest'
import { isFailure } from '@/features/common/contract'
import type { ImportBatch, ImportResult } from '@/features/legacy/contract'
import { importBatch } from '@/features/legacy/server'
import { buildPlan, parseDump } from '../../../scripts/zaduna'
import { bootstrapAdmin, call, cookieOf } from './test-helpers'

const hash = (password: string) => bcrypt.hashSync(password, 4).replace(/^\$2[ab]\$/, '$2y$')
const ALICE = hash('abc123')
const ADMIN = hash('adminpass')

/** A small dump in the shape phpMyAdmin writes: backticks, escaped quotes, NULLs, several INSERTs per table. */
const DUMP = `
-- phpMyAdmin SQL Dump
INSERT INTO \`tb_shift\` (\`shift_id\`, \`kategori\`, \`nama_shift\`, \`time_in\`, \`time_out\`, \`sabtu_in\`, \`sabtu_out\`, \`lok\`) VALUES
(16, 'Shift', 'Pagi', '07:45:00', '16:15:00', '07:00:00', '11:30:00', 'Ivorie'),
(22, 'Shift', 'Longshift', '20:00:00', '04:00:00', '18:00:00', '22:00:00', 'Ivorie');
INSERT INTO \`tb_lokasi\` (\`id\`, \`lokasi\`, \`alamat\`, \`latitude\`, \`longitude\`, \`radius\`, \`aktif\`) VALUES
(5, 'Ivorie', 'Ngadirejo, Kartasura \\'Pusat\\'', -7.5624780, 110.7538800, 100, 'ON'),
(6, 'Kecil', NULL, -7.4, 110.6, 3, '');
INSERT INTO \`tb_libur\` (\`id\`, \`tgl\`, \`ket\`, \`sttus\`) VALUES
(2, '2023-08-09', 'Libur nasional', 'Libur'),
(3, '2023-08-10', 'Bukan libur', 'Kerja');
INSERT INTO \`tb_user\` (\`kduser\`, \`username\`, \`nama_user\`, \`password\`, \`level\`, \`lok\`, \`shf\`, \`jabatan\`) VALUES
(82, 'IVO-01', 'Alice O''Neil', '${ALICE}', 'user', 'Ivorie', 'Shift', 'SPV'),
(83, 'IVO-02', 'Bob', 'not-a-hash', 'user', 'Ivorie', 'Shift', NULL);
INSERT INTO \`tb_admin\` (\`kduser\`, \`username\`, \`nama_user\`, \`password\`, \`level\`) VALUES
(30, 'admin2', 'Administrator', '${ADMIN}', 'Admin');
INSERT INTO \`tb_absensi\` (\`id\`, \`uname\`, \`tglabsen\`, \`shift\`, \`jammasuk\`, \`jampulang\`, \`flag_masuk\`, \`time_in\`, \`foto_in\`, \`lat_in\`, \`long_in\`, \`flag_pulang\`, \`time_out\`, \`foto_out\`, \`lat_out\`, \`long_out\`) VALUES
(1, 'IVO-01', '2023-08-07', 'Pagi', '07:45:00', '16:15:00', 1, '07:50:00', 'a.png', -7.5624768, 110.7538780, 1, '16:00:00', 'b.png', -7.5624775, 110.7538812),
(2, 'IVO-01', '2023-08-08', 'Pagi', '07:45:00', '16:15:00', 1, '07:30:00', 'a.png', 0.0000000, 0.0000000, 0, '00:00:00', '', 0.0000000, 0.0000000),
(3, 'IVO-01', '2023-08-09', 'Pagi', '07:45:00', '16:15:00', 1, '09:00:00', '', -7.5, 110.7, 1, '13:30:00', '', -7.5, 110.7),
(4, 'IVO-01', '2023-08-11', 'Longshift', '20:00:00', '04:00:00', 1, '20:05:00', '', -7.5, 110.7, 1, '04:30:00', '', -7.5, 110.7),
(5, 'IVO-01', '2023-08-11', 'Longshift', '20:00:00', '04:00:00', 1, '20:10:00', '', -7.5, 110.7, 0, '00:00:00', '', 0, 0),
(6, 'IVO-01', '2023-08-13', 'Pagi', '07:45:00', '16:15:00', 1, '08:00:00', '', -7.5, 110.7, 1, '12:00:00', '', -7.5, 110.7),
(7, 'zad-03', '2023-08-07', 'Pagi', '07:45:00', '16:15:00', 1, '07:45:00', '', -7.5, 110.7, 1, '16:15:00', '', -7.5, 110.7),
(8, 'IVO-01', '2999-01-01', 'Pagi', '07:45:00', '16:15:00', 1, '00:00:00', '', 0, 0, 0, '00:00:00', '', 0, 0);
INSERT INTO \`tb_simks\` (\`id\`, \`uname\`, \`tglabsen\`, \`intruksi\`, \`lemburan\`, \`time_in\`, \`foto_in\`, \`lat_in\`, \`long_in\`, \`time_out\`, \`foto_out\`, \`long_out\`, \`lat_out\`) VALUES
(38, 'IVO-01', '2023-08-13', 'Mas hafid', 'Iya', '18:00:00', 'x.png', -7.5, 110.7, '20:30:00', 'y.png', 110.7, -7.5);
`

const SIXTEEN = '2023-08-07T00:50:00.000Z' // 07:50 WIB

describe('dump parser', () => {
  it('reads quoted strings, escapes, NULLs, numbers, and several statements', () => {
    const dump = parseDump(DUMP)
    expect(dump.tb_shift).toHaveLength(2)
    expect(dump.tb_lokasi![0]).toMatchObject({ lokasi: 'Ivorie', alamat: "Ngadirejo, Kartasura 'Pusat'", latitude: -7.562478, radius: 100 })
    expect(dump.tb_lokasi![1]).toMatchObject({ alamat: null })
    expect(dump.tb_user![0]!.nama_user).toBe("Alice O'Neil")
    expect(dump.tb_user![1]!.jabatan).toBeNull()
    expect(dump.tb_absensi).toHaveLength(8)
    expect(dump.tb_simks![0]).toMatchObject({ intruksi: 'Mas hafid', long_out: 110.7, lat_out: -7.5 })
  })
})

describe('plan', () => {
  const plan = buildPlan(parseDump(DUMP), { until: '2026-11-08' })
  const batch = <K extends ImportBatch['kind']>(kind: K) => plan.batches.find((b) => b.kind === kind) as Extract<ImportBatch, { kind: K }>

  it('keeps shifts, locations (radius clamped), and only real holidays', () => {
    expect(batch('master')).toEqual({
      kind: 'master',
      shifts: [{ name: 'Pagi', start_time: '07:45', end_time: '16:15' }, { name: 'Longshift', start_time: '20:00', end_time: '04:00' }],
      locations: [{ name: 'Ivorie', latitude: -7.562478, longitude: 110.75388, radius_m: 100 }, { name: 'Kecil', latitude: -7.4, longitude: 110.6, radius_m: 10 }],
      holidays: [{ date: '2023-08-09', name: 'Libur nasional' }],
    })
    expect(plan.report.join('\n')).toMatch(/Kecil diubah dari 3 menjadi 10/)
  })

  it('imports accounts with lowercase usernames, skips bad hashes, and keeps former employees as inactive accounts', () => {
    const users = batch('users').users
    expect(users.map((u) => [u.username, u.role, u.active])).toEqual([['ivo-01', 'member', true], ['admin2', 'admin', true], ['zad-03', 'member', false]])
    expect(users[0]).toMatchObject({ name: "Alice O'Neil", position: 'SPV', shift: 'Pagi', locations: ['Ivorie'] })
    expect(users[2]).toMatchObject({ password_hash: null, shift: 'Pagi' })
    expect(plan.report.join('\n')).toMatch(/"IVO-02"/)
  })

  it('converts times to UTC, handles days off, overnight stays, duplicates, and the future', () => {
    const rows = batch('attendance').rows
    const byDate = (user: string, date: string) => rows.find((r) => r.username === user && r.date === date)!
    expect(byDate('ivo-01', '2023-08-07')).toMatchObject({ check_in_at: SIXTEEN, check_out_at: '2023-08-07T09:00:00.000Z', late: false, late_min: 5, early_min: 15, overtime_min: 0, location: 'Ivorie', shift_start: '07:45', shift_end: '16:15' })
    // No check-out and no GPS fix: both stay empty.
    expect(byDate('ivo-01', '2023-08-08')).toMatchObject({ check_out_at: null, check_in_lat: null, check_in_lng: null, check_out_lat: null, overtime_min: 0 })
    // A listed holiday: never late, the whole stay is overtime.
    expect(byDate('ivo-01', '2023-08-09')).toMatchObject({ late: false, late_min: 0, early_min: 0, overtime_min: 270 })
    // 20:05 → 04:30 next morning on a 20:00–04:00 shift; the second row for the day has no check-out, so the first one is kept.
    expect(byDate('ivo-01', '2023-08-11')).toMatchObject({ check_in_at: '2023-08-11T13:05:00.000Z', check_out_at: '2023-08-11T21:30:00.000Z', late_min: 5, overtime_min: 30 })
    // 2023-08-13 is a Sunday.
    expect(byDate('ivo-01', '2023-08-13')).toMatchObject({ late: false, overtime_min: 240 })
    expect(byDate('zad-03', '2023-08-07')).toMatchObject({ late: false, late_min: 0, early_min: 0, overtime_min: 0 })
    expect(rows).toHaveLength(6)
    expect(plan.report.join('\n')).toMatch(/1 baris absensi bertanggal setelah 2026-11-08/)
    expect(plan.report.join('\n')).toMatch(/1 baris absensi kembar/)
  })

  it('carries the incidental overtime across, with the old "lemburan" as detail', () => {
    expect(batch('overtime').rows).toEqual([{
      username: 'ivo-01', date: '2023-08-13', instruction: 'Mas hafid', detail: 'Iya',
      start_at: '2023-08-13T11:00:00.000Z', start_lat: -7.5, start_lng: 110.7, end_at: '2023-08-13T13:30:00.000Z', end_lat: -7.5, end_lng: 110.7,
    }])
  })
})

describe('import into the app', () => {
  const run = <T>(fn: (storage: DurableObjectStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))
  const send = async (batches: ImportBatch[]) => {
    const results: ImportResult[] = []
    for (const batch of batches) {
      const result = await run((storage) => importBatch(storage, batch))
      expect(isFailure(result)).toBe(false)
      results.push(result as ImportResult)
    }
    return results
  }
  const count = (table: string) => run((storage) => storage.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n)
  const plan = () => buildPlan(parseDump(DUMP), { until: '2026-11-08' })

  it('creates everything, lets the old passwords log in, and can run twice without duplicating', async () => {
    await bootstrapAdmin()
    const first = await send(plan().batches)
    expect(first.map((r) => [r.kind, r.created, r.skipped])).toEqual([['master', 5, 0], ['users', 3, 0], ['attendance', 6, 0], ['overtime', 1, 0]])
    expect([await count('shifts'), await count('locations'), await count('holidays'), await count('employees'), await count('attendance'), await count('incidental_work')]).toEqual([2, 2, 1, 2, 6, 1])
    expect(await run((storage) => storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM employee_locations').one().n)).toBe(1)

    const second = await send(plan().batches)
    expect(await count("attendance WHERE shift_start = '07:45' AND shift_end = '16:15'")).toBeGreaterThan(0) // the hours each row was recorded under
    expect(second.map((r) => [r.kind, r.created])).toEqual([['master', 0], ['users', 0], ['attendance', 0], ['overtime', 0]])
    expect([await count('users'), await count('attendance'), await count('incidental_work')]).toEqual([4, 6, 1])

    // The old password works (as a short one), the account must pick a new one, and the former employee cannot log in at all.
    const login = (username: string, password: string) => call('/api/auth/login', { method: 'POST', body: { username, password } })
    expect((await login('IVO-01', 'wrong')).status).toBe(401)
    const response = await login('IVO-01', 'abc123')
    expect(response.status).toBe(200)
    const cookie = cookieOf(response)
    expect((await call('/api/attendance/today', { cookie })).status).toBe(403) // must change the password first
    expect((await call('/api/auth/password', { method: 'POST', cookie, body: { currentPassword: 'abc123', newPassword: 'Something-long-enough-1' } })).status).toBe(200)
    expect((await login('zad-03', 'anything')).status).toBe(401)
    expect((await login('admin2', 'adminpass')).status).toBe(200)

    // Imported history is visible to its owner and carries the stored minutes.
    const own = cookieOf(await login('ivo-01', 'Something-long-enough-1'))
    const history = await (await call('/api/attendance?size=100', { cookie: own })).json<{ items: { date: string; late_min: number; overtime_min: number }[]; total: number }>()
    expect(history.total).toBe(5)
    expect(history.items.find((row) => row.date === '2023-08-11')).toMatchObject({ late_min: 5, overtime_min: 30 })
    const overtime = await (await call('/api/overtime', { cookie: own })).json<{ items: { instruction: string; start_photo: boolean }[] }>()
    expect(overtime.items).toMatchObject([{ instruction: 'Mas hafid', start_photo: false }])
  })

  it('skips bad rows and reports them instead of failing the batch', async () => {
    await send([{ kind: 'master', shifts: [], locations: [], holidays: [] }, plan().batches[1]!])
    const [result] = await send([{ kind: 'attendance', rows: [
      { username: 'nobody', date: '2023-08-07', location: null, check_in_at: SIXTEEN, check_in_lat: null, check_in_lng: null, check_out_at: null, check_out_lat: null, check_out_lng: null, late: false, late_min: 0, early_min: 0, overtime_min: 0, shift_start: null, shift_end: null },
      { username: 'ivo-01', date: '2023-02-31', location: null, check_in_at: SIXTEEN, check_in_lat: null, check_in_lng: null, check_out_at: null, check_out_lat: null, check_out_lng: null, late: false, late_min: 0, early_min: 0, overtime_min: 0, shift_start: null, shift_end: null },
      { username: 'ivo-01', date: '2023-08-07', location: null, check_in_at: SIXTEEN, check_in_lat: 200, check_in_lng: null, check_out_at: null, check_out_lat: null, check_out_lng: null, late: false, late_min: 0, early_min: 0, overtime_min: 0, shift_start: null, shift_end: null },
      { username: 'ivo-01', date: '2023-08-07', location: null, check_in_at: SIXTEEN, check_in_lat: null, check_in_lng: null, check_out_at: '2023-08-06T00:00:00.000Z', check_out_lat: null, check_out_lng: null, late: false, late_min: 0, early_min: 0, overtime_min: 0, shift_start: null, shift_end: null },
      { username: 'ivo-01', date: '2023-08-07', location: null, check_in_at: SIXTEEN, check_in_lat: null, check_in_lng: null, check_out_at: null, check_out_lat: null, check_out_lng: null, late: false, late_min: -1, early_min: 0, overtime_min: 0, shift_start: null, shift_end: null },
      { username: 'ivo-01', date: '2023-08-07', location: null, check_in_at: SIXTEEN, check_in_lat: null, check_in_lng: null, check_out_at: null, check_out_lat: null, check_out_lng: null, late: false, late_min: 0, early_min: 0, overtime_min: 0, shift_start: '07:45', shift_end: null },
    ] }])
    expect(result).toMatchObject({ created: 0, skipped: 6 })
    expect(result!.problems).toHaveLength(6)
    expect(await count('attendance')).toBe(0)
  })

  it('refuses a malformed batch and accounts that should not exist', async () => {
    for (const bad of [null, [], { kind: 'drop' }, { kind: 'attendance' }, { kind: 'attendance', rows: 'x' }, { kind: 'users', users: new Array(401).fill({}) }]) {
      expect(await run((storage) => importBatch(storage, bad))).toMatchObject({ status: 400 })
    }
    const [result] = await send([{ kind: 'users', users: [
      { username: 'Has Space', password_hash: ALICE, active: true, role: 'member', name: 'x', position: '', shift: null, locations: [] },
      { username: 'plain', password_hash: 'plaintext', active: true, role: 'member', name: 'x', position: '', shift: null, locations: [] },
      { username: 'ghost', password_hash: null, active: true, role: 'member', name: 'x', position: '', shift: null, locations: [] },
      { username: 'bigboss', password_hash: null, active: false, role: 'admin', name: 'x', position: '', shift: null, locations: [] },
    ] }])
    expect(result).toMatchObject({ created: 0, skipped: 4 })
    expect(await count('users')).toBe(0)
  })
})
