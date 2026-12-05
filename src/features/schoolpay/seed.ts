// The demo data of `bun run seed` (scripts/seed.ts, size `besar`) and of the wizard's "Data contoh" (SPEC 13.2, size
// `kecil`), written against a `send` function so the same code runs over HTTP against a Worker, in the bendahara's
// browser, and in the plugin's tests through the Worker's own `fetch`. Fictional data only.
//
// A junior high school (SMP) that opened four years before the current school year: five academic years, the first with
// grade 7 only, the first graduation at the end of the third. Every record goes through the same API the app uses, as
// the bendahara, dated in the past where it happened in the past; so receipts, savings, arrears, reports and the audit
// log read as they would after five years of use.
import type { CashierStudent, Me, OpenLine, PaymentMethod, PaymentType, SchoolClass, Student } from './contract'
import { SCHOOL_MONTHS } from './contract'
import { schoolYearStart } from './time'

export type Send = <T = unknown>(method: string, path: string, body?: unknown, allow?: number[]) => Promise<T & { __status: number }>

/** Thrown when the database is not empty or a call fails, with a message for the person running the seed. */
export class SeedError extends Error {}

/** The phone number the demo guardian signs in with (two children: one in grade 9, one in grade 7). */
export const DEMO_GUARDIAN = '0812 0000 0001'

/** A fictional school, for letterheads on receipts and reports. */
const SCHOOL = { name: 'SMP Cendekia Mandiri', address: 'Jl. Flamboyan No. 8, Sukamaju, Bandung' }
/**
 * The sizes of sample data (SPEC 13.2): how many academic years, and the grade 7 classes opened each year, oldest first
 * (the school grows). `besar` is `bun run seed` (about 170,000 rows written, more than Cloudflare's free daily quota of
 * 100,000, so local only); `kecil` is the wizard's, a school in its second year (grades 7 and 8; about 25,000).
 */
export type SeedSize = 'kecil' | 'besar'
const SIZES: Record<SeedSize, { years: number; intake: number[] }> = {
  besar: { years: 5, intake: [2, 3, 3, 3, 4] },
  kecil: { years: 2, intake: [2, 2] },
}
export type SeedOptions = {
  size?: SeedSize
  /** Set the fictional school's name and address (`bun run seed`); the in-app sample data leaves the profile alone. */
  profile?: boolean
  /** Called with 0…1 as the years are written. */
  progress?: (fraction: number) => void
}
const LETTERS = 'ABCDEF'

const BOYS = ['Ahmad', 'Muhammad', 'Rizky', 'Fajar', 'Dimas', 'Bagas', 'Arya', 'Raka', 'Farhan', 'Ilham', 'Naufal', 'Hafiz', 'Daffa', 'Rafi', 'Alif', 'Yusuf', 'Zaki', 'Fikri', 'Aditya', 'Bima', 'Galih', 'Rendi', 'Satria', 'Haikal', 'Irfan', 'Kevin', 'Gilang', 'Reza', 'Azka', 'Fathan']
const GIRLS = ['Aisyah', 'Nabila', 'Salsabila', 'Zahra', 'Aulia', 'Putri', 'Nadia', 'Alya', 'Keisha', 'Naura', 'Syifa', 'Khansa', 'Amelia', 'Citra', 'Dinda', 'Fitri', 'Hana', 'Intan', 'Jasmine', 'Kirana', 'Laras', 'Maya', 'Nayla', 'Rania', 'Safira', 'Tasya', 'Vania', 'Wulan', 'Yasmin', 'Zaskia']
const BOYS_MIDDLE = ['Putra', 'Akbar', 'Maulana', 'Ramadhan', 'Hidayat', 'Saputra', 'Alfarizi', 'Fadillah']
const GIRLS_MIDDLE = ['Putri', 'Ayu', 'Nur', 'Dwi', 'Sari', 'Ramadhani', 'Azzahra', 'Kartika']
const FAMILIES = ['Pratama', 'Wijaya', 'Santoso', 'Nugroho', 'Setiawan', 'Kurniawan', 'Hidayat', 'Saputra', 'Firmansyah', 'Hakim', 'Siregar', 'Nasution', 'Lubis', 'Harahap', 'Wibowo', 'Gunawan', 'Susanto', 'Purnomo', 'Hartono', 'Rahman', 'Syahputra', 'Permana', 'Kusuma', 'Halim', 'Prasetyo', 'Utomo', 'Suryadi', 'Sembiring', 'Tanjung', 'Effendi']
const FATHERS = ['Ahmad', 'Budi', 'Agus', 'Hendra', 'Joko', 'Dedi', 'Eko', 'Rudi', 'Bambang', 'Slamet', 'Yudi', 'Andi', 'Hasan', 'Irwan', 'Teguh', 'Wahyu', 'Sutrisno', 'Iwan', 'Asep', 'Rahmat']
const MOTHERS = ['Siti Aminah', 'Sri Wahyuni', 'Dewi Lestari', 'Rina Handayani', 'Yanti Susanti', 'Nur Hasanah', 'Lina Marlina', 'Ratna Sari', 'Endang Wulandari', 'Ani Rahmawati']
const PREFIXES = ['12', '13', '21', '22', '52', '53', '57', '58', '77', '78', '95', '96']

type Profile = 'rajin' | 'telat' | 'semester' | 'nunggak'
type Aid = { category: 'Yatim' | 'KIP' | 'Saudara kandung' | 'Prestasi'; share: number; basis: string }
type Pupil = {
  nis: string; name: string; gender: 'L' | 'P'; guardianName: string; guardianPhone: string; family: string
  id: number; grade: number; classId: number; active: boolean; profile: Profile; method: 'cash' | 'bsi' | 'mandiri'
  saver: boolean; balance: number; aid: Aid | null; demo: boolean
}
type Line = OpenLine & { left: number; due: string }

const pad = (n: number) => String(n).padStart(2, '0')
const calendarYear = (start: number, month: number) => month >= 7 ? start : start + 1
const roundTo = (value: number, step: number) => Math.round(value / step) * step

/**
 * Five academic years of a growing SMP (the current one active and running up to today): classes, students moving up,
 * graduating, joining and leaving; yearly tariffs; scholarships; payments in the habits of real families (monthly,
 * late, per semester, in arrears), a few voided; savings with deposits, a study-tour withdrawal and payouts at
 * graduation. Also a cashier account and a guardian account with two children.
 */
export async function seedDemo(api: Send, password: string, log: (line: string) => void = () => {}, options: SeedOptions = {}) {
  const { years: YEARS, intake: INTAKE_CLASSES } = SIZES[options.size ?? 'besar']
  const progress = options.progress ?? (() => {})
  let state = 20261205
  const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32 }
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1))
  const chance = (p: number) => random() < p

  const years = await api<{ items: unknown[] }>('GET', '/api/schoolpay/years')
  if (years.items.length > 0) throw new SeedError('Sudah ada tahun ajaran di database ini. Seed hanya untuk database yang masih kosong.')
  const { today } = await api<Me>('GET', '/api/schoolpay/me')
  const current = schoolYearStart(today)
  const first = current - (YEARS - 1)

  log('Identitas sekolah, metode pembayaran, kasir, dan kategori beasiswa…')
  if (options.profile ?? true) await api('PUT', '/api/admin/settings/schoolpay', { changes: { 'schoolpay.schoolName': SCHOOL.name, 'schoolpay.schoolAddress': SCHOOL.address } })
  await api('POST', '/api/schoolpay/methods', { name: 'Transfer BSI', kind: 'transfer', sort: 10 })
  await api('POST', '/api/schoolpay/methods', { name: 'Transfer Mandiri', kind: 'transfer', sort: 11 })
  await api('POST', '/api/schoolpay/cashiers', { username: 'kasir1', password })
  const methods = (await api<{ items: PaymentMethod[] }>('GET', '/api/schoolpay/methods')).items
  const methodId = {
    cash: methods.find(m => m.kind === 'cash')!.id, savings: methods.find(m => m.kind === 'savings')!.id,
    bsi: methods.find(m => m.name === 'Transfer BSI')!.id, mandiri: methods.find(m => m.name === 'Transfer Mandiri')!.id,
  }
  const categories = new Map<Aid['category'], number>()
  for (const name of ['Yatim', 'KIP', 'Saudara kandung', 'Prestasi'] as const) categories.set(name, (await api<{ id: number }>('POST', '/api/schoolpay/scholarship-categories', { name })).id)

  const pupils = new Map<string, Pupil>()
  const sequence = new Map<number, number>()
  const phone = () => `08${pick(PREFIXES)}${String(between(10000000, 99999999))}`
  const profile = (): Profile => { const r = random(); return r < 0.5 ? 'rajin' : r < 0.75 ? 'telat' : r < 0.87 ? 'semester' : 'nunggak' }
  /** A new student entering in `start`, in grade `grade`; a sibling shares the family of `of`. */
  const newPupil = (start: number, grade: number, of: Pupil | null = null): Pupil => {
    const seq = (sequence.get(start) ?? 0) + 1
    sequence.set(start, seq)
    const gender = chance(0.5) ? 'L' : 'P'
    const family = of?.family ?? pick(FAMILIES)
    const given = gender === 'L' ? pick(BOYS) : pick(GIRLS)
    const middle = chance(0.5) ? ` ${gender === 'L' ? pick(BOYS_MIDDLE) : pick(GIRLS_MIDDLE)}` : ''
    const orphan = !of && chance(0.02)
    const kind = profile()
    return {
      nis: `${String(start).slice(2)}${String(start + 1).slice(2)}${String(seq).padStart(3, '0')}`, name: `${given}${middle} ${family}`, gender, family,
      guardianName: of?.guardianName ?? (orphan ? pick(MOTHERS) : `${pick(FATHERS)} ${family}`), guardianPhone: of?.guardianPhone ?? phone(),
      id: 0, grade, classId: 0, active: true, profile: kind,
      method: kind === 'semester' ? (chance(0.6) ? 'bsi' : 'mandiri') : pick(['cash', 'cash', 'cash', 'bsi', 'bsi', 'mandiri'] as const),
      saver: chance(0.35), balance: 0, demo: false,
      aid: of ? { category: 'Saudara kandung', share: 0.75, basis: `Kakak: ${of.name}` }
        : orphan ? { category: 'Yatim', share: 0, basis: 'Surat keterangan yatim dari kelurahan' }
        : chance(0.04) ? { category: 'KIP', share: 0.5, basis: 'Kartu Indonesia Pintar' } : null,
    }
  }

  const totals = { payments: 0, voids: 0, deposits: 0, withdrawals: 0, scholarships: 0, graduated: 0, left: 0 }
  const yearIds: number[] = []
  let previousClasses: SchoolClass[] = []
  let demoOlder: Pupil | null = null
  let demoYounger: Pupil | null = null
  /** Graduates who left their savings and come for them in the next school year. */
  let lateClaims: Pupil[] = []

  for (let y = 0; y < YEARS; y++) {
    const start = first + y
    const yearName = `${start}/${start + 1}`
    const end = `${start + 1}-06-30` < today ? `${start + 1}-06-30` : today
    const complete = `${start + 1}-06-30` < today
    progress(y / YEARS)
    log(`Tahun ajaran ${yearName}…`)
    const year = await api<{ id: number }>('POST', '/api/schoolpay/years', { startYear: start })
    yearIds.push(year.id)
    if (y > 0) await api('POST', `/api/schoolpay/years/${year.id}/activate`)

    // Classes: the new intake in grade 7, last year's grades 7 and 8 one grade up.
    const wanted: { name: string; grade: number }[] = []
    for (let i = 0; i < INTAKE_CLASSES[y]!; i++) wanted.push({ name: `7${LETTERS[i]}`, grade: 7 })
    for (const old of previousClasses) if (old.grade < 9) wanted.push({ name: `${old.grade + 1}${old.name.slice(1)}`, grade: old.grade + 1 })
    const classes = (await api<{ items: SchoolClass[] }>('POST', `/api/schoolpay/classes/batch?tahun=${year.id}`, { classes: wanted })).items
    if (previousClasses.length) {
      const moves = previousClasses.filter(old => old.grade < 9).map(old => ({ fromClassId: old.id, toClassId: classes.find(c => c.name === `${old.grade + 1}${old.name.slice(1)}`)!.id }))
      await api('POST', '/api/schoolpay/students/promote-classes', { moves })
      for (const pupil of pupils.values()) if (pupil.active) pupil.grade++
    }

    // New students: the intake, a few joining grades 8 and 9, and some younger siblings of students already here.
    const records: { pupil: Pupil; className: string }[] = []
    for (const schoolClass of classes) {
      if (schoolClass.grade === 7) {
        const size = between(y === 0 ? 22 : 25, y === 0 ? 28 : 31)
        for (let i = 0; i < size; i++) {
          let pupil: Pupil
          if (y === Math.max(0, YEARS - 3) && records.length === 0) {
            pupil = { ...newPupil(start, 7), guardianPhone: DEMO_GUARDIAN.replace(/\s/g, ''), demo: true, profile: 'telat', saver: true, aid: null }
            demoOlder = pupil
          } else if (y === YEARS - 1 && records.length === 0 && demoOlder) {
            pupil = { ...newPupil(start, 7, demoOlder), demo: true }
            demoYounger = pupil
          } else {
            const elders = [...pupils.values()].filter(p => p.active && p.grade < 9 && !p.demo)
            pupil = elders.length && chance(0.04) ? newPupil(start, 7, pick(elders)) : newPupil(start, 7)
          }
          records.push({ pupil, className: schoolClass.name })
        }
      } else if (chance(0.45)) {
        records.push({ pupil: newPupil(start, schoolClass.grade), className: schoolClass.name })
      }
    }
    await api('POST', `/api/schoolpay/students/import?tahun=${year.id}`, {
      records: records.map(({ pupil: { nis, name, gender, guardianName, guardianPhone }, className }) => ({ nis, name, gender, guardianName, guardianPhone, className })),
    })
    for (const { pupil } of records) pupils.set(pupil.nis, pupil)
    const enrolled: Pupil[] = []
    for (const schoolClass of classes) {
      const listed = (await api<{ items: Student[] }>('GET', `/api/schoolpay/students?tahun=${year.id}&kelas=${schoolClass.id}&size=100`)).items
      for (const student of listed) {
        const pupil = pupils.get(student.nis)!
        Object.assign(pupil, { id: student.id, classId: schoolClass.id, grade: schoolClass.grade })
        enrolled.push(pupil)
      }
    }
    for (const pupil of enrolled) {
      if (!pupil.saver && chance(0.05)) pupil.saver = true
      if (!pupil.demo && chance(0.1)) pupil.profile = profile()
    }

    // Payment types (tariffs rise every year) and their invoices.
    const types: PaymentType[] = []
    for (const type of [
      { name: 'SPP', kind: 'monthly', amount: 275000 + 25000 * y, sort: 1 },
      { name: 'Uang Pangkal / Daftar Ulang', kind: 'once', amount: 600000 + 50000 * y, sort: 2, grades: [{ grade: 7, amount: 3000000 + 250000 * y }] },
      { name: 'Kegiatan & Buku', kind: 'once', amount: 500000 + 50000 * y, sort: 3, grades: [{ grade: 9, amount: 1000000 + 50000 * y }] },
    ]) types.push(await api<PaymentType>('POST', `/api/schoolpay/types?tahun=${year.id}`, type))
    for (const type of types) await api('POST', '/api/schoolpay/invoices/generate', { typeId: type.id })
    const spp = types[0]!

    // Scholarships: the year-long ones, one student who lost a parent during the year, and merit for the second semester.
    const scholarship = async (pupil: Pupil, aid: Aid, startMonth: number, endMonth: number) => {
      await api('POST', '/api/schoolpay/scholarships', {
        studentId: pupil.id, typeId: spp.id, categoryId: categories.get(aid.category), startMonth, endMonth, reducedTariff: roundTo(spp.amount * aid.share, 5000), basis: aid.basis,
      })
      totals.scholarships++
    }
    for (const pupil of enrolled) if (pupil.aid) await scholarship(pupil, pupil.aid, 7, 6)
    if (complete) {
      const bereaved = pick(enrolled.filter(p => !p.aid && !p.demo))
      bereaved.aid = { category: 'Yatim', share: 0, basis: 'Surat keterangan kematian orang tua' }
      await scholarship(bereaved, bereaved.aid, pick([10, 11, 12, 1, 2, 3]), 6)
      let number = 1
      for (const schoolClass of classes.filter(c => c.grade >= 8)) {
        const candidates = enrolled.filter(p => p.classId === schoolClass.id && !p.aid)
        if (!candidates.length) continue
        const best = pick(candidates)
        await scholarship(best, { category: 'Prestasi', share: 0.5, basis: `SK Kepala Sekolah No. ${String(number++).padStart(3, '0')}/SMP/${start + 1}` }, 1, 6)
      }
    }

    // Who leaves during the year (moving away): no tariff for the months after they go.
    const lines = new Map<number, Line[]>()
    for (const pupil of enrolled) {
      const open = (await api<CashierStudent>('GET', `/api/schoolpay/cashier/${pupil.id}`)).lines
      lines.set(pupil.id, open.map(line => ({
        ...line, left: line.remaining,
        due: line.yearName !== yearName ? '0000-00-00' : line.month === null ? `${start}-07-01` : `${calendarYear(start, line.month)}-${pad(line.month)}-01`,
      })))
    }
    const leaving = new Map<number, string>()
    for (const pupil of enrolled) {
      if (pupil.demo || !chance(0.025)) continue
      const index = between(2, 10)
      const month = SCHOOL_MONTHS[index]!
      const date = `${calendarYear(start, month)}-${pad(month)}-15`
      if (`${calendarYear(start, month)}-${pad(month)}-16` > end) continue
      leaving.set(pupil.id, date)
      const after = lines.get(pupil.id)!.filter(line => line.yearName === yearName && line.month !== null && SCHOOL_MONTHS.indexOf(line.month) > index)
      if (after.length) await api('PUT', `/api/schoolpay/invoices/${after[0]!.invoiceId}/lines`, { lines: after.map(line => ({ id: line.id, tariff: 0 })) })
      lines.set(pupil.id, lines.get(pupil.id)!.filter(line => !after.includes(line)))
    }

    // What each family pays and saves this year, by habit; run in date order afterwards.
    type Op = { date: string; order: number; run: () => Promise<void> }
    const ops: Op[] = []
    const claims: Pupil[] = []
    const reasons = ['Salah pilih bulan', 'Nominal salah ketik', 'Salah pilih metode pembayaran', 'Salah pilih siswa']
    const methodFor = (pupil: Pupil) => {
      const preferred = methodId[pupil.method]
      return pupil.method === 'cash' ? (chance(0.9) ? preferred : methodId.bsi) : chance(0.8) ? preferred : methodId.cash
    }
    for (const pupil of enrolled) {
      const own = lines.get(pupil.id)!
      const cutoff = leaving.get(pupil.id) ?? end
      const final = pupil.grade === 9 && complete
      const day = (month: number, low: number, high: number) => {
        const date = `${calendarYear(start, month)}-${pad(month)}-${pad(between(low, high))}`
        return date <= cutoff ? date : null
      }
      const carts = new Map<string, Map<number, number>>()
      const pay = (date: string, line: Line, amount: number) => {
        if (amount <= 0) return
        const cart = carts.get(date) ?? new Map<number, number>()
        cart.set(line.id, (cart.get(line.id) ?? 0) + amount)
        carts.set(date, cart)
        line.left -= amount
      }
      const sppOpen = (date: string) => own.filter(line => line.typeName === 'SPP' && line.left > 0 && line.due <= date)
      const payDue = (date: string, limit = Infinity, oldOnce = false) => {
        sppOpen(date).slice(0, limit).forEach(line => pay(date, line, line.left))
        if (oldOnce) own.filter(line => line.month === null && line.yearName !== yearName && line.left > 0).forEach(line => pay(date, line, line.left))
      }
      const sppDates = new Map<number, string>()
      for (const [index, month] of SCHOOL_MONTHS.entries()) {
        let date: string | null = null
        if (pupil.profile === 'rajin') {
          date = day(month, 1, 12)
          if (date) {
            payDue(date, Infinity, true)
            const next = own.find(line => line.typeName === 'SPP' && line.yearName === yearName && line.left > 0 && line.due > date!)
            if (next && chance(0.1)) pay(date, next, next.left)
          }
        } else if (pupil.profile === 'telat') {
          if (chance(0.4) || index === 11) { date = day(month, 5, 28); if (date) payDue(date, Infinity, chance(0.5)) }
        } else if (pupil.profile === 'semester') {
          if (index === 0 || index === 6) {
            date = day(month, 3, 20)
            if (date) {
              payDue(date, Infinity, true)
              const half = SCHOOL_MONTHS.slice(index, index + 6)
              own.filter(line => line.typeName === 'SPP' && line.yearName === yearName && line.left > 0 && half.includes(line.month!)).forEach(line => pay(date!, line, line.left))
            }
          }
        } else if (chance(0.3)) {
          date = day(month, 5, 28)
          if (date) payDue(date, index === 11 && chance(0.4) ? Infinity : between(1, 2))
        }
        if (date) sppDates.set(index, date)
      }
      // One-time lines of this year, whole or in instalments.
      for (const line of own.filter(l => l.month === null && l.yearName === yearName)) {
        const big = line.tariff >= 2000000
        const activity = line.typeName.startsWith('Kegiatan')
        const plan: [number, number][] =
          pupil.profile === 'semester' ? [[0, 1]]
          : pupil.profile === 'rajin' ? (big ? (chance(0.5) ? [[0, 1]] : [[0, 0.4], [2, 0.3], [4, 0.3]]) : [[activity ? 1 : 0, 1]])
          : pupil.profile === 'telat' ? (big ? [[1, 0.3], [3, 0.3], [5, 0.4]] : [[between(2, 4), 1]])
          : big ? [[1, 0.25], [4, 0.25]] : chance(0.6) ? [[between(3, 6), 0.5]] : []
        let rest = line.left
        for (const [step, [index, share]] of plan.entries()) {
          const date = sppDates.get(index) ?? day(SCHOOL_MONTHS[index]!, 3, 25)
          if (!date) continue
          const amount = step === plan.length - 1 && share + plan.slice(0, step).reduce((sum, [, s]) => sum + s, 0) >= 1 ? rest : Math.min(rest, roundTo(line.tariff * share, 50000))
          pay(date, line, amount)
          rest -= amount
        }
      }
      // Settling before graduation (most families) or before moving away (some).
      const settle = final ? day(6, 10, 20) : leaving.has(pupil.id) && chance(0.6) ? cutoff : null
      if (settle && (final ? pupil.profile !== 'nunggak' || chance(0.6) : true)) own.filter(line => line.left > 0 && line.due <= settle).forEach(line => pay(settle, line, line.left))
      for (const [date, cart] of carts) {
        const body = { studentId: pupil.id, methodId: methodFor(pupil), date, note: pupil.profile === 'semester' && cart.size >= 6 ? 'Bayar satu semester' : '', lines: [...cart].map(([lineId, amount]) => ({ lineId, amount })) }
        const reason = chance(0.004) ? pick(reasons) : null
        ops.push({ date, order: 1, run: async () => {
          const receipt = await api<{ id: number }>('POST', '/api/schoolpay/payments', body)
          totals.payments++
          if (reason) {
            await api('POST', `/api/schoolpay/payments/${receipt.id}/void`, { reason })
            await api('POST', '/api/schoolpay/payments', body)
            totals.voids++
            totals.payments++
          }
        } })
      }

      // Savings: deposits most months, a study-tour withdrawal in grade 8, paying what is left and the payout at the end.
      if (!pupil.saver) continue
      const entry = (date: string, order: number, type: 'deposit' | 'withdrawal', amount: number, note: string) => {
        if (amount <= 0) return
        pupil.balance += type === 'deposit' ? amount : -amount
        ops.push({ date, order, run: async () => {
          await api('POST', '/api/schoolpay/savings', { studentId: pupil.id, type, amount, methodId: methodId.cash, date, note })
          totals[type === 'deposit' ? 'deposits' : 'withdrawals']++
        } })
      }
      for (const month of SCHOOL_MONTHS) {
        if (chance(0.6)) { const date = day(month, 1, 20); if (date) entry(date, 0, 'deposit', pick([10000, 20000, 25000, 50000, 50000, 100000, 150000, 200000]), 'Setoran') }
        if (month === 3 && pupil.grade === 8 && pupil.balance >= 300000) { const date = day(3, 22, 28); if (date) entry(date, 3, 'withdrawal', Math.min(pupil.balance, 750000), 'Study tour kelas 8') }
      }
      if (final) {
        const date = `${start + 1}-06-22`
        let budget = pupil.balance
        const cart: { lineId: number; amount: number }[] = []
        for (const line of own.filter(l => l.left > 0)) {
          if (budget <= 0) break
          const amount = Math.min(line.left, budget)
          cart.push({ lineId: line.id, amount })
          line.left -= amount
          budget -= amount
        }
        if (cart.length) {
          pupil.balance = budget
          ops.push({ date, order: 2, run: async () => {
            await api('POST', '/api/schoolpay/payments', { studentId: pupil.id, methodId: methodId.savings, date, note: 'Dibayar dari tabungan', lines: cart })
            totals.payments++
          } })
        }
        // About one in six leave their balance: half of them come for it in the next school year, the rest never do.
        if (chance(5 / 6)) entry(`${start + 1}-06-25`, 3, 'withdrawal', pupil.balance, 'Penarikan saldo, lulus')
        else if (pupil.balance > 0 && chance(0.5)) claims.push(pupil)
      } else if (leaving.has(pupil.id)) {
        if (chance(2 / 3)) entry(cutoff.slice(0, 8) + '16', 3, 'withdrawal', pupil.balance, 'Penarikan saldo, pindah sekolah')
      }
    }
    for (const pupil of lateClaims) {
      const date = `${start}-${pad(between(8, 10))}-${pad(between(1, 28))}`
      if (date > end) continue
      const amount = pupil.balance
      pupil.balance = 0
      ops.push({ date, order: 3, run: async () => {
        await api('POST', '/api/schoolpay/savings', { studentId: pupil.id, type: 'withdrawal', amount, methodId: methodId.cash, date, note: 'Penarikan saldo, sudah lulus' })
        totals.withdrawals++
      } })
    }
    lateClaims = claims
    ops.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order)
    for (let i = 0; i < ops.length;) {
      let j = i
      while (j < ops.length && ops[j]!.date === ops[i]!.date && ops[j]!.order === ops[i]!.order) j++
      const batch = ops.slice(i, j)
      for (let k = 0; k < batch.length; k += 8) await Promise.all(batch.slice(k, k + 8).map(op => op.run()))
      i = j
      // Payments take most of a year's time: the first fifth is its classes, students and invoices.
      progress((y + 0.2 + 0.8 * (i / ops.length)) / YEARS)
    }
    log(`  ${enrolled.length} siswa, ${ops.length} transaksi dan setoran.`)

    // End of the year: those who moved away leave; grade 9 graduates.
    for (const id of leaving.keys()) {
      await api('POST', `/api/schoolpay/students/${id}/status`, { status: 'keluar' })
      const pupil = enrolled.find(p => p.id === id)!
      pupil.active = false
      totals.left++
    }
    if (complete) {
      for (const schoolClass of classes.filter(c => c.grade === 9)) {
        const studentIds = enrolled.filter(p => p.active && p.classId === schoolClass.id).map(p => p.id)
        if (studentIds.length) await api('POST', '/api/schoolpay/students/promotion', { fromClassId: schoolClass.id, studentIds, graduate: true })
        for (const pupil of enrolled) if (pupil.classId === schoolClass.id && pupil.active) { pupil.active = false; totals.graduated++ }
      }
    }
    previousClasses = classes

    // The current year: a family that paid the semester ahead gets a scholarship from November, so it shows overpayment.
    if (y === YEARS - 1 && today >= `${start}-11-01`) {
      const ahead = enrolled.find(p => p.profile === 'semester' && !p.aid && !p.demo && !leaving.has(p.id))
      if (ahead) {
        ahead.aid = { category: 'Yatim', share: 0, basis: 'Surat keterangan kematian orang tua' }
        await scholarship(ahead, ahead.aid, 11, 6)
      }
    }
  }

  progress(1)
  log('Akun wali…')
  if (demoOlder) await api('POST', `/api/schoolpay/students/${demoOlder.id}/guardians`, { phone: DEMO_GUARDIAN, password })
  if (demoYounger) await api('POST', `/api/schoolpay/students/${demoYounger.id}/guardians`, { phone: DEMO_GUARDIAN, password })
  log(`${pupils.size} siswa selama ${YEARS} tahun (${totals.graduated} lulus, ${totals.left} pindah), ${totals.payments} transaksi (${totals.voids} dibatalkan lalu dicatat ulang), ${totals.deposits} setoran dan ${totals.withdrawals} penarikan tabungan, ${totals.scholarships} beasiswa.`)
  return { yearIds, students: pupils.size, ...totals }
}
