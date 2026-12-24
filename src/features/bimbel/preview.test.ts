import { expect, it } from 'vitest'
import type { Invoice, ProgramList } from './contract'
import { addMonths } from './periods'
import { previewEnroll } from './preview'
import { api, currentMonth, enrollIn, json, newBranch, newPrice, newProgram, newStudent } from './test-support'
import { receiptMessage, reminderMessage } from './wa'

it('the preview of an enrollment shows the invoices the server then issues', async () => {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  const { today } = await currentMonth(a)
  const ym = today.slice(0, 7)
  const program = await newProgram(a, 'Intensif', [
    { name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, { name: 'SPP', planType: 'recurring', params: { dueDay: 31, prorate: true }, amount: 250000 },
    { name: 'Paket', planType: 'installment', params: { dp: 300000, count: 4, dueDay: 5 }, amount: 1000000 }, { name: 'Sesi', planType: 'credit', params: { sessions: 8 }, amount: 480000 },
  ])
  await newPrice(a, program.items.SPP!, 275000, addMonths(ym, -1), [1, 6]) // grade 3 pays this from last month on
  const { rounding } = await json<{ rounding: number }>(await a.get('/api/bimbel/defaults'))
  const items = (await json<ProgramList>(await a.get(`/api/bimbel/programs?cabang=${branch}`))).items.find(item => item.id === program.id)!.items
  for (const startOn of [`${addMonths(ym, -2)}-10`, today, `${addMonths(ym, 1)}-15`]) {
    const student = await newStudent(a, branch, { name: `Mulai ${startOn}` })
    await enrollIn(a, student.id, program.id, { startOn, discount: 25000 })
    const issued = (await json<{ items: Invoice[] }>(await a.get(`/api/bimbel/students/${student.id}/invoices`))).items
    const preview = previewEnroll(items, 3, startOn, 25000, today, rounding)
    expect(preview.invoices.map(invoice => [invoice.dueOn, invoice.lines.map(line => [line.description, line.amount - line.discount])]), startOn).toEqual(issued.map(invoice => [invoice.dueOn, invoice.lines.map(line => [line.description, line.amount])]))
    expect(preview).toMatchObject({ upfront: 855000, oneTime: 100000, unpriced: [] })
    // The DP and four instalments are either issued or announced for later.
    expect(preview.later.length + preview.invoices.flatMap(invoice => invoice.lines).filter(line => line.description.startsWith('Paket')).length).toBe(5)
  }
  expect(previewEnroll(items, 3, '2019-12-01', 0, '2019-12-01', rounding)).toMatchObject({ invoices: [], unpriced: ['Pendaftaran', 'SPP', 'Paket', 'Sesi'] })
})

it('WhatsApp texts name every line, what is left and the total', () => {
  const lines = [{ description: 'SPP Desember 2026', amount: 200000, leftAfter: 50000, installment: 2 }, { description: 'Pendaftaran', amount: 100000, leftAfter: 0, installment: null }]
  expect(receiptMessage({ businessName: 'Bimbel Cerdas', studentName: 'Budi', amount: 300000, lines, saved: 0, codeIncome: 217, leftAfter: 50000, number: 'KW/SBY/2026/12/0001' }, 'https://x/k/abc')).toBe(
    'Terima kasih. Pembayaran Budi sebesar Rp 300.000 sudah kami terima:\n- SPP Desember 2026: Rp 200.000 (cicilan ke-2, sisa Rp 50.000)\n- Pendaftaran: Rp 100.000\n- Kode unik transfer: Rp 217\nSisa tagihan: Rp 50.000.\nNo. kwitansi: KW/SBY/2026/12/0001\nhttps://x/k/abc\n— Bimbel Cerdas')
  expect(reminderMessage('Bimbel Cerdas', 'Budi', [{ dueOn: '2026-12-10', owed: 50000, lines: [{ description: 'SPP Desember 2026' }, { description: 'Modul' }] }, { dueOn: '2027-01-10', owed: 200000, lines: [{ description: 'SPP Januari 2027' }] }])).toBe(
    'Yth. orang tua/wali Budi, kami mengingatkan tagihan berikut belum lunas:\n- SPP Desember 2026, Modul: Rp 50.000, jatuh tempo 10 Desember 2026\n- SPP Januari 2027: Rp 200.000, jatuh tempo 10 Januari 2027\nTotal: Rp 250.000.\nTerima kasih. — Bimbel Cerdas')
  const invoices = [{ dueOn: '2026-12-10', owed: 50000, lines: [{ description: 'Modul' }] }]
  const start = 'Yth. orang tua/wali Budi, kami mengingatkan tagihan berikut belum lunas:\n- Modul: Rp 50.000, jatuh tempo 10 Desember 2026\nTotal: Rp 50.000.\n'
  expect(reminderMessage('Bimbel Cerdas', 'Budi', invoices, { account: 'BCA 123', code: 217, payable: 50217 })).toBe(`${start}\nTransfer TEPAT Rp 50.217 (sudah termasuk kode unik 217) ke:\nBCA 123\nNominal yang tepat membantu kami mengenali pembayaran Bapak/Ibu.\n\nTerima kasih. — Bimbel Cerdas`)
  expect(reminderMessage('Bimbel Cerdas', 'Budi', invoices, { account: 'BCA 123' })).toBe(`${start}\nTransfer ke:\nBCA 123\n\nTerima kasih. — Bimbel Cerdas`)
  expect(reminderMessage('Bimbel Cerdas', 'Budi', invoices, { account: '' })).toBe(`${start}Terima kasih. — Bimbel Cerdas`)
})
