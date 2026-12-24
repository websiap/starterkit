import { describe, expect, it } from 'vitest'
import type { FeeItem, Program, ProgramList } from './contract'
import { api, insertTeacher, json, newBranch, newStaff, userIdOf, withSql, type Api } from './test-support'
import { priceFor } from './programs'

const URL = '/api/bimbel/programs'
const list = async (a: Api, query = '', cookie = a.admin) => json<ProgramList>(await a.get(`${URL}${query}`, cookie))
const item = async (a: Api, id: number) => (await list(a)).items.flatMap((program): FeeItem[] => program.items).find(row => row.id === id)!
const created = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBe(201)
  return (await response.json<{ id: number }>()).id
}
const monthly = { name: 'SPP', category: 'SPP', planType: 'recurring', params: { interval: 1, dueDay: 10 }, amount: 200000 }

/** An active enrollment whose fee copied `amount`, for the locks. */
const enrolled = (itemId: number, amount: number, branchId: number) => withSql((sql) => {
  const student = sql.exec<{ id: number }>("INSERT INTO bimbel_students (branch_id, name, birth_date, parent_name, parent_phone, grade, registered_on) VALUES (?, 'Budi', '2015-01-01', 'Ibu', '6281234567890', 3, '2026-01-01') RETURNING id", branchId).one().id
  const { program_id } = sql.exec<{ program_id: number }>('SELECT program_id FROM bimbel_fee_items WHERE id = ?', itemId).one()
  const enrollment = sql.exec<{ id: number }>("INSERT INTO bimbel_enrollments (student_id, program_id, branch_id, start_on) VALUES (?, ?, ?, '2026-01-01') RETURNING id", student, program_id, branchId).one().id
  sql.exec("INSERT INTO bimbel_enrollment_fees (enrollment_id, fee_item_id, amount, plan_type, params) SELECT ?, id, ?, plan_type, params FROM bimbel_fee_items WHERE id = ?", enrollment, amount, itemId)
})

describe('programs, fee items and prices', () => {
  it('TC-27: only the central admin changes them; a branch admin reads the active ones of the own branch; a teacher gets 403', async () => {
    const a = await api()
    const [own, other] = [await newBranch(a, 'SBY'), await newBranch(a, 'MLG')]
    const staff = await newStaff(a, 'admin-sby', own)
    const teacher = await a.member('guru')
    const teacherId = await insertTeacher('Bu Sari', ['SD'], [own])
    const guruId = await userIdOf('guru')
    await withSql(sql => { sql.exec('UPDATE bimbel_teachers SET user_id = ? WHERE id = ?', guruId, teacherId) })
    const mine = await created(await a.post(URL, { name: 'Intensif', branchId: own }))
    const theirs = await created(await a.post(URL, { name: 'Privat', branchId: other }))
    const closed = await created(await a.post(URL, { name: 'Lama', branchId: own, active: false }))
    const fee = await created(await a.post(`${URL}/${mine}/items`, monthly))
    const price = (await item(a, fee)).prices[0]!.id

    expect((await list(a)).items.map(row => row.id).sort()).toEqual([1, mine, theirs, closed])
    const seen = await list(a, '', staff)
    expect(seen.items.map(row => row.id)).toEqual([1, mine])
    expect(seen.unpriced).toEqual([])
    expect((await a.get(`${URL}?cabang=${other}`, staff)).status).toBe(404)
    expect((await a.get(URL, teacher.cookie)).status).toBe(403)
    for (const cookie of [staff, teacher.cookie]) {
      for (const response of [
        await a.post(URL, { name: 'X' }, cookie), await a.put(`${URL}/${mine}`, { name: 'X' }, cookie), await a.post(`${URL}/${mine}/items`, monthly, cookie), await a.put(`/api/bimbel/fee-items/${fee}`, monthly, cookie),
        await a.post(`/api/bimbel/fee-items/${fee}/prices`, {}, cookie), await a.put(`/api/bimbel/fee-prices/${price}`, {}, cookie), await a.del(`/api/bimbel/fee-prices/${price}`, cookie),
      ]) expect(response.status).toBe(403)
    }
  })

  it('creates, renames and deactivates a program; names are unique', async () => {
    const a = await api()
    const id = await created(await a.post(URL, { name: ' Intensif UTBK ' }))
    expect(await json(await a.post(URL, { name: 'intensif utbk' }))).toEqual({ error: 'Nama program sudah dipakai.' })
    expect((await a.post(URL, { name: '' })).status).toBe(400)
    expect(await json(await a.post(URL, { name: 'Baru', branchId: 99 }))).toEqual({ error: 'Cabang tidak ditemukan.' })
    expect((await a.put(`${URL}/${id}`, { name: 'UTBK', active: false })).status).toBe(200)
    expect((await a.put(`${URL}/99`, { name: 'X' })).status).toBe(404)
    expect((await list(a)).items.find(row => row.id === id)).toMatchObject<Partial<Program>>({ name: 'UTBK', active: false, branchId: null, students: 0, items: [] })
    expect(await withSql(sql => sql.exec("SELECT action FROM bimbel_audit WHERE action LIKE 'Program %' ORDER BY id").toArray().map(row => row.action))).toEqual(['Program dibuat', 'Program dinonaktifkan'])
  })

  it('checks a plan and its first price; the DP must be smaller than the total', async () => {
    const a = await api()
    const path = `${URL}/1/items`
    const plan = (planType: string, params: object, amount: unknown = 1000000) => a.post(path, { name: 'Paket', category: 'Paket', planType, params, amount })
    for (const [response, error] of [
      [await plan('langganan', {}), 'Pilih jenis tagihan.'],
      [await plan('recurring', { interval: 2 }), 'Jarak tagihan harus 1, 3, 6, atau 12 bulan.'],
      [await plan('recurring', { dueDay: 32 }), 'Tanggal jatuh tempo harus 1 sampai 31.'],
      [await plan('installment', { count: 0 }), 'Jumlah cicilan harus 1 sampai 60.'],
      [await plan('installment', { count: 3, dp: 1000000 }), 'DP harus lebih kecil dari harga total.'],
      [await plan('one_time', {}, -1), 'Harga harus Rp 0 atau lebih.'],
    ] as const) {
      expect(response.status, error).toBe(400)
      expect(await json(response)).toMatchObject({ error })
    }
    const id = await created(await plan('installment', { count: 3, dp: 400000 }))
    const defaults = await json<{ today: string; rounding: number }>(await a.get('/api/bimbel/defaults'))
    expect(await item(a, id)).toMatchObject({ planType: 'installment', params: { dp: 400000, count: 3, interval: 1, dueDay: null }, required: true, used: false, prices: [{ gradeMin: 0, gradeMax: 12, amount: 1000000, validFrom: `${defaults.today.slice(0, 7)}-01`, used: false }] })
    expect(defaults.rounding).toBe(1000)
    expect((await a.post(`/api/bimbel/fee-items/${id}/prices`, { gradeMin: 1, gradeMax: 6, amount: 400000, validFrom: '2027-01-01' })).status).toBe(400)
    expect((await a.put(`/api/bimbel/fee-items/${id}`, { name: 'Paket', category: 'Paket', planType: 'installment', params: { count: 3, dp: 2000000 } })).status).toBe(400)
  })

  it('refuses overlapping grades of one start month, and reads the latest price that applies', async () => {
    const a = await api()
    const id = await created(await a.post(`${URL}/1/items`, { ...monthly, name: 'Modul', validFrom: '2026-01-01' }))
    const add = (gradeMin: number, gradeMax: number, amount: number, validFrom: string) => a.post(`/api/bimbel/fee-items/${id}/prices`, { gradeMin, gradeMax, amount, validFrom })
    const clash = await add(12, 12, 1, '2026-01-01')
    expect(clash.status).toBe(409)
    expect(await json(clash)).toEqual({ error: 'Rentang kelas tumpang tindih dengan harga lain.' })
    await created(await add(1, 6, 250000, '2026-07-01'))
    const upper = await created(await add(7, 9, 300000, '2026-07-01'))
    expect((await a.put(`/api/bimbel/fee-prices/${upper}`, { gradeMin: 6, gradeMax: 9, amount: 300000, validFrom: '2026-07-01' })).status).toBe(409)
    expect((await add(3, 1, 1, '2026-08-01')).status).toBe(400)
    expect((await add(1, 3, 1, '2026-08-02')).status).toBe(400)
    const prices = () => withSql(sql => [priceFor(sql, id, 3, '2025-12'), priceFor(sql, id, 3, '2026-06'), priceFor(sql, id, 3, '2026-07'), priceFor(sql, id, 8, '2026-07'), priceFor(sql, id, 12, '2026-07')])
    expect(await prices()).toEqual([null, 200000, 250000, 300000, 200000])
    expect((await a.del(`/api/bimbel/fee-prices/${upper}`)).status).toBe(200)
    expect(await prices()).toEqual([null, 200000, 250000, 200000, 200000])
  })

  it('locks the plan of a fee item in use and the price an enrollment copied, not the rest', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const id = await created(await a.post(`${URL}/1/items`, { ...monthly, name: 'Modul' }))
    const other = await created(await a.post(`/api/bimbel/fee-items/${id}/prices`, { gradeMin: 1, gradeMax: 6, amount: 250000, validFrom: '2030-01-01' }))
    await enrolled(id, 200000, branch)
    const now = await item(a, id)
    expect(now).toMatchObject({ used: true })
    expect(Object.fromEntries(now.prices.map(price => [price.amount, price.used]))).toEqual({ 200000: true, 250000: false })
    const taken = now.prices.find(price => price.used)!.id
    const change = await a.put(`/api/bimbel/fee-items/${id}`, { ...monthly, name: 'Modul', params: { interval: 3, dueDay: 10 } })
    expect(change.status).toBe(409)
    expect(await json(change)).toEqual({ error: 'Komponen ini sudah dipakai siswa. Buat komponen baru.' })
    expect((await a.put(`/api/bimbel/fee-items/${id}`, { ...monthly, name: 'Modul belajar', required: false, active: false })).status).toBe(200)
    const refused = await a.del(`/api/bimbel/fee-prices/${taken}`)
    expect(refused.status).toBe(409)
    expect(await json(refused)).toMatchObject({ error: expect.stringContaining('Harga ini sudah dipakai siswa.') })
    expect((await a.put(`/api/bimbel/fee-prices/${taken}`, { gradeMin: 0, gradeMax: 12, amount: 1, validFrom: '2026-01-01' })).status).toBe(409)
    expect((await a.put(`/api/bimbel/fee-prices/${other}`, { gradeMin: 1, gradeMax: 6, amount: 260000, validFrom: '2030-01-01' })).status).toBe(200)
  })
})
