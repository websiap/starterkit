import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, ImportIssue } from './contract'
import { postEntries } from './posting'

const db = () => env.DB.get(env.DB.idFromName('main'))
let cookie: string

type Row = { code: string; name: string; type: string; parent?: string; description?: string }
const record = ({ code, name, type, parent = '', description = '' }: Row) => ({ code, name, type, parent, description })
async function preview(rows: Row[]) {
  const response = await call('/api/ledger/account-import/preview', { method: 'POST', cookie, body: { records: rows.map(record) } })
  expect(response.status).toBe(200)
  return (await response.json<{ issues: ImportIssue[] }>()).issues
}
async function commit(rows: Row[]) {
  const response = await call('/api/ledger/account-import/commit', { method: 'POST', cookie, body: { records: rows.map(record) } })
  return { status: response.status, body: await response.json<{ created?: number; issues?: ImportIssue[]; error?: string }>() }
}
const accounts = async () => (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-11-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
})

describe('accounts paste import', () => {
  it('adds accounts with parents in the paste or the chart, in any order, types in Indonesian or as keys', async () => {
    const before = (await accounts()).length
    const rows: Row[] = [
      { code: '6-50001', name: 'Bensin Motor', type: 'Beban', parent: '6-50000' },
      { code: '6-50000', name: 'Beban Kendaraan', type: 'expense', description: 'Semua kendaraan' },
      { code: '1-10001-1', name: 'Kas Laci', type: 'kas', parent: '1-10001' },
    ]
    expect(await preview(rows)).toEqual([])
    expect(await commit(rows)).toEqual({ status: 200, body: { created: 3 } })
    const list = await accounts()
    expect(list).toHaveLength(before + 3)
    const vehicle = list.find((a) => a.code === '6-50000')!
    expect(vehicle).toMatchObject({ type: 'expense', description: 'Semua kendaraan', parent_id: null })
    expect(list.find((a) => a.code === '6-50001')).toMatchObject({ type: 'expense', parent_id: vehicle.id })
    expect(list.find((a) => a.code === '1-10001-1')?.parent_id).toBe(list.find((a) => a.code === '1-10001')!.id)
  })

  it('reports each problem on its row and field', async () => {
    const issues = await preview([
      { code: '1-10001', name: 'Kas Lagi', type: 'cash' },
      { code: 'X 1', name: 'Spasi', type: 'cash' },
      { code: '6-1', name: '', type: 'expense' },
      { code: '6-2', name: 'Tipe Aneh', type: 'gaji' },
      { code: '6-3', name: 'Yatim', type: 'expense', parent: '9-99' },
      { code: '6-4', name: 'Salah Kelompok', type: 'expense', parent: '1-10001' },
      { code: '6-5', name: 'Diri Sendiri', type: 'expense', parent: '6-5' },
      { code: '6-6', name: 'A', type: 'expense', parent: '6-7' },
      { code: '6-7', name: 'B', type: 'expense', parent: '6-6' },
      { code: '6-8', name: 'Kembar', type: 'expense' },
      { code: '6-9', name: 'kembar', type: 'expense' },
    ])
    const at = (row: number) => issues.filter((issue) => issue.row === row).map((issue) => issue.field)
    expect(at(0)).toEqual(['code'])
    expect(at(1)).toEqual(['code'])
    expect(at(2)).toEqual(['name'])
    expect(at(3)).toEqual(['type'])
    expect(at(4)).toEqual(['parent'])
    expect(at(5)).toEqual(['parent'])
    expect(at(6)).toEqual(['parent'])
    expect(at(7)).toEqual(['parent'])
    expect(at(8)).toEqual(['parent'])
    expect(at(9)).toEqual([])
    expect(at(10)).toEqual(['name'])
  })

  it('refuses a parent from the chart that already has entries', async () => {
    const cash = (await accounts()).find((a) => a.code === '1-10001')!
    const equity = (await accounts()).find((a) => a.system_key === 'opening_equity')!
    await runInDurableObject(db(), (_, state) => postEntries(state.storage.sql, { type: 'journal', id: 1, date: '2026-11-02', currency: 'IDR', rate: '1' },
      [{ accountId: cash.id, debit: 10, credit: 0 }, { accountId: equity.id, debit: 0, credit: 10 }]))
    expect(await preview([{ code: '1-10001-1', name: 'Kas Laci', type: 'cash', parent: '1-10001' }])).toEqual([{ row: 0, field: 'parent', message: expect.stringMatching(/transaksi/) }])
  })

  it('AC-F1-07: 500 accounts commit all or none; a duplicate code in row 300 is reported there and nothing is added', async () => {
    const before = (await accounts()).length
    const rows: Row[] = Array.from({ length: 500 }, (_, i) => ({ code: `6-9${String(i).padStart(4, '0')}`, name: `Beban ${i}`, type: 'Beban' }))
    const broken = rows.map((row, i) => i === 299 ? { ...row, code: rows[10]!.code } : row)
    expect(await preview(broken)).toEqual([{ row: 299, field: 'code', message: expect.stringMatching(/dobel/) }])
    const refused = await commit(broken)
    expect(refused.status).toBe(400)
    expect(refused.body.issues).toHaveLength(1)
    expect((await accounts()).length).toBe(before)

    expect(await commit(rows)).toEqual({ status: 200, body: { created: 500 } })
    expect((await accounts()).length).toBe(before + 500)
  })

  it('refuses a body that is not a list of records, or too many rows', async () => {
    expect((await call('/api/ledger/account-import/preview', { method: 'POST', cookie, body: { records: 'x' } })).status).toBe(400)
    const many = Array.from({ length: 1001 }, (_, i) => record({ code: `9-${i}`, name: `A${i}`, type: 'expense' }))
    expect((await call('/api/ledger/account-import/commit', { method: 'POST', cookie, body: { records: many } })).status).toBe(400)
  })
})
