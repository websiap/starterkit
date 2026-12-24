// The demo data of `bun run seed` (scripts/seed.ts), written against a `send` function so the same code runs over HTTP
// against a Worker and, in the plugin's tests, through the Worker's own `fetch`. Fictional data only.
export type Send = <T = unknown>(method: string, path: string, body?: unknown, allow?: number[]) => Promise<T & { __status: number }>

/** Thrown when the database is not empty or a call fails, with a message for the person running the seed. */
export class SeedError extends Error {}

export async function seedDemo(api: Send, password: string, log: (line: string) => void = () => {}) {
  const fail = (message: string): never => { throw new SeedError(message) }
  // A small deterministic generator, so a seed always looks the same.
  let state = 20261125
  const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32 }
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)]!
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1))

  const existing = await api<{ items: unknown[] }>('GET', '/api/bimbel/branches')
  if (existing.items.length > 0) fail('Sudah ada cabang di database ini. Seed hanya untuk database yang masih kosong.')

  const today = (await api<{ today: string }>('GET', '/api/bimbel/defaults')).today
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))]
  const shift = (back: number) => { const index = year * 12 + month - 1 - back; return { year: Math.floor(index / 12), month: (index % 12) + 1 } }
  const pad = (n: number) => String(n).padStart(2, '0')

  log('Cabang dan admin cabang…')
  const branches: Record<string, number> = {}
  for (const [code, name, address] of [['SBY', 'Surabaya Darmo', 'Jl. Raya Darmo 45, Surabaya'], ['MLG', 'Malang Dinoyo', 'Jl. MT Haryono 120, Malang']] as const) {
    branches[code] = (await api<{ id: number }>('POST', '/api/bimbel/branches', { code, name, address })).id
    await api('POST', '/api/bimbel/staff', { username: `admin-${code.toLowerCase()}`, password, branchId: branches[code] })
  }

  log('Program dan harga…')
  const { year: fromYear, month: fromMonth } = shift(2)
  const startOn = `${fromYear}-${pad(fromMonth)}-01`
  // Every database starts with the program Reguler; only its monthly prices are missing.
  const { items: programs } = await api<{ items: { id: number; items: { id: number; name: string }[] }[] }>('GET', '/api/bimbel/programs')
  const regular = programs[0]!
  const spp = regular.items.find(item => item.name === 'SPP')!.id
  for (const [gradeMin, gradeMax, amount] of [[0, 0, 150000], [1, 6, 250000], [7, 9, 300000], [10, 12, 350000]] as const) {
    await api('POST', `/api/bimbel/fee-items/${spp}/prices`, { gradeMin, gradeMax, amount, validFrom: startOn })
  }
  const exam = (await api<{ id: number }>('POST', '/api/bimbel/programs', { name: 'Persiapan Ujian' })).id
  for (const item of [
    { name: 'Paket belajar', category: 'Paket ujian', planType: 'installment', params: { dp: 500000, count: 4, interval: 1, dueDay: 10 }, amount: 2500000 },
    { name: 'Modul', category: 'Buku', planType: 'one_time', params: {}, amount: 150000, required: false },
  ]) await api('POST', `/api/bimbel/programs/${exam}/items`, { ...item, validFrom: startOn })

  const session = async (name: string, item: Record<string, unknown>) => {
    const { id } = await api<{ id: number }>('POST', '/api/bimbel/programs', { name })
    await api('POST', `/api/bimbel/programs/${id}/items`, { ...item, validFrom: startOn })
    return id
  }
  const packages = await session('Privat', { name: 'Paket 8 sesi', category: 'Paket sesi', planType: 'credit', params: { sessions: 8, expiresDays: 60, absentUses: true }, amount: 640000 })
  const visits = await session('Kelas Harian', { name: 'Kunjungan', category: 'Kunjungan', planType: 'usage', params: { absentCounts: false, dueAfterDays: 7 }, amount: 45000 })

  const siblings = (await api<{ id: number }>('POST', '/api/bimbel/discounts', { name: 'Kakak adik', kind: 'percent', value: 10, active: true })).id

  log('Guru…')
  const teacherSpecs: [string, string[], string[]][] = [
    ['Sari Wulandari', ['SD', 'SMP'], ['SBY']], ['Budi Hartono', ['SMP', 'SMA'], ['SBY']], ['Rina Kusuma', ['TK', 'SD'], ['SBY']], ['Agus Prasetyo', ['SMA'], ['SBY', 'MLG']],
    ['Dewi Lestari', ['SD', 'SMP'], ['MLG']], ['Eko Saputra', ['SMP', 'SMA'], ['MLG']], ['Fitri Handayani', ['TK', 'SD'], ['MLG']], ['Hendra Gunawan', ['SD', 'SMP', 'SMA'], ['MLG']],
  ]
  const teachers: { id: number; name: string; branches: string[] }[] = []
  for (const [index, [name, levels, codes]] of teacherSpecs.entries()) {
    const created = await api<{ id: number }>('POST', '/api/bimbel/teachers', { name, phone: `08123${String(100000 + index * 1111).slice(0, 6)}`, employeeNo: `G-${String(index + 1).padStart(3, '0')}`, levels, branchIds: codes.map(code => branches[code]), address: '' })
    teachers.push({ id: created.id, name, branches: codes })
    if (index < 2) await api('POST', `/api/bimbel/teachers/${created.id}/account`, { username: `g-${String(index + 1).padStart(3, '0')}`, password })
  }

  log('Siswa…')
  const first = ['Aditya', 'Bagas', 'Citra', 'Dimas', 'Elsa', 'Farhan', 'Gita', 'Hana', 'Indra', 'Jihan', 'Kevin', 'Lestari', 'Maya', 'Nadia', 'Oka', 'Putri', 'Raka', 'Salsa', 'Tania', 'Umar']
  const surnames = ['Pratama', 'Wijaya', 'Santoso', 'Rahayu', 'Nugroho', 'Setiawan', 'Maharani', 'Kurniawan', 'Aminah', 'Firmansyah']
  const studentIds: Record<string, number[]> = { SBY: [], MLG: [] }
  for (const code of ['SBY', 'MLG']) {
    for (let i = 0; i < 20; i++) {
      const grade = between(0, 12)
      const name = `${first[i % first.length]} ${pick(surnames)}`
      const result = await api<{ student: { id: number } }>('POST', `/api/bimbel/students?cabang=${branches[code]}`, {
        name, birthPlace: code === 'SBY' ? 'Surabaya' : 'Malang', birthDate: `${year - 5 - grade}-${pad(between(1, 12))}-${pad(between(1, 28))}`, address: `Jl. Mawar No. ${between(1, 99)}`,
        parentName: `Orang tua ${name.split(' ')[0]}`, parentPhone: `0812${between(10000000, 99999999)}`, grade,
        programId: regular.id, startOn, discount: i % 7 === 0 ? 50000 : 0, discounts: i % 10 === 2 ? [{ itemId: spp, discountId: siblings }] : [], payNow: i % 4 === 0, method: 'tunai',
      })
      studentIds[code]!.push(result.student.id)
      if (grade === 6 || grade === 9 || grade === 12) await api('POST', `/api/bimbel/students/${result.student.id}/enrollments`, { programId: exam, startOn: today, payNow: true, method: 'transfer' })
    }
  }

  log('Pembagian guru…')
  for (const code of ['SBY', 'MLG']) {
    const proposal = await api<{ items: { studentId: number; teacherId: number }[] }>('GET', `/api/bimbel/assign/auto?cabang=${branches[code]}`)
    if (proposal.items.length) await api('POST', `/api/bimbel/assign/auto?cabang=${branches[code]}`, { items: proposal.items })
  }

  log('Jadwal…')
  let sessions = 0
  for (const code of ['SBY', 'MLG']) {
    const list = await api<{ items: { id: number; teacherId: number; teacherName: string; level: string; grade: number; status: string }[] }>('GET', `/api/bimbel/students?cabang=${branches[code]}&size=100&guru=any`)
    const slotOf = new Map<number, number>()
    for (const student of list.items) {
      const slot = slotOf.get(student.teacherId) ?? 0
      slotOf.set(student.teacherId, slot + 1)
      const result = await api('POST', `/api/bimbel/sessions?cabang=${branches[code]}`, { teacherId: student.teacherId, studentId: student.id, weekday: (slot % 5) + 1, startMin: (14 + Math.floor(slot / 5)) * 60, endMin: (15 + Math.floor(slot / 5)) * 60 }, [409])
      if (result.__status === 201) sessions++
    }
  }
  log(`  ${sessions} sesi.`)

  log('Tagihan dan pembayaran…')
  await api('POST', '/api/bimbel/invoices/generate', { year, month }) // this month's run: the alarm has nothing left to do
  // Enrolling two months back made one invoice with the months so far, due today: overdue from tomorrow on where unpaid.
  for (const code of ['SBY', 'MLG']) {
    for (const [index, studentId] of studentIds[code]!.entries()) {
      if (index % 5 === 4) continue // stays unpaid
      const invoice = (await api<{ items: { id: number; owed: number }[] }>('GET', `/api/bimbel/students/${studentId}/invoices`)).items[0]
      if (!invoice) continue
      const half = Math.floor(invoice.owed / 2)
      for (const [back, amount] of index % 5 === 3 ? [[2, half]] as const : [[2, half], [1, invoice.owed - half]] as const) {
        const { year: y, month: m } = shift(back)
        await api('POST', `/api/bimbel/students/${studentId}/pay`, { payerName: 'Orang tua', paidOn: `${y}-${pad(m)}-${pad(between(3, 12))}`, method: index % 2 ? 'transfer' : 'tunai', invoices: [{ invoiceId: invoice.id, amount }] })
      }
    }
  }

  log('Saldo dan cuti…')
  for (const code of ['SBY', 'MLG']) {
    const [saver, resting] = [studentIds[code]![1]!, studentIds[code]![6]!]
    await api('POST', `/api/bimbel/students/${saver}/pay`, { payerName: 'Orang tua', paidOn: today, method: 'transfer', invoices: [], received: 300000, toBalance: true })
    await api('POST', `/api/bimbel/students/${resting}/status`, { status: 'cuti' }) // from today
  }

  log('Kas…')
  for (const code of ['SBY', 'MLG']) {
    for (const [category, amount] of [['Sewa', 3500000], ['Listrik', 450000], ['Alat tulis', 180000]] as const) {
      await api('POST', `/api/bimbel/cash?cabang=${branches[code]}`, { date: `${year}-${pad(month)}-${pad(Math.min(between(1, 20), Number(today.slice(8))))}`, type: 'keluar', category, amount, note: 'Data contoh' })
    }
  }

  log('Absensi dua pekan…')
  let attendance = 0
  for (let back = 1; back <= 14; back++) {
    const day = new Date(`${today}T00:00:00Z`); day.setUTCDate(day.getUTCDate() - back)
    const weekday = day.getUTCDay()
    if (weekday === 0) continue
    const date = day.toISOString().slice(0, 10)
    for (const teacher of teachers) {
      const code = teacher.branches[0]!
      const roll = random()
      const body = roll < 0.85 ? { date, status: 'hadir', checkIn: `${pad(between(13, 14))}:${pad(between(0, 55))}`, checkOut: `${pad(between(17, 19))}:${pad(between(0, 55))}`, note: '' } : roll < 0.95 ? { date, status: 'izin', note: 'Keperluan keluarga' } : { date, status: 'sakit', note: '' }
      await api('PUT', `/api/bimbel/attendance/${teacher.id}?cabang=${branches[code]}`, body)
      attendance++
    }
  }
  log(`  ${attendance} catatan.`)

  log('Kehadiran siswa, paket sesi dan kunjungan…')
  const before = (days: number) => { const day = new Date(`${today}T00:00:00Z`); day.setUTCDate(day.getUTCDate() - days); return day.toISOString().slice(0, 10) }
  const attend = (enrollmentId: number, date: string, startMin = 16 * 60, status = 'hadir') => api('POST', '/api/bimbel/student-attendance', { enrollmentId, date, startMin, status })
  // The three days before today, from the schedule. `Reguler` is last where a student is in more programs.
  for (const back of [3, 2, 1]) {
    const day = await api<{ rows: { startMin: number; programs: { enrollmentId: number }[] }[] }>('GET', `/api/bimbel/student-attendance?tanggal=${before(back)}`)
    for (const row of day.rows) if (row.programs.length) await attend(row.programs.at(-1)!.enrollmentId, before(back), row.startMin, random() < 0.8 ? 'hadir' : random() < 0.6 ? 'izin' : 'alpa')
  }
  const last = shift(1), lastMonth = `${last.year}-${pad(last.month)}`
  for (const code of ['SBY', 'MLG']) {
    // Ten lessons on a package of eight: two are owed. Six on another: two are left.
    for (const [index, lessons] of [[3, 10], [8, 6]] as const) {
      const { id } = await api<{ id: number }>('POST', `/api/bimbel/students/${studentIds[code]![index]}/enrollments`, { programId: packages, startOn: before(42), payNow: true, method: 'tunai' })
      for (let i = 0; i < lessons; i++) await attend(id, before(41 - 4 * i), 18 * 60)
    }
    // Four visits last month, billed below, and one that waits for the end of this month.
    const { id } = await api<{ id: number }>('POST', `/api/bimbel/students/${studentIds[code]![13]}/enrollments`, { programId: visits, startOn: `${lastMonth}-01` })
    for (const date of [3, 10, 17, 24].map(day => `${lastMonth}-${pad(day)}`)) await attend(id, date, 17 * 60)
    await attend(id, today, 17 * 60)
  }
  await api('POST', '/api/bimbel/invoices/generate', { year, month })

  log('Selesai.')
}
