// The demo data of `bun run seed` (scripts/seed.ts), written against a `send` function so the same code runs over HTTP
// against a Worker and, in the plugin's tests, through the Worker's own `fetch`. Fictional data only.
import type { Me, PaymentType, SchoolClass } from './contract'
import { schoolYearStart } from './time'

export type Send = <T = unknown>(method: string, path: string, body?: unknown, allow?: number[]) => Promise<T & { __status: number }>

/** Thrown when the database is not empty or a call fails, with a message for the person running the seed. */
export class SeedError extends Error {}

/** One active school year (the current one), six classes, sixty students, a cashier, payment types and their invoices. */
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
  return { yearId: year.id, types, random }
}
