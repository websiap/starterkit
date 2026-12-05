import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import { lineIsDue, lineState, monthLabel, type Arrears, type AuditRow, type CashierStudent, type Dashboard, type GeneratePreview, type Invoice, type PaymentType, type StudentInvoices, type TariffChangePreview } from './contract'
import { school, withSql } from './test-support'

/** School with types SPP (monthly 300k, grade 8: 350k) and Uang Gedung (once 1.5M) in 2026/2027, and three students. */
async function billing() {
  const s = await school()
  const spp = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'SPP', kind: 'monthly', amount: 300000, sort: 1, grades: [{ grade: 8, amount: 350000 }] }))
  const gedung = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'Uang Gedung', kind: 'once', amount: 1500000, sort: 2 }))
  const rina = await s.add('1001', 'Rina')
  const budi = await s.add('1002', 'Budi', s.c7b.id)
  const cici = await s.add('1003', 'Cici')
  const invoices = async (studentId: number) => (await s.json<StudentInvoices>(s.send('GET', `/api/schoolpay/students/${studentId}/invoices`))).invoices
  return { ...s, spp, gedung, rina, budi, cici, invoices }
}

describe('line state and labels', () => {
  it('follows SPEC 5.4', () => {
    expect([lineState(100, 0), lineState(100, 40), lineState(100, 100), lineState(0, 0), lineState(50, 80)]).toEqual(['belum', 'sebagian', 'lunas', 'lunas', 'lebih'])
    expect([monthLabel(7, 2026), monthLabel(1, 2026), monthLabel(null, 2026)]).toEqual(['Juli 2026', 'Januari 2027', 'Sekali bayar'])
    const due = (month: number | null, today: string) => lineIsDue({ month, yearName: '2026/2027' }, today)
    expect([due(12, '2026-12-01'), due(1, '2026-12-31'), due(1, '2027-01-01'), due(6, '2027-05-31'), due(null, '2026-07-01'), due(7, '2026-06-30')]).toEqual([true, false, true, false, true, false])
  })
})

describe('payment types', () => {
  it('keeps grade tariffs, locks the kind once invoiced, and deletes only an unused type', async () => {
    const b = await billing()
    expect(b.spp).toMatchObject({ kind: 'monthly', amount: 300000, grades: [{ grade: 8, amount: 350000 }], invoices: 0 })
    expect((await b.send('POST', `/api/schoolpay/types?tahun=${b.year.id}`, { name: 'spp', kind: 'once', amount: 1 })).status).toBe(400)
    expect((await b.send('POST', `/api/schoolpay/types?tahun=${b.year.id}`, { name: 'X', kind: 'once', amount: -1 })).status).toBe(400)
    await b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.gedung.id })
    expect((await b.send('PUT', `/api/schoolpay/types/${b.gedung.id}`, { name: 'Uang Gedung', kind: 'monthly', amount: 1 })).status).toBe(409)
    expect((await b.send('DELETE', `/api/schoolpay/types/${b.gedung.id}`)).status).toBe(409)
    expect((await b.send('DELETE', `/api/schoolpay/types/${b.spp.id}`)).status).toBe(200)
    const list = await b.json<{ items: PaymentType[] }>(b.send('GET', '/api/schoolpay/types'))
    expect(list.items.map(t => [t.name, t.invoices])).toEqual([['Uang Gedung', 3]])
  })

  it('copies only the chosen types of the previous year once, tariffs included', async () => {
    const b = await billing()
    const copy = (typeIds: unknown) => b.send('POST', `/api/schoolpay/types/copy?tahun=${b.next.id}`, { typeIds })
    expect((await copy([])).status).toBe(400)
    expect((await copy([b.spp.id, b.spp.id + 999])).status).toBe(400)
    expect((await b.send('POST', `/api/schoolpay/types/copy?tahun=${b.next.id}`)).status).toBe(400)
    expect(await b.json(copy([b.spp.id]))).toEqual({ copied: 1, skipped: 0 })
    expect(await b.json(copy([b.spp.id, b.gedung.id]))).toEqual({ copied: 1, skipped: 1 })
    const copied = await b.json<{ items: PaymentType[] }>(b.send('GET', `/api/schoolpay/types?tahun=${b.next.id}`))
    expect(copied.items.map(t => [t.name, t.amount, t.grades])).toEqual([['SPP', 300000, [{ grade: 8, amount: 350000 }]], ['Uang Gedung', 1500000, []]])
    expect((await b.send('POST', `/api/schoolpay/types/copy?tahun=${b.year.id}`, { typeIds: [b.spp.id] })).status).toBe(409)
  })

  it('copies types with new tariffs when given, others unchanged', async () => {
    const b = await billing()
    const copy = (body: unknown) => b.send('POST', `/api/schoolpay/types/copy?tahun=${b.next.id}`, body)
    expect((await copy({ typeIds: [b.spp.id], tariffs: [{ typeId: b.spp.id, amount: -1 }] })).status).toBe(400)
    expect((await copy({ typeIds: [b.spp.id], tariffs: [{ typeId: b.gedung.id, amount: 1 }] })).status).toBe(400)
    expect((await copy({ typeIds: [b.spp.id], tariffs: [{ typeId: b.spp.id, amount: 1, grades: [{ grade: 8, amount: 1 }, { grade: 8, amount: 2 }] }] })).status).toBe(400)
    expect(await b.json(copy({ typeIds: [b.spp.id, b.gedung.id], tariffs: [{ typeId: b.spp.id, amount: 325000, grades: [{ grade: 8, amount: 375000 }] }] }))).toEqual({ copied: 2, skipped: 0 })
    const copied = await b.json<{ items: PaymentType[] }>(b.send('GET', `/api/schoolpay/types?tahun=${b.next.id}`))
    expect(copied.items.map(t => [t.name, t.amount, t.grades])).toEqual([['SPP', 325000, [{ grade: 8, amount: 375000 }]], ['Uang Gedung', 1500000, []]])
  })

  it('lists the payments that paid an invoice line, voided ones marked', async () => {
    const b = await billing()
    await b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.spp.id })
    const methods = await b.json<{ items: { id: number; name: string }[] }>(b.send('GET', '/api/schoolpay/methods'))
    const cash = methods.items.find(method => method.name === 'Tunai')!
    const spp = (await b.invoices(b.rina.id)).find(invoice => invoice.typeName === 'SPP')!
    const line = spp.lines[0]!
    const receipt = await b.json<{ id: number; number: string }>(b.send('POST', '/api/schoolpay/payments', { studentId: b.rina.id, methodId: cash.id, lines: [{ lineId: line.id, amount: 100000 }] }))
    const history = () => b.json<{ transactionId: number; number: string; date: string; methodName: string; amount: number; voided: boolean }[]>(b.send('GET', `/api/schoolpay/invoices/lines/${line.id}/payments`))
    expect(await history()).toEqual([{ transactionId: receipt.id, number: receipt.number, date: expect.any(String), methodName: 'Tunai', amount: 100000, voided: false }])
    expect((await b.send('POST', `/api/schoolpay/payments/${receipt.id}/void`, { reason: 'salah input' })).status).toBe(200)
    expect(await history()).toMatchObject([{ number: receipt.number, amount: 100000, voided: true }])
    expect((await b.send('GET', '/api/schoolpay/invoices/lines/999999/payments')).status).toBe(404)
  })
})

describe('generating invoices', () => {
  it('previews tariff groups, creates 12 monthly lines in school order, and skips students who have one', async () => {
    const b = await billing()
    await b.send('PUT', `/api/schoolpay/students/${b.budi.id}`, { nis: '1002', name: 'Budi', classId: (await b.json<{ id: number }>(b.send('POST', `/api/schoolpay/classes?tahun=${b.year.id}`, { name: '8A', grade: 8 }))).id })
    const preview = await b.json<GeneratePreview>(b.send('POST', '/api/schoolpay/invoices/generate/preview', { typeId: b.spp.id }))
    expect(preview).toEqual({ groups: [{ label: 'Tarif umum', count: 2, amount: 300000 }, { label: 'Tingkat 8', count: 1, amount: 350000 }], create: 3, skipped: 0 })
    const uninvoiced = async () => (await b.json<{ items: PaymentType[] }>(b.send('GET', `/api/schoolpay/types?tahun=${b.year.id}`))).items.find(t => t.id === b.spp.id)!.uninvoiced
    expect(await uninvoiced()).toBe(3)
    expect(await b.json(b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.spp.id, classIds: [b.c7a.id] }))).toMatchObject({ create: 2, skipped: 0 })
    expect(await uninvoiced()).toBe(1)
    expect(await b.json(b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.spp.id }))).toMatchObject({ create: 1, skipped: 2 })
    expect(await uninvoiced()).toBe(0)

    const [rinaSpp] = await b.invoices(b.rina.id)
    expect(rinaSpp!.lines.map(l => l.label).slice(0, 2)).toEqual(['Juli 2026', 'Agustus 2026'])
    expect(rinaSpp!.lines.at(-1)!.label).toBe('Juni 2027')
    expect(rinaSpp).toMatchObject({ typeName: 'SPP', tariff: 3600000, paid: 0, remaining: 3600000, cancelled: false })
    expect((await b.invoices(b.budi.id))[0]!.lines[0]).toMatchObject({ tariff: 350000, state: 'belum' })
  })

  it('applies one amount for everyone, skips students who left, and refuses an inactive type', async () => {
    const b = await billing()
    await b.send('POST', `/api/schoolpay/students/${b.cici.id}/status`, { status: 'keluar' })
    expect(await b.json(b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.gedung.id, amount: 1000000 }))).toEqual({ groups: [{ label: 'Semua siswa', count: 2, amount: 1000000 }], create: 2, skipped: 0 })
    expect((await b.invoices(b.rina.id))[0]!.lines).toMatchObject([{ month: null, label: 'Sekali bayar', tariff: 1000000 }])
    expect(await b.invoices(b.cici.id)).toEqual([])
    await b.send('PUT', `/api/schoolpay/types/${b.spp.id}`, { name: 'SPP', kind: 'monthly', amount: 300000, active: false })
    expect((await b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.spp.id })).status).toBe(409)
  })
})

describe('changing tariffs', () => {
  it('edits lines of one invoice with an audit of old and new, and allows going below paid', async () => {
    const b = await billing()
    await b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.spp.id })
    const [spp] = await b.invoices(b.rina.id)
    const [july, august] = spp!.lines
    await withSql(sql => sql.exec('UPDATE schoolpay_invoice_lines SET paid = 300000 WHERE id = ?', july!.id))
    const edited = await b.json<Invoice>(b.send('PUT', `/api/schoolpay/invoices/${spp!.id}/lines`, { lines: [{ id: july!.id, tariff: 250000 }, { id: august!.id, tariff: 0 }] }))
    expect(edited.lines.slice(0, 2).map(l => [l.tariff, l.state, l.remaining])).toEqual([[250000, 'lebih', -50000], [0, 'lunas', 0]])
    expect((await b.send('PUT', `/api/schoolpay/invoices/${spp!.id}/lines`, { lines: [{ id: july!.id, tariff: -1 }] })).status).toBe(400)
    const audit = await b.json<ListPage<AuditRow>>(b.send('GET', '/api/schoolpay/audit?action=Tarif%20tagihan%20diubah'))
    expect(audit.items[0]!.detail).toMatchObject({ siswa: 'Rina (1001)', perubahan: [{ bulan: 'Juli 2026', lama: 300000, baru: 250000, terbayar: 300000 }, { bulan: 'Agustus 2026', lama: 300000, baru: 0, terbayar: 0 }] })
  })

  it('previews the overpaid lines of a bulk change before writing, then applies it to the picked months', async () => {
    const b = await billing()
    await b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.spp.id })
    const [rinaSpp] = await b.invoices(b.rina.id)
    await withSql(sql => sql.exec('UPDATE schoolpay_invoice_lines SET paid = 300000 WHERE invoice_id = ? AND month IN (7, 8)', rinaSpp!.id))
    const body = { typeId: b.spp.id, months: [7, 8, 9], tariff: 275000 }
    const preview = await b.json<TariffChangePreview>(b.send('POST', '/api/schoolpay/invoices/tariff/preview', body))
    expect(preview).toEqual({ lines: 9, invoices: 3, overpaid: [
      { invoiceId: rinaSpp!.id, studentName: 'Rina', label: 'Juli 2026', tariff: 275000, paid: 300000, over: 25000 },
      { invoiceId: rinaSpp!.id, studentName: 'Rina', label: 'Agustus 2026', tariff: 275000, paid: 300000, over: 25000 },
    ] })
    expect((await b.invoices(b.rina.id))[0]!.lines[0]!.tariff).toBe(300000)
    await b.send('POST', '/api/schoolpay/invoices/tariff', body)
    const lines = (await b.invoices(b.rina.id))[0]!.lines
    expect(lines.slice(0, 4).map(l => [l.baseTariff, l.tariff])).toEqual([[275000, 275000], [275000, 275000], [275000, 275000], [300000, 300000]])
    const picked = await b.json<TariffChangePreview>(b.send('POST', '/api/schoolpay/invoices/tariff/preview', { typeId: b.spp.id, invoiceIds: [rinaSpp!.id], tariff: 0 }))
    expect(picked).toMatchObject({ lines: 12, invoices: 1 })
    expect((await b.send('POST', '/api/schoolpay/invoices/tariff/preview', { typeId: b.gedung.id, months: [7], tariff: 1 })).status).toBe(400)
  })
})

describe('cancelling an invoice', () => {
  it('needs a reason and nothing paid', async () => {
    const b = await billing()
    await b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.gedung.id })
    const [rinaGedung] = await b.invoices(b.rina.id)
    const [budiGedung] = await b.invoices(b.budi.id)
    const ofType = await b.json<ListPage<{ studentName: string; className: string; tariff: number }>>(b.send('GET', `/api/schoolpay/types/${b.gedung.id}/invoices?q=bud`))
    expect(ofType).toMatchObject({ total: 1, items: [{ studentName: 'Budi', className: '7B', tariff: 1500000 }] })
    expect((await b.send('POST', `/api/schoolpay/invoices/${rinaGedung!.id}/cancel`, {})).status).toBe(400)
    await withSql(sql => sql.exec('UPDATE schoolpay_invoice_lines SET paid = 1 WHERE invoice_id = ?', budiGedung!.id))
    expect((await b.send('POST', `/api/schoolpay/invoices/${budiGedung!.id}/cancel`, { reason: 'Salah' })).status).toBe(409)
    const cancelled = await b.json<Invoice>(b.send('POST', `/api/schoolpay/invoices/${rinaGedung!.id}/cancel`, { reason: 'Pindahan, sudah bayar di sekolah lama' }))
    expect(cancelled).toMatchObject({ cancelled: true, cancelReason: 'Pindahan, sudah bayar di sekolah lama' })
    expect((await b.send('PUT', `/api/schoolpay/invoices/${rinaGedung!.id}/lines`, { lines: [{ id: rinaGedung!.lines[0]!.id, tariff: 1 }] })).status).toBe(409)
    expect(await b.json(b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.gedung.id }))).toMatchObject({ create: 0, skipped: 3 })
  })
})

describe('access to invoices', () => {
  it('lets a kasir read a student\'s invoices and types but change nothing', async () => {
    const b = await billing()
    await b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.gedung.id })
    const kasir = (await b.member('kasir1', true)).cookie
    expect((await b.send('GET', `/api/schoolpay/students/${b.rina.id}/invoices`, undefined, kasir)).status).toBe(200)
    expect((await b.send('GET', '/api/schoolpay/types', undefined, kasir)).status).toBe(200)
    const [invoice] = await b.invoices(b.rina.id)
    for (const [method, path, body] of [
      ['POST', `/api/schoolpay/types?tahun=${b.year.id}`, { name: 'X', kind: 'once', amount: 1 }],
      ['POST', '/api/schoolpay/invoices/generate', { typeId: b.spp.id }],
      ['POST', '/api/schoolpay/invoices/tariff', { typeId: b.gedung.id, tariff: 1 }],
      ['PUT', `/api/schoolpay/invoices/${invoice!.id}/lines`, { lines: [{ id: invoice!.lines[0]!.id, tariff: 1 }] }],
      ['POST', `/api/schoolpay/invoices/${invoice!.id}/cancel`, { reason: 'x' }],
      ['GET', `/api/schoolpay/types/${b.gedung.id}/invoices`, undefined],
    ] as const) expect((await b.send(method, path, body, kasir)).status).toBe(403)
    expect((await b.send('GET', '/api/schoolpay/students/999/invoices')).status).toBe(404)
  })
})

describe('students not invoiced ("belum ditagih")', () => {
  it('lists the missing types per student, counts them in reports and the list, and creates them for one student', async () => {
    const b = await billing()
    const buku = await b.json<PaymentType>(b.send('POST', `/api/schoolpay/types?tahun=${b.year.id}`, { name: 'Buku', kind: 'once', amount: 100000, sort: 3, grades: [{ grade: 7, amount: 120000 }] }))
    await b.send('POST', '/api/schoolpay/invoices/generate', { typeId: b.spp.id })
    const missing = async (studentId: number) => (await b.json<StudentInvoices>(b.send('GET', `/api/schoolpay/students/${studentId}/invoices`))).missing
    expect(await missing(b.rina.id)).toEqual([
      { typeId: b.gedung.id, name: 'Uang Gedung', kind: 'once', amount: 1500000, yearName: '2026/2027' },
      { typeId: buku.id, name: 'Buku', kind: 'once', amount: 120000, yearName: '2026/2027' },
    ])
    const counts = async () => ({
      dashboard: (await b.json<Dashboard>(b.send('GET', '/api/schoolpay/dashboard'))).uninvoiced,
      arrears: (await b.json<Arrears>(b.send('GET', '/api/schoolpay/reports/arrears'))).uninvoiced,
      list: (await b.list('?tagihan=belum')).items.map(s => s.name),
    })
    expect(await counts()).toEqual({ dashboard: 3, arrears: 3, list: ['Budi', 'Cici', 'Rina'] })

    const invoice = (studentId: number, typeIds: unknown) => b.send('POST', `/api/schoolpay/students/${studentId}/invoices`, { typeIds })
    expect((await invoice(b.rina.id, [])).status).toBe(400)
    expect((await invoice(b.rina.id, [b.spp.id])).status).toBe(409)
    expect((await invoice(b.rina.id, [b.gedung.id, b.spp.id])).status).toBe(409)
    expect((await invoice(999, [b.gedung.id])).status).toBe(404)
    const kasir = (await b.member('kasir1', true)).cookie
    expect((await b.send('POST', `/api/schoolpay/students/${b.rina.id}/invoices`, { typeIds: [b.gedung.id] }, kasir)).status).toBe(403)
    expect((await b.json<CashierStudent>(b.send('GET', `/api/schoolpay/cashier/${b.rina.id}`, undefined, kasir))).missing.map(t => t.name)).toEqual(['Uang Gedung', 'Buku'])

    expect(await b.json(invoice(b.rina.id, [b.gedung.id, buku.id]))).toEqual({ created: 2 })
    expect(await missing(b.rina.id)).toEqual([])
    const rinaBuku = (await b.invoices(b.rina.id)).find(i => i.typeName === 'Buku')!
    expect(rinaBuku).toMatchObject({ tariff: 120000, lines: [{ month: null, tariff: 120000 }] })
    expect((await invoice(b.rina.id, [b.gedung.id])).status).toBe(409)

    // A cancelled invoice exempts; a student who left, or has no class this year, is not counted.
    await invoice(b.budi.id, [b.gedung.id, buku.id])
    const budiGedung = (await b.invoices(b.budi.id)).find(i => i.typeName === 'Uang Gedung')!
    await b.send('POST', `/api/schoolpay/invoices/${budiGedung.id}/cancel`, { reason: 'Pindahan' })
    await b.send('POST', `/api/schoolpay/students/${b.cici.id}/status`, { status: 'keluar' })
    const dodi = await b.add('1004', 'Dodi', null)
    expect(await missing(dodi.id)).toEqual([])
    expect(await counts()).toEqual({ dashboard: 0, arrears: 0, list: [] })
    // An inactive type is not asked for.
    await b.send('PUT', `/api/schoolpay/types/${buku.id}`, { name: 'Buku', kind: 'once', amount: 100000, active: false })
    await b.send('POST', `/api/schoolpay/students/${b.cici.id}/status`, { status: 'aktif' })
    expect((await missing(b.cici.id)).map(t => t.name)).toEqual(['Uang Gedung'])
  })
})
