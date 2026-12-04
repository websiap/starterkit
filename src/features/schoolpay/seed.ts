// The demo data of `bun run seed` (scripts/seed.ts), written against a `send` function so the same code runs over HTTP
// against a Worker and, in the plugin's tests, through the Worker's own `fetch`. Fictional data only.
import type { CashierStudent, Me, PaymentMethod, PaymentType, SchoolClass, Student } from './contract'
import { schoolYearStart } from './time'

export type Send = <T = unknown>(method: string, path: string, body?: unknown, allow?: number[]) => Promise<T & { __status: number }>

/** Thrown when the database is not empty or a call fails, with a message for the person running the seed. */
export class SeedError extends Error {}

/**
 * One active school year (the current one), six classes, sixty students, a cashier, payment types and their invoices,
 * scholarships for six students, then payments of the months gone by (most students up to date, some behind) and savings for a third of the students.
 */
export async function seedDemo(api: Send, password: string, log: (line: string) => void = () => {}) {
  let state = 20261204
  const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32 }
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)]!

  const years = await api<{ items: unknown[] }>('GET', '/api/schoolpay/years')
  if (years.items.length > 0) throw new SeedError('Sudah ada tahun ajaran di database ini. Seed hanya untuk database yang masih kosong.')
  const { today } = await api<Me>('GET', '/api/schoolpay/me')
  const start = schoolYearStart(today)

  log(`Tahun ajaran ${start}/${start + 1} dan kelas…`)
  const year = await api<{ id: number }>('POST', '/api/schoolpay/years', { startYear: start })
  const classes: SchoolClass[] = []
  for (const [name, grade] of [['7A', 7], ['7B', 7], ['8A', 8], ['8B', 8], ['9A', 9], ['9B', 9]] as const) {
    classes.push(await api<SchoolClass>('POST', `/api/schoolpay/classes?tahun=${year.id}`, { name, grade }))
  }

  log('Metode pembayaran dan kasir…')
  await api('POST', '/api/schoolpay/methods', { name: 'Transfer BSI', kind: 'transfer', sort: 10 })
  await api('POST', '/api/schoolpay/cashiers', { username: 'kasir1', password })

  log('Siswa…')
  const first = ['Aditya', 'Bagas', 'Citra', 'Dimas', 'Elsa', 'Farhan', 'Gita', 'Hana', 'Indra', 'Jihan', 'Kevin', 'Laila', 'Maya', 'Nadia', 'Oka', 'Putri', 'Raka', 'Salsa', 'Tania', 'Umar']
  const last = ['Pratama', 'Wijaya', 'Santoso', 'Rahayu', 'Nugroho', 'Setiawan', 'Maharani', 'Kurniawan', 'Aminah', 'Firmansyah']
  const girls = new Set(['Citra', 'Elsa', 'Gita', 'Hana', 'Jihan', 'Laila', 'Maya', 'Nadia', 'Putri', 'Salsa', 'Tania'])
  const records = Array.from({ length: 60 }, (_, index) => {
    const given = first[index % first.length]!
    const family = pick(last)
    return {
      nis: `${start}${String(index + 1).padStart(3, '0')}`, name: `${given} ${family}`, className: classes[index % classes.length]!.name,
      gender: girls.has(given) ? 'P' : 'L', guardianName: `${girls.has(given) ? 'Ibu' : 'Bapak'} ${family}`, guardianPhone: `0812${String(10000000 + Math.floor(random() * 89999999))}`,
    }
  })
  await api('POST', '/api/schoolpay/students/import', { records })

  log('Jenis pembayaran dan tagihan…')
  const types: PaymentType[] = []
  for (const type of [
    { name: 'SPP', kind: 'monthly', amount: 350000, sort: 1, grades: [{ grade: 9, amount: 400000 }] },
    { name: 'Uang Gedung', kind: 'once', amount: 2500000, sort: 2 },
    { name: 'Kegiatan', kind: 'once', amount: 500000, sort: 3 },
  ]) types.push(await api<PaymentType>('POST', `/api/schoolpay/types?tahun=${year.id}`, type))
  for (const type of types) await api('POST', '/api/schoolpay/invoices/generate', { typeId: type.id })

  log('Beasiswa…')
  const categories: { id: number }[] = []
  for (const name of ['Yatim', 'Prestasi', 'Saudara kandung']) categories.push(await api<{ id: number }>('POST', '/api/schoolpay/scholarship-categories', { name }))
  const listed = (await api<{ items: Student[] }>('GET', '/api/schoolpay/students?size=100')).items
  const spp = types.find(type => type.name === 'SPP')!
  const scholarships = 6
  for (let index = 0; index < scholarships; index++) {
    const free = index % 3 === 0
    await api('POST', '/api/schoolpay/scholarships', {
      studentId: listed[index * 9]!.id, typeId: spp.id, categoryId: categories[index % 3]!.id,
      startMonth: 7, endMonth: 6, reducedTariff: free ? 0 : 175000, basis: `SK ${index + 1}/${start}`,
    })
  }

  log('Pembayaran dan tabungan…')
  const methods = (await api<{ items: PaymentMethod[] }>('GET', '/api/schoolpay/methods')).items
  const cash = methods.find(m => m.kind === 'cash')!
  const transfer = methods.find(m => m.kind === 'transfer')!
  const students = listed
  // The 10th of a month of the school year, or null when it is still to come.
  const dateOf = (month: number) => {
    const date = `${month >= 7 ? start : start + 1}-${String(month).padStart(2, '0')}-10`
    return date <= today ? date : null
  }
  let payments = 0
  let deposits = 0
  for (const student of students) {
    const { lines } = await api<CashierStudent>('GET', `/api/schoolpay/cashier/${student.id}`)
    const pay = async (date: string, items: { lineId: number; amount: number }[]) => {
      await api('POST', '/api/schoolpay/payments', { studentId: student.id, methodId: random() < 0.7 ? cash.id : transfer.id, date, note: '', lines: items })
      payments++
    }
    // SPP: everything due, except a few months behind for about a quarter of the students.
    const due = lines.filter(line => line.typeName === 'SPP' && line.month !== null && dateOf(line.month) !== null)
    const behind = random() < 0.25 ? 1 + Math.floor(random() * 3) : 0
    for (const line of due.slice(0, Math.max(0, due.length - behind)).filter(line => line.remaining > 0)) await pay(dateOf(line.month!)!, [{ lineId: line.id, amount: line.remaining }])
    // Uang Gedung in instalments for most; Kegiatan in full for half.
    const first = dateOf(7)
    if (first) {
      const building = lines.find(line => line.typeName === 'Uang Gedung')
      if (building && random() < 0.8) await pay(first, [{ lineId: building.id, amount: random() < 0.4 ? building.remaining : 1000000 }])
      const activity = lines.find(line => line.typeName === 'Kegiatan')
      if (activity && random() < 0.5) await pay(dateOf(8) ?? first, [{ lineId: activity.id, amount: activity.remaining }])
      if (random() < 0.33) {
        await api('POST', '/api/schoolpay/savings', { studentId: student.id, type: 'deposit', amount: 50000 * (1 + Math.floor(random() * 10)), methodId: cash.id, date: first, note: 'Setoran' })
        deposits++
      }
    }
  }
  log(`${payments} transaksi, ${deposits} setoran tabungan.`)

  log('Akun wali…')
  await api('POST', '/api/schoolpay/methods', { name: 'Transfer Mandiri', kind: 'transfer', sort: 11 })
  await api('POST', `/api/schoolpay/students/${listed[0]!.id}/guardians`, { phone: '0812 0000 0001', password })
  return { yearId: year.id, types, random, payments, deposits, scholarships }
}
