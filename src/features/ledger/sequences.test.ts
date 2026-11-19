import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, Journal } from './contract'
import { parseSequence, sequenceExample, type Sequence } from './sequences'

let cookie: string

async function send(path: string, method: string, body?: unknown, as = cookie) {
  const response = await call(path, { method, cookie: as, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<{ error?: string; field?: string; items?: Sequence[]; sequence?: Sequence; example?: string; journal?: Journal }>() }
}
const put = (docType: string, body: unknown, as = cookie) => send(`/api/admin/ledger/sequences/${docType}`, 'PUT', body, as)

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
})

describe('parseSequence', () => {
  it('reads prefix, next number, and padding', () => {
    expect(parseSequence({ prefix: ' INV/ ', nextNumber: 12, padding: 4 })).toEqual({ prefix: 'INV/', nextNumber: 12, padding: 4 })
    expect(parseSequence({ prefix: '', nextNumber: 1, padding: 1 })).toEqual({ prefix: '', nextNumber: 1, padding: 1 })
  })

  it('points at the field that is wrong', () => {
    expect(parseSequence({ prefix: 'ABCDEFGHIJK', nextNumber: 1, padding: 5 })).toMatchObject({ field: 'prefix' })
    expect(parseSequence({ prefix: 'A\nB', nextNumber: 1, padding: 5 })).toMatchObject({ field: 'prefix' })
    expect(parseSequence({ prefix: 'A', nextNumber: 0, padding: 5 })).toMatchObject({ field: 'nextNumber' })
    expect(parseSequence({ prefix: 'A', nextNumber: 1.5, padding: 5 })).toMatchObject({ field: 'nextNumber' })
    expect(parseSequence({ prefix: 'A', nextNumber: 3_000_000_000, padding: 5 })).toMatchObject({ field: 'nextNumber' })
    expect(parseSequence({ prefix: 'A', nextNumber: 1, padding: 0 })).toMatchObject({ field: 'padding' })
    expect(parseSequence({ prefix: 'A', nextNumber: 1, padding: 11 })).toMatchObject({ field: 'padding' })
    expect(parseSequence(null)).toMatchObject({ error: 'Data tidak valid.' })
  })

  it('shows the number a sequence hands out next', () => {
    expect(sequenceExample({ prefix: 'INV-', nextNumber: 7, padding: 5 })).toBe('INV-00007')
    expect(sequenceExample({ prefix: '', nextNumber: 1234567, padding: 3 })).toBe('1234567')
  })
})

describe('sequences API', () => {
  it('lists the journal sequence with its label', async () => {
    const { status, body } = await send('/api/admin/ledger/sequences', 'GET')
    expect(status).toBe(200)
    expect(body.items).toContainEqual({ docType: 'journal', label: 'Jurnal umum', prefix: 'JU-', nextNumber: 1, padding: 5 })
  })

  it('is for admins only', async () => {
    const member = await accountSession(cookie, 'staf')
    expect((await send('/api/admin/ledger/sequences', 'GET', undefined, member)).status).toBe(403)
    expect((await put('journal', { prefix: 'X-', nextNumber: 1, padding: 3 }, member)).status).toBe(403)
  })

  it('changes a sequence and answers with the next number', async () => {
    const changed = await put('journal', { prefix: 'JRN/', nextNumber: 41, padding: 3 })
    expect(changed).toMatchObject({ status: 200, body: { example: 'JRN/041', sequence: { docType: 'journal', prefix: 'JRN/', nextNumber: 41, padding: 3 } } })
    expect((await send('/api/admin/ledger/sequences', 'GET')).body.items).toContainEqual(expect.objectContaining({ docType: 'journal', prefix: 'JRN/' }))
  })

  it('refuses a bad value (400, with the field) and an unknown type (404)', async () => {
    expect(await put('journal', { prefix: 'JU-', nextNumber: 0, padding: 5 })).toMatchObject({ status: 400, body: { field: 'nextNumber' } })
    expect(await put('journal', { prefix: 'JU-', nextNumber: 1, padding: 11 })).toMatchObject({ status: 400, body: { field: 'padding' } })
    expect(await put('nothing', { prefix: 'X-', nextNumber: 1, padding: 3 })).toMatchObject({ status: 404 })
    expect((await send('/api/admin/ledger/sequences', 'GET')).body.items).toContainEqual(expect.objectContaining({ docType: 'journal', prefix: 'JU-', nextNumber: 1 }))
  })

  it('is what the next journal is numbered with, skipping numbers already taken', async () => {
    const list = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
    const lines = [{ accountId: list.find((a) => a.type === 'cash')!.id, debit: 100, credit: 0 }, { accountId: list.find((a) => a.system_key === 'opening_equity')!.id, debit: 0, credit: 100 }]
    const save = (number = '') => send('/api/ledger/journals', 'POST', { number, date: '2026-02-01', status: 'posted', lines })
    await put('journal', { prefix: 'JRN/', nextNumber: 41, padding: 3 })
    expect((await save()).body.journal?.number).toBe('JRN/041')
    expect((await save('JRN/042')).body.journal?.number).toBe('JRN/042')
    expect((await save()).body.journal?.number).toBe('JRN/043')
    await put('journal', { prefix: 'JRN/', nextNumber: 41, padding: 3 })
    expect((await save()).body.journal?.number).toBe('JRN/044')
    expect((await save('JRN/041')).body).toMatchObject({ field: 'number' })
  })
})
