// Prototype data and domain rules (SPEC.md §4–§8), kept in localStorage so an action on one page shows on the
// others (pay a bill, then see it in the cash book). "Reset data" in the top bar restores the seed.
// Prototype only: the real rules run in the Durable Object. Names and places are fictional.
(() => {
const KEY = 'bimbel-proto-v5'
const START = '2026-11-24' // a Tuesday; the prototype bar can move the date on (S.advance), one day at a time
const NOW_MIN = 14 * 60 + 5 // 14:05, for "teaching now"
const LEVELS = ['TK', 'SD', 'SMP', 'SMA']
const DAYS = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu']
const MONTHS = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

const level = (grade) => grade === 0 ? 'TK' : grade <= 6 ? 'SD' : grade <= 9 ? 'SMP' : 'SMA'
const gradeLabel = (g) => g === 0 ? 'TK' : `Kelas ${g}`
const hm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}.${String(min % 60).padStart(2, '0')}`
const parseHm = (s) => { const [h, m] = String(s).split(/[.:]/).map(Number); return h * 60 + (m || 0) }

function seed() {
  const branches = [
    { id: 1, code: 'PNK', name: 'Cabang Ponokawan', address: 'Jl. Raya Ponokawan 12, Krian', active: true },
    { id: 2, code: 'WRU', name: 'Cabang Waru', address: 'Jl. Brigjen Katamso 8, Waru', active: true },
    { id: 3, code: 'GDG', name: 'Cabang Gedangan', address: 'Jl. Ketajen 3, Gedangan', active: false },
  ]
  const teachers = [
    { id: 1, name: 'Nur Aini', phone: '6281230001001', employeeNo: 'G001', levels: ['TK', 'SD'], branches: [1], active: true, username: 'g001' },
    { id: 2, name: 'Bagus Prasetyo', phone: '6281230001002', employeeNo: 'G002', levels: ['SD', 'SMP'], branches: [1, 2], active: true, username: 'g002' },
    { id: 3, name: 'Dewi Lestari', phone: '6281230001003', employeeNo: 'G003', levels: ['SMP', 'SMA'], branches: [1], active: true, username: 'g003' },
    { id: 4, name: 'Rizky Maulana', phone: '6281230001004', employeeNo: 'G004', levels: ['SD'], branches: [1], active: true, username: null },
    { id: 5, name: 'Siti Rahmawati', phone: '6281230001005', employeeNo: 'G005', levels: ['TK', 'SD'], branches: [2], active: true, username: 'g005' },
    { id: 6, name: 'Andi Wijaya', phone: '6281230001006', employeeNo: 'G006', levels: ['SMA'], branches: [2], active: true, username: 'g006' },
    { id: 7, name: 'Fitri Handayani', phone: '6281230001007', employeeNo: 'G007', levels: ['SD', 'SMP'], branches: [2], active: true, username: null },
    { id: 8, name: 'Hendra Saputra', phone: '6281230001008', employeeNo: 'G008', levels: ['SMP'], branches: [1], active: false, username: null },
  ]
  const names = ['Alya Putri', 'Bima Sakti', 'Citra Ayu', 'Daffa Ramadhan', 'Elsa Nabila', 'Farel Pratama', 'Gita Savitri', 'Hafiz Akbar',
    'Intan Permata', 'Jihan Aulia', 'Kevin Sanjaya', 'Laila Zahra', 'Malik Ibrahim', 'Nadia Salsabila', 'Oka Mahendra', 'Putri Maharani',
    'Qori Amalia', 'Raka Aditya', 'Salsa Bila', 'Tegar Firmansyah', 'Umi Kalsum', 'Vino Bastian', 'Wulan Sari', 'Yusuf Habibi',
    'Zahra Aulia', 'Arka Wijaya', 'Bunga Citra', 'Cahyo Nugroho', 'Dinda Kirana', 'Evan Dimas', 'Fiona Agustin', 'Galih Ramadhan']
  const grades = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 2, 4, 6, 8, 3, 5, 1, 0, 7, 9, 11, 2, 3, 4, 10, 12, 6, 1, 8]
  // Teacher per student (0 = none); fills Nur Aini to 6 so the quota rule shows.
  const tutor = [1, 1, 1, 4, 4, 1, 1, 2, 2, 3, 3, 3, 0, 1, 4, 4, 0, 5, 5, 5, 5, 7, 7, 6, 0, 5, 7, 6, 0, 0, 0, 0]
  const students = names.map((name, i) => ({
    id: i + 1, branchId: i < 17 ? 1 : 2, name, grade: grades[i], teacherId: tutor[i] || null,
    status: i === 15 ? 'cuti' : i === 16 ? 'keluar' : 'aktif', archived: false,
    birthDate: `20${String(10 + (i % 12)).padStart(2, '0')}-0${1 + (i % 9)}-1${i % 10}`, birthPlace: i % 2 ? 'Sidoarjo' : 'Surabaya',
    address: `Jl. Melati ${i + 3}, ${i < 17 ? 'Krian' : 'Waru'}`, parentName: `Ibu ${name.split(' ')[1]}`,
    parentPhone: `62812${String(40000000 + i * 1371).slice(0, 8)}`, registeredOn: `2026-0${7 + (i % 3)}-0${1 + (i % 8)}`,
  }))
  const sessions = [
    [1, 1, 1, 1, '15.00', '16.00'], [1, 1, 2, 3, '15.00', '16.00'], [1, 1, 6, 2, '16.00', '17.00'], [1, 1, 7, 2, '13.30', '14.30'],
    [1, 2, 8, 1, '16.00', '17.30'], [2, 2, 22, 2, '13.00', '14.30'], [2, 2, null, 4, '15.00', '17.00'],
    [1, 3, 10, 2, '14.00', '15.30'], [1, 3, 11, 4, '16.00', '17.30'], [1, 4, 4, 2, '15.30', '16.30'], [1, 4, 5, 5, '15.30', '16.30'],
    [2, 5, 18, 2, '14.00', '15.00'], [2, 5, 19, 3, '14.00', '15.00'], [2, 6, 24, 2, '16.00', '17.30'], [2, 7, 23, 6, '09.00', '10.30'],
    // Phase C: a full Tuesday for Nur Aini, second lessons in the week, and one group lesson.
    [1, 1, 3, 2, '14.30', '15.30'], [1, 1, 14, 2, '17.00', '18.00'], [1, 1, 3, 5, '14.30', '15.30'], [1, 1, 14, 4, '15.00', '16.00'], [1, 1, null, 6, '09.00', '10.30'],
  ].map(([branchId, teacherId, studentId, weekday, s, e], i) => ({ id: i + 1, branchId, teacherId, studentId, weekday, start: parseHm(s), end: parseHm(e) }))
  // Programs, fee items and price lists (SPEC §6.1). Grade 12 has no price in "Reguler", to show "harga belum diatur".
  const programs = [
    { id: 1, name: 'Reguler', branchId: null, active: true }, { id: 2, name: 'Intensif UTBK', branchId: null, active: true },
    { id: 3, name: 'Calistung', branchId: 2, active: true },
    { id: 4, name: 'Privat', branchId: null, active: true }, { id: 5, name: 'Kelas harian', branchId: null, active: true } ]
  const item = (id, programId, name, category, plan, params, required = true) => ({ id, programId, name, category, plan, params, required, active: true })
  const items = [
    item(1, 1, 'Pendaftaran', 'Pendaftaran', 'one_time', {}), item(2, 1, 'SPP', 'SPP', 'recurring', { interval: 1, periods: null, dueDay: 31, prorate: false }),
    item(3, 2, 'Pendaftaran', 'Pendaftaran', 'one_time', {}), item(4, 2, 'Modul UTBK', 'Modul', 'one_time', {}, false),
    item(5, 2, 'Paket UTBK', 'Paket UTBK', 'installment', { dp: 1000000, count: 3, interval: 1, dueDay: 10 }),
    item(6, 3, 'Pendaftaran', 'Pendaftaran', 'one_time', {}), item(7, 3, 'SPP Calistung', 'SPP', 'recurring', { interval: 1, periods: 6, dueDay: 10, prorate: true }),
    item(8, 4, 'Paket 8 sesi', 'Paket sesi', 'credit', { sessions: 8, expiresDays: 60, absentUses: true }, false), item(9, 4, 'Paket 4 sesi', 'Paket sesi', 'credit', { sessions: 4, expiresDays: 30, absentUses: true }, false),
    item(10, 5, 'Kunjungan', 'Per kedatangan', 'usage', { absentCounts: false, dueAfterDays: 7 }) ]
  const prices = [ [1, 0, 12, 100000], [2, 0, 3, 150000], [2, 4, 6, 175000], [2, 7, 9, 200000], [2, 10, 11, 225000], [3, 10, 12, 150000], [4, 10, 12, 250000],
    [5, 10, 12, 4000000], [6, 0, 0, 75000], [7, 0, 0, 240000], [2, 4, 6, 190000, '2027-01'], [2, 7, 9, 220000, '2027-01'],
    [8, 0, 12, 480000], [9, 0, 12, 260000], [10, 0, 12, 45000],
  ].map(([itemId, min, max, amount, from = '2026-07'], i) => ({ id: i + 1, itemId, min, max, amount, from }))
  const db = { branches, teachers, students, sessions, programs, items, prices, enrollments: [], fees: [], invoices: [], lines: [], payments: [], allocations: [], counters: {}, cash: [], attendance: [], audit: [], promotions: [], next: {},
    // Phase B (SPEC §6.9–§6.13)
    today: START, allCodesTaken: false, discounts: [], feeDiscounts: [], pauses: [], balance: [], notes: [], requests: [],
    // Phase C (SPEC §6.14–§6.16). `lessons` is the students' attendance; `attendance` is the teachers'.
    lessons: [], lots: [], uses: [],
    settings: { weekdays: [1, 2, 3, 4, 5, 6], autoBilling: true, billingDay: 1, rounding: 1000,
      // The app starts with verification off; the prototype starts with it on, so its screens have something to show.
      verifyTransfers: true, uniqueCode: true, uniqueCodePolicy: 'pendapatan', autoApplyBalance: true, lateFee: 0, graceDays: 7, lateFeeSince: null,
      transferInfo: 'BCA 123 456 7890 a.n. Bimbel Cahaya Ilmu' } }
  db.next = { student: 33, teacher: 9, session: 21, program: 6, item: 11, price: 16, lesson: 1, lot: 1, enrollment: 1, fee: 1, invoice: 1, line: 1, payment: 1, allocation: 1, cash: 1, attendance: 1, audit: 1, branch: 4, discount: 5, feeDiscount: 1, pause: 1, balance: 1, note: 1, request: 1 }
  // Registration fees and some expenses in October and November.
  const add = (branchId, date, type, category, amount, note, source = 'manual') => db.cash.push({ id: db.next.cash++, branchId, date, type, category, amount, note, source, voided: false })
  add(1, '2026-10-03', 'keluar', 'Sewa tempat', 1500000, 'Sewa ruko Oktober'); add(1, '2026-10-10', 'keluar', 'Honor guru', 2400000, 'Honor minggu 1–2')
  add(1, '2026-10-12', 'keluar', 'ATK', 185000, 'Spidol, kertas'); add(2, '2026-10-03', 'keluar', 'Sewa tempat', 1250000, 'Sewa Oktober')
  add(2, '2026-10-15', 'keluar', 'Honor guru', 1800000, 'Honor Oktober'); add(1, '2026-11-03', 'keluar', 'Sewa tempat', 1500000, 'Sewa ruko November')
  add(2, '2026-11-08', 'masuk', 'Pendaftaran', 100000, 'Pendaftaran siswa baru: Galih Ramadhan', 'pendaftaran') // from before the upgrade: no invoice
  add(1, '2026-11-12', 'keluar', 'Listrik & air', 320000, 'Tagihan PLN dan PDAM'); add(2, '2026-11-04', 'keluar', 'Sewa tempat', 1250000, 'Sewa November')
  add(2, '2026-11-14', 'keluar', 'Honor guru', 1900000, 'Honor November')
  // Everybody is in "Reguler" with SPP only (as after the upgrade from v0.2.1, SPEC §6.18); three also took another program.
  db.students.forEach((s) => {
    enroll(db, s.id, 1, { startOn: '2026-10-01', itemIds: [2], issuedOn: '2026-10-01', issue: s.status === 'aktif' })
    if (s.status === 'keluar') Object.assign(db.enrollments.at(-1), { status: 'berhenti', endOn: '2026-10-01' })
  })
  enroll(db, 11, 2, { startOn: '2026-10-05', itemIds: [3, 4, 5], issuedOn: '2026-10-05' })
  enroll(db, 12, 2, { startOn: '2026-10-12', itemIds: [3, 5], issuedOn: '2026-10-12' })
  enroll(db, 21, 3, { startOn: '2026-10-15', itemIds: [6, 7], issuedOn: '2026-10-15' })
  db.discounts = [ { id: 1, name: 'Diskon saudara', kind: 'percent', value: 10, active: true }, { id: 2, name: 'Beasiswa prestasi', kind: 'percent', value: 50, active: true },
    { id: 3, name: 'Potongan keluarga guru', kind: 'fixed', value: 25000, active: true }, { id: 4, name: 'Beasiswa penuh', kind: 'percent', value: 100, active: true } ]
  const feeOf = (studentId, itemId) => db.fees.find((f) => f.itemId === itemId && db.enrollments.some((e) => e.id === f.enrollmentId && e.studentId === studentId))
  attachDiscount(db, feeOf(2, 2).id, 1, '2026-11', null)
  // On leave since October, as the migration opens one for each `cuti` student (SPEC §6.10).
  db.enrollments.filter((e) => e.studentId === 16).forEach((e) => db.pauses.push({ id: db.next.pause++, enrollmentId: e.id, fromOn: '2026-10-01', toOn: null }))
  generate(db, 0, '2026-11', '2026-11-01')
  // October mostly paid (some in two parts), November partly; one receipt for two months, one for three fees.
  const payAll = (invoices, paidOn, method, part) => pay(db, invoices[0].studentId, { payer: db.students.find((s) => s.id === invoices[0].studentId).parentName, paidOn, method, verified: true, by: 'kasir.pnk', items: invoices.map((v) => ({ invoiceId: v.id, amount: part ?? v.owed })) })
  const of = (studentId) => db.invoices.filter((v) => v.studentId === studentId && v.owed > 0).sort(byDue)
  payAll(of(1), '2026-11-05', 'transfer'); payAll(of(11).filter((v) => v.total === 1400000), '2026-10-05', 'transfer'); payAll(of(12).filter((v) => v.total === 1150000), '2026-10-12', 'tunai', 650000)
  db.invoices.filter((v) => v.owed > 0 && db.lines.some((l) => l.invoiceId === v.id && l.programId === 1)).forEach((v, i) => {
    const oct = v.dueOn < '2026-11-01', method = i % 4 ? 'tunai' : 'transfer'
    if (oct && i % 5 !== 3) { if (i % 7 === 2) payAll([v], '2026-10-06', method, 100000); payAll([v], `2026-10-${String(8 + (i % 20)).padStart(2, '0')}`, method) }
    if (!oct && i % 7 === 1) payAll([v], '2026-11-10', method, 75000)
    else if (!oct && i % 3 === 0) payAll([v], `2026-11-${String(3 + (i % 18)).padStart(2, '0')}`, method)
  })
  db.payments.slice(0, 12).forEach((x) => { x.sentAt = x.paidOn })
  seedPhaseB(db, of)
  seedPhaseC(db)
  // Attendance: last 7 days for active teachers; today partial.
  const days = ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-23', START]
  days.forEach((d, di) => db.teachers.filter((t) => t.active).forEach((t) => {
    const k = (t.id * 7 + di) % 11
    if (d === START && t.id > 4) return
    if (k === 0) return db.attendance.push({ id: db.next.attendance++, teacherId: t.id, branchId: t.branches[0], date: d, in: null, out: null, status: 'izin', note: 'Acara keluarga', method: 'manual' })
    if (k === 5 && d !== START) return db.attendance.push({ id: db.next.attendance++, teacherId: t.id, branchId: t.branches[0], date: d, in: null, out: null, status: 'sakit', note: 'Surat dokter', method: 'manual' })
    const inMin = 13 * 60 + 20 + ((t.id * 13 + di * 7) % 40)
    const out = d === START && t.id !== 3 ? null : inMin + 150 + ((t.id + di) % 4) * 15
    db.attendance.push({ id: db.next.attendance++, teacherId: t.id, branchId: t.branches[0], date: d, in: inMin, out, status: 'hadir', note: '', method: 'qr' })
  }))
  const log = (at, username, branchId, action, detail) => db.audit.push({ id: db.next.audit++, at, username, branchId, action, detail })
  log('2026-07-01T02:10:00Z', 'admin', null, 'Harga ditambah', 'Reguler, SPP, kelas 4–6: Rp 175.000 mulai Juli 2026')
  log('2026-10-01T17:10:00Z', 'sistem', null, 'Tagihan bulanan dibuat', 'Oktober 2026: 28 tagihan, 0 sudah ada')
  log('2026-11-01T17:10:00Z', 'sistem', null, 'Tagihan bulanan dibuat', 'November 2026: 31 tagihan, 0 sudah ada')
  log('2026-11-08T03:22:00Z', 'admin.wru', 2, 'Siswa didaftarkan', 'Galih Ramadhan, kelas 8, diskon Rp 0')
  log('2026-11-19T08:40:00Z', 'kasir.pnk', 1, 'Absensi manual', 'Nur Aini, 19 Nov: izin (Acara keluarga)')
  log('2026-11-20T06:05:00Z', 'admin', 3, 'Cabang dinonaktifkan', 'Cabang Gedangan')
  return db
}
/** Balances, a credit note, transfer requests and waiting transfers, one of each state a screen shows. */
function seedPhaseB(db, of) {
  const nov = (id) => of(id).filter((v) => v.dueOn >= '2026-11-01'), parent = (id) => db.students.find((s) => s.id === id).parentName
  const cash = (id, items, received, on = '2026-11-20') => pay(db, id, { payer: parent(id), paidOn: on, method: 'tunai', by: 'kasir.pnk', items, received, toBalance: true })
  const all = (id) => of(id).map((v) => ({ invoiceId: v.id, amount: v.owed })), owing = (id) => of(id).reduce((a, v) => a + v.owed, 0)
  cash(3, all(3), owing(3) + 100000) // paid with a round sum: the rest is balance
  cash(8, [], 300000, '2026-11-18') // a deposit without an invoice
  cash(7, all(7), owing(7) + 50000); // its excess is spent below, so this receipt cannot be voided
  const next = of(6)[0] || of(4)[0]
  creditNote(db, db.lines.find((l) => l.invoiceId === next.id).id, 25000, 'Dua pertemuan libur', 'admin', '2026-11-21')
  issue(db, db.students.find((s) => s.id === 7), [{ due: '2026-11-30', amount: 50000, text: 'Try out November', category: 'Try out', programId: 1 }], '2026-11-21') // paid from the balance at once
  // Requests: one open in each branch, one lapsed, one with a waiting transfer.
  const ask = (id, on, code) => sendBill(db, id, nov(id).map((v) => v.id), on, code)
  const free = db.students.filter((s) => s.branchId === 1 && s.status === 'aktif' && ![11, 12, 3, 7, 8].includes(s.id) && nov(s.id).length && nov(s.id).every((v) => !v.paid && v.owed === v.total)).map((s) => s.id)
  const waru = db.students.filter((s) => s.branchId === 2 && s.status === 'aktif' && nov(s.id).length && nov(s.id).every((v) => !v.paid)).map((s) => s.id)
  ask(free[0], '2026-11-22', 217); const w = ask(free[1], '2026-11-21', 484); ask(waru[0], '2026-11-22', 351); ask(waru[1], '2026-10-20', 88)
  pay(db, w.studentId, { payer: parent(w.studentId), paidOn: '2026-11-23', method: 'transfer', by: 'kasir.pnk', requestId: w.id, items: w.invoices, received: w.payable })
  // Transferred by one parent, then paid in cash by the other: verifying sends the money to the balance.
  const twice = free[2], items = nov(twice).map((v) => ({ invoiceId: v.id, amount: v.owed }))
  if (twice) { pay(db, twice, { payer: parent(twice), paidOn: '2026-11-22', method: 'transfer', by: 'kasir.pnk', items, received: items.reduce((a, i) => a + i.amount, 0) }); cash(twice, items, undefined, '2026-11-23') }
}

/** Packages with sessions left, used up and in debt; visits, those of October billed. Dates are written as `MM-DD:status:start`. */
function seedPhaseC(db) {
  const auto = db.settings.autoApplyBalance; db.settings.autoApplyBalance = false // the balances of phase B stay as they are
  const join = (studentId, programId, itemId, on, start, marks) => {
    const s = db.students.find((x) => x.id === studentId), by = s.branchId === 1 ? 'kasir.pnk' : 'admin.wru'
    const settle = (invoices, paidOn) => invoices.length && pay(db, studentId, { payer: s.parentName, paidOn, method: 'tunai', by, items: invoices.map((v) => ({ invoiceId: v.id, amount: v.owed })) })
    db.today = on // a package counts from the day it is paid
    const { enrollment, invoices } = enroll(db, studentId, programId, { startOn: on, itemIds: [itemId], issuedOn: on }); settle(invoices, on)
    marks.split(' ').forEach((m) => { const [d, status = 'hadir', at = start] = m.split(':'); db.lessons.push({ id: db.next.lesson++, enrollmentId: enrollment.id, date: `2026-${d}`, start: parseHm(at), status, teacherId: s.teacherId, note: status === 'izin' ? 'Sakit, kabar lewat WA' : '', by: db.teachers.find((t) => t.id === s.teacherId)?.username || by, lineId: null }) })
    cover(db, enrollment.id)
    return { enrollment, s, settle }
  }
  join(7, 4, 8, '2026-10-06', '13.30', '10-06 10-13 10-20 10-27:alpa 11-03:izin 11-10 11-17') // 2 left, until 5 December
  join(3, 4, 8, '2026-10-20', '14.30', '10-20 10-23 10-27 10-30 11-03 11-06 11-10:izin 11-13 11-17 11-20') // the last one is a debt
  join(4, 4, 9, '2026-10-06', '15.30', '10-06 10-13 10-20 10-27 11-03 11-10 11-12:hadir:16.00 11-17 11-19:hadir:16.00') // owes more than its package holds
  join(19, 4, 8, '2026-11-04', '14.00', '11-04 11-11 11-18')
  const daily = join(14, 5, 10, '2026-10-15', '17.00', '10-20 10-27 11-03 11-05:hadir:15.00 11-10:izin 11-12:hadir:15.00 11-17')
  daily.settle(issue(db, daily.s, pending(db, daily.enrollment, '2026-11', '2026-11-01', { existing: 0, noPrice: [] }), '2026-11-01'), '2026-11-06')
  db.today = START; db.settings.autoApplyBalance = auto
}

// ---- programs, invoices and payments (SPEC §6). Months are 'YYYY-MM'.
const fail = (text) => { throw new Error(text) }
const rupiah = (n) => 'Rp ' + n.toLocaleString('id-ID')
const mIndex = (ym) => +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1
const mAdd = (ym, k) => { const i = mIndex(ym) + k; return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}` }
const mLabel = (ym) => `${MONTHS[+ym.slice(5, 7)]} ${ym.slice(0, 4)}`
const mDays = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()
const dueIn = (ym, day) => `${ym}-${String(Math.min(day, mDays(ym))).padStart(2, '0')}`
const byDue = (a, b) => a.dueOn.localeCompare(b.dueOn) || a.id - b.id
const priceFor = (db, itemId, grade, ym) => db.prices.filter((x) => x.itemId === itemId && x.min <= grade && grade <= x.max && x.from <= ym).sort((a, b) => b.from.localeCompare(a.from))[0]?.amount ?? null

/** What one fee asks for in month `ym`. The key comes from the calendar, never from counting lines (SPEC §6.3). */
function periodsIn(db, fee, startOn, ym) {
  const k = mIndex(ym) - mIndex(startOn), p = fee.params, step = db.settings.rounding, day = p.dueDay || +startOn.slice(8)
  if (k < 0) return []
  if (fee.plan === 'one_time') return k === 0 ? [{ key: 'once', due: startOn, amount: fee.amount, text: fee.name }] : []
  if (fee.plan === 'recurring') {
    if (k % p.interval || (p.periods && k / p.interval >= p.periods)) return []
    const price = fee.nextFrom && ym >= fee.nextFrom ? fee.nextAmount : fee.amount
    let amount = price, text = `${fee.name} ${mLabel(ym)}${p.interval > 1 ? ` – ${mLabel(mAdd(ym, p.interval - 1))}` : ''}`
    if (k === 0 && p.prorate && startOn.slice(8) !== '01' && price != null) {
      const days = Array.from({ length: p.interval }, (_, i) => mDays(mAdd(ym, i))).reduce((a, b) => a + b, 0), left = days - +startOn.slice(8) + 1
      amount = Math.floor(price * left / days / step) * step; text += ` (prorata ${left}/${days} hari)`
    }
    return [{ key: ym, due: dueIn(ym, day), amount, text }]
  }
  // The first package is due at the start; later ones are ordered (S.refill). Visits have no period of their own: see pending().
  if (fee.plan === 'credit') return k === 0 ? [{ key: 'topup-1', due: startOn, amount: fee.amount, text: fee.name }] : []
  if (fee.plan === 'usage') return []
  const rest = fee.amount - p.dp, part = Math.floor(rest / p.count / step) * step, first = p.dp ? 1 : 0, out = []
  if (p.dp && k === 0) out.push({ key: 'dp', due: startOn, amount: fee.amount == null ? null : p.dp, text: `${fee.name}, DP` })
  const n = k / p.interval - first + 1
  if (Number.isInteger(n) && n >= 1 && n <= p.count) out.push({ key: `cicil-${n}`, due: dueIn(ym, day), amount: fee.amount == null ? null : n === p.count ? rest - part * (p.count - 1) : part, text: `${fee.name}, cicilan ${n} dari ${p.count}` })
  return out
}

/** Discount of a fee in month `ym`: percents first (added, rounded down), then fixed amounts, never more than the price (SPEC §6.9). */
function cutFor(list, amount) {
  const pct = Math.min(100, list.filter((d) => d.kind === 'percent').reduce((a, d) => a + d.value, 0)), fixed = list.filter((d) => d.kind === 'fixed').reduce((a, d) => a + d.value, 0)
  return Math.min(amount, Math.floor(amount * pct / 100) + fixed)
}
const discountsIn = (db, feeId, ym) => db.feeDiscounts.filter((d) => d.feeId === feeId && d.from <= ym && (!d.to || d.to >= ym))
function attachDiscount(db, feeId, discountId, from, to) {
  const d = db.discounts.find((x) => x.id === discountId)
  if (!d?.active) fail('Diskon ini sudah nonaktif.')
  if (!from) fail('Bulan pertama wajib diisi.')
  if (to && to < from) fail('Bulan terakhir tidak boleh sebelum bulan pertama.')
  if (db.feeDiscounts.some((x) => x.feeId === feeId && x.discountId === discountId && (!x.to || x.to >= from) && (!to || x.from <= to))) fail('Diskon ini sudah terpasang di bulan yang sama.')
  db.feeDiscounts.push({ id: db.next.feeDiscount++, feeId, discountId, name: d.name, kind: d.kind, value: d.value, from, to: to || null }) // kind and value are copies
}
/** A recurring period is skipped when its first day is in a leave, whenever it is generated (SPEC §6.10). */
const onLeave = (db, enrollmentId, day) => db.pauses.some((p) => p.enrollmentId === enrollmentId && p.fromOn <= day && (!p.toOn || p.toOn >= day))

/** Writes one invoice per due date for a student (SPEC §6.4). New invoices use the balance at once when so set (SPEC §6.11). */
function issue(db, student, drafts, issuedOn) {
  const branch = db.branches.find((b) => b.id === student.branchId), made = []
  for (const due of [...new Set(drafts.map((d) => d.due))].sort()) {
    const lines = drafts.filter((d) => d.due === due), y = issuedOn.slice(0, 4), ck = `INV-${branch.id}-${y}`
    db.counters[ck] = (db.counters[ck] || 0) + 1
    const total = lines.reduce((a, l) => a + l.amount - (l.discount || 0), 0)
    const inv = { id: db.next.invoice++, number: `INV/${branch.code}/${y}/${String(db.counters[ck]).padStart(6, '0')}`, branchId: branch.id, studentId: student.id, issuedOn, dueOn: due, total, paid: 0, owed: total, voided: false, reason: '' }
    db.invoices.push(inv); made.push(inv)
    // A late fee has no enrollment fee and no key (SPEC §6.13).
    lines.forEach((l) => db.lines.push({ id: db.next.line++, invoiceId: inv.id, feeId: l.fee?.id ?? null, programId: l.fee?.programId ?? l.programId ?? null, key: l.key ?? null, category: l.fee?.category ?? l.category, plan: l.fee?.plan ?? null, text: l.text, price: l.amount, discount: l.discount || 0, amount: l.amount - (l.discount || 0), holds: true, sessions: l.sessions ?? (l.fee?.plan === 'credit' ? l.fee.params.sessions : null) }))
    lines.forEach((l, i) => l.lessons?.forEach((x) => { x.lineId = db.lines.at(i - lines.length).id })) // billed: locked from now on
    settleLots(db, inv) // an invoice of Rp 0 is settled at once
    if (lines[0].lateOf) inv.lateOf = lines[0].lateOf
  }
  if (db.settings.autoApplyBalance) for (const inv of made) { const n = Math.min(balanceOf(db, student.id), inv.owed); if (n > 0) useBalance(db, student.id, [{ invoiceId: inv.id, amount: n }], 'sistem', issuedOn) }
  return made
}
/** Lines of the month that no live line holds yet; reports fees without a price. */
function pending(db, enrollment, ym, issuedOn, res) {
  const s = db.students.find((x) => x.id === enrollment.studentId), out = []
  db.fees.filter((f) => f.enrollmentId === enrollment.id).forEach((fee) => {
    if (fee.plan === 'installment' ? fee.waived : fee.plan === 'recurring' && (enrollment.status !== 'aktif' || onLeave(db, enrollment.id, `${ym}-01`))) return
    if (fee.amount == null) fee.amount = priceFor(db, fee.itemId, s.grade, ym) // takes the list price at the first run that finds one
    if (fee.plan === 'usage') { const d = visitsDue(db, fee, ym); if (d) (d.amount == null ? res.noPrice.push(s.name) : out.push({ ...d, due: addDays(issuedOn, fee.params.dueAfterDays), fee })); return }
    periodsIn(db, fee, enrollment.startOn, ym).forEach((d) => {
      if (db.lines.some((l) => l.feeId === fee.id && l.key === d.key && l.holds)) return res.existing++
      if (d.amount == null) return res.noPrice.push(s.name)
      out.push({ ...d, due: d.due < issuedOn ? issuedOn : d.due, fee, discount: fee.plan === 'one_time' ? 0 : cutFor(discountsIn(db, fee.id, ym), d.amount) })
    })
  })
  return out
}
/** Idempotent: a second run finds every key taken. */
function generate(db, branchId, ym, issuedOn) {
  const res = { created: 0, existing: 0, noPrice: [] }
  db.students.filter((s) => !s.archived && (!branchId || s.branchId === branchId) && db.branches.find((b) => b.id === s.branchId).active).forEach((s) => {
    const drafts = db.enrollments.filter((e) => e.studentId === s.id).flatMap((e) => pending(db, e, ym, issuedOn, res))
    res.created += issue(db, s, drafts, issuedOn).length
  })
  return res
}
/** Copies the plan and the price, then issues what is due from the start (SPEC §6.2). `discount` lowers the one-time fees. */
function enroll(db, studentId, programId, { startOn, itemIds, issuedOn, discount = 0, discounts = {}, issue: now = true }) {
  const s = db.students.find((x) => x.id === studentId)
  if (db.enrollments.some((e) => e.studentId === studentId && e.programId === programId && e.status === 'aktif')) fail('Siswa sudah terdaftar di program ini.')
  const chosen = db.items.filter((i) => i.programId === programId && itemIds.includes(i.id)), ym = startOn.slice(0, 7)
  if (chosen.filter((i) => i.plan === 'credit').length > 1) fail('Pilih satu paket sesi saja.')
  const once = chosen.filter((i) => i.plan === 'one_time').reduce((a, i) => a + (priceFor(db, i.id, s.grade, ym) || 0), 0)
  if (discount > once) fail('Diskon melebihi biaya pendaftaran.')
  const e = { id: db.next.enrollment++, studentId, programId, branchId: s.branchId, startOn, endOn: null, status: 'aktif' }
  db.enrollments.push(e)
  chosen.forEach((i) => db.fees.push({ id: db.next.fee++, enrollmentId: e.id, itemId: i.id, programId, name: i.name, category: i.category, plan: i.plan, params: i.params, amount: priceFor(db, i.id, s.grade, ym), nextAmount: null, nextFrom: null, waived: false }))
  Object.entries(discounts).forEach(([itemId, id]) => { const fee = db.fees.find((f) => f.enrollmentId === e.id && f.itemId === +itemId); if (fee) attachDiscount(db, fee.id, id, ym, null) })
  if (!now) return { enrollment: e, invoices: [], noPrice: [] }
  const res = { existing: 0, noPrice: [] }, drafts = pending(db, e, ym, issuedOn, res)
  drafts.filter((d) => d.fee.plan === 'one_time').forEach((d) => { d.discount = Math.min(discount, d.amount); discount -= d.discount })
  return { enrollment: e, invoices: issue(db, s, drafts, issuedOn), noPrice: res.noPrice }
}
/** What is paid at registration: one-time fees, then the DP and the first package (SPEC §4.1). A payment fills an invoice in the same order. */
const payRank = (l) => l.key === 'once' ? 0 : l.key === 'dp' || l.key === 'topup-1' ? 1 : 2, upfront = (l) => payRank(l) < 2
/** Money allocated to a line, less what a credit note sent back to the balance. */
const paidOnLine = (db, lineId) => db.allocations.filter((a) => a.lineId === lineId && !a.voided).reduce((a, x) => a + x.amount, 0) - liveNotes(db, lineId).reduce((a, n) => a + n.toBalance, 0)
const liveNotes = (db, lineId) => db.notes.filter((n) => n.lineId === lineId && !n.voided)
const creditedOn = (db, lineId) => liveNotes(db, lineId).reduce((a, n) => a + n.amount, 0)
const openOn = (db, l) => l.amount - creditedOn(db, l.id) - paidOnLine(db, l.id)
/** Fills an invoice's lines in order and returns the amounts per fee category. `from` is { paymentId } or { balanceId }. */
function allocate(db, inv, amount, from, cats = {}) {
  let left = amount
  db.lines.filter((l) => l.invoiceId === inv.id).sort((a, b) => payRank(a) - payRank(b) || a.id - b.id).forEach((l) => {
    const open = openOn(db, l), take = Math.min(open, left)
    if (take <= 0) return
    left -= take; cats[l.category] = (cats[l.category] || 0) + take
    db.allocations.push({ id: db.next.allocation++, ...from, lineId: l.id, invoiceId: inv.id, amount: take, after: open - take, voided: false })
  })
  inv.paid += amount; inv.owed -= amount
  touch(db, inv.id); settleLots(db, inv)
  return cats
}
/**
 * One payment is one receipt, whatever it covers; one cash entry per fee category (SPEC §6.6). `received` above the chosen
 * amounts goes to the balance. With verification on a transfer only waits: its amounts are kept in `plan` (SPEC §6.12).
 */
function pay(db, studentId, { payer, paidOn, method, by, items, received, toBalance, requestId = null, verified }) {
  const request = requestId && db.requests.find((q) => q.id === requestId), chosen = items.reduce((a, i) => a + i.amount, 0), amount = received ?? chosen
  if (!items.length && !(amount > 0 && toBalance)) fail('Pilih minimal satu tagihan, atau simpan uangnya ke saldo.')
  const picked = items.map((i) => ({ ...i, inv: db.invoices.find((v) => v.id === i.invoiceId && v.studentId === studentId) }))
  picked.forEach(({ inv, amount: n }) => {
    if (inv.voided) fail('Tagihan dibatalkan.')
    if (!inv.owed) fail('Tagihan ini sudah lunas.')
    if (!(n >= 1) || n > inv.owed) fail('Nominal harus antara Rp 1 dan sisa tagihan.')
  })
  if (amount < chosen) fail(`Uang yang diterima kurang ${rupiah(chosen - amount)} dari nominal yang dibagi ke tagihan.`)
  if (amount > chosen && !toBalance && !request) fail(`Ada kelebihan ${rupiah(amount - chosen)}. Centang "Simpan kelebihan ke saldo" atau ubah nominalnya.`)
  const s = db.students.find((x) => x.id === studentId)
  const p = { id: db.next.payment++, studentId, branchId: s.branchId, number: null, token: null, payer, paidOn, method, by, amount, status: 'menunggu', plan: items.map(({ invoiceId, amount: n }) => ({ invoiceId, amount: n })), requestId,
    codeIncome: 0, verifiedBy: null, verifiedAt: null, rejectReason: '', sentAt: null, voided: false, voidReason: '' }
  db.payments.push(p)
  return method === 'transfer' && db.settings.verifyTransfers && !verified ? p : receive(db, p)
}
/** The moment money counts: allocations, balance, number, token and cash entries, all at once. What no longer fits goes to the balance. */
function receive(db, p) {
  const branch = db.branches.find((b) => b.id === p.branchId), [y, m] = p.paidOn.split('-'), ck = `${branch.id}-${y}-${m}`, cats = {}
  db.counters[ck] = (db.counters[ck] || 0) + 1
  Object.assign(p, { status: 'diterima', number: `KW/${branch.code}/${y}/${m}/${String(db.counters[ck]).padStart(4, '0')}`,
    token: Array.from({ length: 22 }, (_, i) => 'abcdefghijkmnpqrstuvwxyz23456789'[(p.id * 31 + i * 17 + db.counters[ck] * 7) % 32]).join('') })
  const request = p.requestId && db.requests.find((q) => q.id === p.requestId)
  if (request) request.status = 'terpakai'
  let left = p.amount
  p.plan.forEach(({ invoiceId, amount }) => { const inv = db.invoices.find((v) => v.id === invoiceId), n = Math.min(amount, inv.voided ? 0 : inv.owed, left); if (n > 0) { allocate(db, inv, n, { paymentId: p.id }, cats); left -= n } })
  if (request?.code && db.settings.uniqueCodePolicy === 'pendapatan') { p.codeIncome = Math.min(left, request.code); left -= p.codeIncome; if (p.codeIncome) cats['Pendapatan lain'] = p.codeIncome }
  if (left > 0) { cats['Saldo siswa'] = left; ledger(db, p.studentId, left, 'lebih', { paymentId: p.id, by: p.by, at: p.paidOn, note: p.plan.length ? 'Kelebihan bayar' : 'Setoran' }) }
  const name = db.students.find((x) => x.id === p.studentId).name
  Object.entries(cats).forEach(([category, amount]) => db.cash.push({ id: db.next.cash++, branchId: branch.id, date: p.paidOn, type: 'masuk', category, amount, note: `${category}, ${name} (${p.number})`, source: 'pembayaran', sourceId: p.id, voided: false }))
  return p
}

// ---- balance, credit notes and refunds (SPEC §6.11)
const balanceOf = (db, studentId) => db.balance.filter((b) => b.studentId === studentId).reduce((a, b) => a + b.delta, 0)
/** Append only: an undo adds the opposite row. */
function ledger(db, studentId, delta, kind, extra) {
  if (balanceOf(db, studentId) + delta < 0) fail('Saldo tidak cukup.')
  const row = { id: db.next.balance++, studentId, branchId: db.students.find((s) => s.id === studentId).branchId, delta, kind, ...extra }
  db.balance.push(row)
  return row
}
/** One ledger row per invoice, so each use can be undone alone. No cash entry: the cash came in with the payment. */
function useBalance(db, studentId, items, by, at) {
  if (!items.length) fail('Pilih minimal satu tagihan.')
  if (items.reduce((a, i) => a + i.amount, 0) > balanceOf(db, studentId)) fail('Saldo tidak cukup.')
  const picked = items.map((i) => ({ ...i, inv: db.invoices.find((v) => v.id === i.invoiceId && v.studentId === studentId) }))
  picked.forEach(({ inv, amount }) => { if (!(amount >= 1) || amount > inv.owed) fail('Nominal harus antara Rp 1 dan sisa tagihan.') })
  picked.forEach(({ inv, amount }) => allocate(db, inv, amount, { balanceId: ledger(db, studentId, -amount, 'pakai', { invoiceId: inv.id, by, at, note: inv.number }).id }))
}
/** Takes allocations back: the amounts are owed again. Refused while a credit note moved part of that money to the balance. */
function release(db, allocations) {
  if (allocations.some((a) => liveNotes(db, a.lineId).some((n) => n.toBalance))) fail('Tagihan ini punya nota kredit yang sudah masuk saldo. Batalkan nota kreditnya dulu.')
  keepUsedLots(db, allocations.map((a) => a.lineId))
  allocations.forEach((a) => { a.voided = true; const v = db.invoices.find((x) => x.id === a.invoiceId); v.paid -= a.amount; v.owed += a.amount; touch(db, v.id); settleLots(db, v) })
}
/** Lowers what is owed first; only the part already paid goes to the balance. total = paid + owed + credited, always. */
function creditNote(db, lineId, amount, reason, by, at, sessions = 0) {
  const l = db.lines.find((x) => x.id === lineId), v = db.invoices.find((x) => x.id === l.invoiceId)
  if (v.voided) fail('Tagihan dibatalkan.')
  if (!(amount >= 1)) fail('Nominal minimal Rp 1.')
  if (amount > l.amount - creditedOn(db, l.id)) fail('Nominal melebihi nilai tagihan ini.')
  if (sessions > unusedOn(db, l)) fail(`Paling banyak ${unusedOn(db, l)} sesi yang belum dipakai.`)
  const toBalance = amount - Math.min(amount, openOn(db, l)), n = { sessions, id: db.next.note++, lineId, invoiceId: v.id, studentId: v.studentId, amount, toBalance, reason, by, at, voided: false, voidReason: '' }
  db.notes.push(n); v.owed -= amount - toBalance; v.paid -= toBalance; touch(db, v.id); settleLots(db, v)
  if (toBalance) ledger(db, v.studentId, toBalance, 'nota', { noteId: n.id, by, at, note: `Nota kredit ${v.number}` })
  return n
}

// ---- transfer requests with a unique code (SPEC §6.12)
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
const waitingFor = (db, invoiceId) => db.payments.find((p) => p.status === 'menunggu' && p.plan.some((i) => i.invoiceId === invoiceId))
const reservedBy = (db, requestId) => db.payments.find((p) => p.requestId === requestId && p.status === 'menunggu')
/** What is owed on this invoice changed: an open request that names it no longer asks for the right sum. */
function touch(db, invoiceId) { db.requests.filter((q) => q.status === 'terbuka' && q.invoices.some((i) => i.invoiceId === invoiceId && i.amount !== db.invoices.find((v) => v.id === invoiceId).owed)).forEach((q) => { q.status = 'batal' }) }
/** No job for lapsed requests: whoever looks for a code closes them first. One with a waiting transfer stays. */
const lapse = (db, today) => db.requests.filter((q) => q.status === 'terbuka' && q.expiresOn < today && !reservedBy(db, q.id)).forEach((q) => { q.status = 'kedaluwarsa' })
/** Same invoices and sums: the same request and code. Otherwise a new one, which cancels older requests for any of them. */
function sendBill(db, studentId, invoiceIds, today, start = 1 + Math.floor(Math.random() * 999)) {
  if (!invoiceIds.length) fail('Pilih minimal satu tagihan.')
  lapse(db, today)
  const invoices = invoiceIds.map((id) => ({ invoiceId: id, amount: db.invoices.find((v) => v.id === id).owed })).sort((a, b) => a.invoiceId - b.invoiceId), key = JSON.stringify(invoices)
  const same = db.requests.find((q) => q.status === 'terbuka' && JSON.stringify(q.invoices) === key)
  if (same) return Object.assign(same, { reused: true })
  db.requests.filter((q) => q.status === 'terbuka' && q.invoices.some((i) => invoiceIds.includes(i.invoiceId))).forEach((q) => { q.status = 'batal' })
  const amount = invoices.reduce((a, i) => a + i.amount, 0), taken = new Set(db.requests.filter((q) => q.status === 'terbuka' && q.code).map((q) => q.payable)) // every branch: they may share an account
  let code = null
  if (!db.allCodesTaken) for (let i = 0; i < 999 && !code; i++) { const c = (start - 1 + i) % 999 + 1; if (!taken.has(amount + c)) code = c }
  const q = { id: db.next.request++, branchId: db.students.find((s) => s.id === studentId).branchId, studentId, invoices, amount, code, payable: amount + (code || 0), status: 'terbuka', sentOn: today, expiresOn: addDays(today, 30) }
  db.requests.push(q)
  return q
}

// ---- late fee (SPEC §6.13): one per invoice, ever; not while a transfer for it waits to be verified
function runLateFees(db, today) {
  const { lateFee, graceDays, lateFeeSince } = db.settings
  if (!lateFee) return 0
  const due = db.invoices.filter((v) => !v.voided && v.owed > 0 && !v.lateOf && v.dueOn >= lateFeeSince && addDays(v.dueOn, graceDays) < today
    && !db.invoices.some((x) => x.lateOf === v.id) && !waitingFor(db, v.id) && !db.students.find((s) => s.id === v.studentId).archived)
  due.forEach((v) => issue(db, db.students.find((s) => s.id === v.studentId), [{ due: today, amount: lateFee, text: `Denda keterlambatan ${v.number}`, category: 'Denda', lateOf: v.id }], today))
  return due.length
}

// ---- student attendance, session packages and visits (SPEC §6.14–§6.16)
const feeBy = (db, enrollmentId, plan) => db.fees.find((f) => f.enrollmentId === enrollmentId && f.plan === plan)
/** Whether a lesson takes a session ('credit') or counts as a visit ('usage'). `izin` never does. */
function counts(db, x, plan) { const f = feeBy(db, x.enrollmentId, plan); return !!f && (x.status === 'hadir' || (x.status === 'alpa' && !!(f.params.absentUses || f.params.absentCounts))) }
const byWhen = (a, b) => a.date.localeCompare(b.date) || a.start - b.start
/** The debt is not stored: it is the lessons that should have taken a session and have none, oldest first. */
const debtsOf = (db, enrollmentId) => db.lessons.filter((x) => x.enrollmentId === enrollmentId && counts(db, x, 'credit') && !db.uses.some((u) => u.lessonId === x.id)).sort(byWhen)
const cancelledOn = (db, lineId) => liveNotes(db, lineId).reduce((a, n) => a + (n.sessions || 0), 0)
const lotUses = (db, lot) => db.uses.filter((u) => u.lotId === lot.id).length
const freeIn = (db, lot) => lot.sessions - cancelledOn(db, lot.lineId) - lotUses(db, lot)
/** Sessions of a package line that a credit note may still cancel, granted already or not. */
function unusedOn(db, l) { const lot = db.lots.find((x) => x.lineId === l.id); return lot ? freeIn(db, lot) : (l.sessions || 0) - cancelledOn(db, l.id) }
/** Whoever changes a lesson or a lot calls this: free sessions pay the oldest debts, from the lot that expires first and was still valid on the lesson's day. */
function cover(db, enrollmentId) {
  const lots = db.lots.filter((x) => x.enrollmentId === enrollmentId).sort((a, b) => (a.expiresOn || '9999').localeCompare(b.expiresOn || '9999') || a.id - b.id)
  debtsOf(db, enrollmentId).forEach((x) => { const lot = lots.find((o) => freeIn(db, o) > 0 && (!o.expiresOn || x.date <= o.expiresOn)); if (lot) db.uses.push({ lessonId: x.id, lotId: lot.id }) })
}
/** A package line gives its sessions once nothing is owed on it, and loses them again when that ends. */
function settleLots(db, inv) {
  db.lines.filter((l) => l.invoiceId === inv.id && l.plan === 'credit').forEach((l) => {
    const lot = db.lots.find((x) => x.lineId === l.id), paid = !inv.voided && openOn(db, l) <= 0, fee = db.fees.find((f) => f.id === l.feeId)
    if (paid && !lot) db.lots.push({ id: db.next.lot++, lineId: l.id, enrollmentId: fee.enrollmentId, sessions: l.sessions, grantedOn: db.today, expiresOn: fee.params.expiresDays ? addDays(db.today, fee.params.expiresDays) : null })
    if (!paid && lot) db.lots.splice(db.lots.indexOf(lot), 1)
    cover(db, fee.enrollmentId)
  })
}
/** Checked before anything changes: a package whose sessions were used stays paid (SPEC §6.8). */
function keepUsedLots(db, lineIds) {
  const n = db.lots.filter((x) => lineIds.includes(x.lineId)).reduce((a, x) => a + lotUses(db, x), 0)
  if (n) fail(`Paket sesi dari kwitansi ini sudah dipakai ${n} sesi. Batalkan kehadirannya dulu, atau buat nota kredit untuk sisa sesinya.`)
}
/** Every visit not billed yet, dated before month `ym`: also one entered after its own month was billed. */
function visitsDue(db, fee, ym) {
  const last = mAdd(ym, -1), list = db.lessons.filter((x) => x.enrollmentId === fee.enrollmentId && !x.lineId && counts(db, x, 'usage') && x.date.slice(0, 7) <= last)
  if (!list.length) return null
  let key = last; for (let n = 2; db.lines.some((l) => l.feeId === fee.id && l.key === key && l.holds); n++) key = `${last}#${n}`
  const months = [...new Set(list.map((x) => x.date.slice(0, 7)))].sort().reverse(), amount = fee.amount == null ? null : fee.amount * list.length
  return { key, amount, discount: amount ? cutFor(discountsIn(db, fee.id, last), amount) : 0, lessons: list, text: `${fee.name}: ${months.map((m) => `${list.filter((x) => x.date.startsWith(m)).length} kunjungan ${MONTHS[+m.slice(5)]}`).join(', ')}` }
}
const unpaidPack = (db, fee) => db.lines.filter((l) => l.feeId === fee.id && openOn(db, l) > 0).map((l) => db.invoices.find((v) => v.id === l.invoiceId)).find((v) => !v.voided)
/** The next `topup-n`; n follows the highest key ever used. `extra` turns it into a line about a debt only. */
function packLine(db, fee, extra) {
  if (unpaidPack(db, fee)) fail('Masih ada paket yang belum dibayar.')
  if (fee.amount == null) fail('Harga paket belum diatur.')
  const n = 1 + Math.max(0, ...db.lines.filter((l) => l.feeId === fee.id).map((l) => +l.key.split('-')[1])), ym = db.today.slice(0, 7)
  return { fee, key: `topup-${n}`, due: db.today, text: `${fee.name}, ke-${n}`, amount: fee.amount, discount: cutFor(discountsIn(db, fee.id, ym), fee.amount), ...extra }
}

// QR token: a stand-in for HMAC(branch secret, window) so the kiosk tab and the teacher tab agree (SPEC §8.1).
const WINDOW = 30
const windowNow = () => Math.floor(Date.now() / 1000 / WINDOW)
function hash(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
const token = (branchId, w) => (hash(`secret-${branchId}:${w}`).toString(32) + hash(`x${branchId}:${w}`).toString(32)).slice(0, 10).toUpperCase()
const code = (branchId, w) => String(hash(`code-${branchId}:${w}`) % 1000000).padStart(6, '0')

const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.students) return v } catch {} return seed() }
const db = load(), TODAY = db.today
const save = () => localStorage.setItem(KEY, JSON.stringify(db))
save()

const ui = JSON.parse(localStorage.getItem(KEY + '-ui') || '{"role":"cabang","branch":1}')
const saveUi = () => localStorage.setItem(KEY + '-ui', JSON.stringify(ui))

// Kiosk devices (SPEC §8.4): a screen opens /kiosk with no login, shows a pairing code, and a branch admin enters it.
// A real kiosk keeps a secret in an httpOnly cookie and the server stores only its hash; here the cookie is the key
// KC and the hash is the secret itself. Kept in a key of their own so data saved by older prototypes still loads.
const KK = KEY + '-kiosk', KC = KEY + '-kiosk-cookie'
const PAIR_TTL = 10 * 60 * 1000, PAIR_CAP = 100
const PAIR_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0/O, 1/I/L
const kioskSeed = () => ({ next: 2, pairings: [], devices: [
  { id: 1, branchId: 1, name: 'Meja depan', secret: 'seed', approvedBy: 'kasir.pnk', createdAt: '2026-11-17T01:10:00Z', lastSeenAt: '2026-11-23T10:02:00Z', revokedAt: null }] })
const kk = (() => { try { const v = JSON.parse(localStorage.getItem(KK)); if (v && v.devices) return v } catch {} return kioskSeed() })()
const saveKk = () => localStorage.setItem(KK, JSON.stringify(kk))
const syncKk = () => { try { const v = JSON.parse(localStorage.getItem(KK)); if (v && v.devices) Object.assign(kk, v) } catch {} } // another tab may have written
const agentLabel = (ua) => `${/Firefox/.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Peramban'} di ${/Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : 'Linux'}`
const randomHex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('')
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
if (!localStorage.getItem(KK)) saveKk()

window.S = {
  db, save, TODAY, START, NOW_MIN, LEVELS, DAYS, MONTHS, WINDOW, level, gradeLabel, hm, parseHm,
  reset() { [KEY, KK, KC].forEach((k) => localStorage.removeItem(k)); location.reload() },
  /** The prototype's viewer: 'pusat' sees every branch (branch 0 = all), 'cabang' is the admin of branch 1. */
  get role() { return ui.role }, set role(r) { ui.role = r; if (r === 'cabang') ui.branch = 1; saveUi() },
  get branch() { return ui.role === 'cabang' ? 1 : ui.branch }, set branch(b) { ui.branch = b; saveUi() },
  me: { pusat: 'admin', cabang: 'kasir.pnk', guru: 'g001' },
  inScope(branchId) { return !this.branch || branchId === this.branch },
  branchName(id) { return db.branches.find((b) => b.id === id)?.name || '-' },
  student: (id) => db.students.find((s) => s.id === id),
  teacher: (id) => db.teachers.find((t) => t.id === id),
  quota: 6,
  load(teacherId) { return db.students.filter((s) => s.teacherId === teacherId && s.status === 'aktif' && !s.archived).length },
  /** null when the teacher may take the student, else the message the server would answer (SPEC §4.4). */
  canAssign(teacherId, studentId) {
    const t = this.teacher(teacherId), s = this.student(studentId)
    if (!t.active) return `Guru ${t.name} tidak aktif.`
    if (!t.branches.includes(s.branchId)) return `Guru ${t.name} tidak mengajar di ${this.branchName(s.branchId)}.`
    if (!t.levels.includes(level(s.grade))) return `Guru ${t.name} (${t.levels.join('/')}) tidak mengajar jenjang ${level(s.grade)}.`
    const n = db.students.filter((x) => x.teacherId === teacherId && x.id !== studentId && x.status === 'aktif' && !x.archived).length
    if (n >= this.quota) return `Kuota guru ${t.name} sudah penuh (${this.quota} siswa aktif).`
    return null
  },
  /** Auto-assign proposal: SMA, SMP, TK, SD; the eligible teacher with the fewest students, ties by name. */
  autoPlan(branchId) {
    const load = Object.fromEntries(db.teachers.map((t) => [t.id, this.load(t.id)]))
    const plan = [], left = []
    for (const lv of ['SMA', 'SMP', 'TK', 'SD']) {
      db.students.filter((s) => s.branchId === branchId && s.status === 'aktif' && !s.archived && !s.teacherId && level(s.grade) === lv).forEach((s) => {
        const t = db.teachers.filter((t) => t.active && t.branches.includes(branchId) && t.levels.includes(lv) && load[t.id] < this.quota)
          .sort((a, b) => load[a.id] - load[b.id] || a.name.localeCompare(b.name))[0]
        if (t) { load[t.id]++; plan.push({ student: s, teacher: t, filled: load[t.id] }) } else left.push(s)
      })
    }
    return { plan, left }
  },
  /** First session that overlaps for the same teacher (any branch) or the same student (SPEC §5). */
  conflict(x, ignoreId) {
    return db.sessions.find((o) => o.id !== ignoreId && o.weekday === x.weekday && o.start < x.end && x.start < o.end
      && (o.teacherId === x.teacherId || (x.studentId && o.studentId === x.studentId)))
  },
  mAdd, mLabel, dueIn, byDue,
  /** Program of the viewer's branch: its own ones and those for all branches. */
  programsFor: (branchId) => db.programs.filter((p) => p.active && (!p.branchId || p.branchId === branchId)),
  program: (id) => db.programs.find((p) => p.id === id),
  itemsOf: (programId) => db.items.filter((i) => i.programId === programId && i.active),
  priceFor: (itemId, grade, ym) => priceFor(db, itemId, grade, ym),
  planText(plan, p) {
    const every = p.interval === 1 ? 'tiap bulan' : `tiap ${p.interval} bulan`, due = p.dueDay ? (p.dueDay === 31 ? 'akhir bulan' : `tanggal ${p.dueDay}`) : 'tanggal mulai'
    return plan === 'one_time' ? 'Sekali, saat mulai' : plan === 'recurring' ? `Berkala ${every}${p.periods ? `, ${p.periods} kali` : ''}, jatuh tempo ${due}${p.prorate ? ', prorata di awal' : ''}`
      : plan === 'credit' ? `Paket ${p.sessions} sesi, ${p.expiresDays ? `berlaku ${p.expiresDays} hari sejak dibayar` : 'tanpa batas waktu'}${p.absentUses ? ', alpa memakai sesi' : ''}`
      : plan === 'usage' ? `Per kedatangan, ditagih awal bulan berikutnya, jatuh tempo ${p.dueAfterDays} hari${p.absentCounts ? ', alpa ikut dihitung' : ''}`
      : `Cicilan: ${p.dp ? `DP ${rupiah(p.dp)} + ` : ''}${p.count} kali ${every}, jatuh tempo ${due}`
  },
  /** All periods of a fee from its start, at most `n`, without writing anything. */
  schedule(item, amount, startOn, n = 12) {
    const out = [], fee = { ...item, amount }
    for (let k = 0; k < 60 && out.length < n; k++) out.push(...periodsIn(db, fee, startOn, mAdd(startOn.slice(0, 7), k)))
    return out
  },
  /** Invoices an enrollment would issue today, grouped by due date as the server does (SPEC §6.4). */
  previewEnroll(programId, itemIds, grade, startOn, discount, discounts = {}) {
    const ym = startOn.slice(0, 7), groups = {}, noPrice = []
    let left = discount
    db.items.filter((i) => i.programId === programId && itemIds.includes(i.id)).forEach((i) => periodsIn(db, { ...i, amount: priceFor(db, i.id, grade, ym) }, startOn, ym).forEach((d) => {
      if (d.amount == null) return noPrice.push(i.name)
      const steady = db.discounts.find((x) => x.id === discounts[i.id]), cut = i.plan === 'one_time' ? Math.min(left, d.amount) : steady ? cutFor([steady], d.amount) : 0; if (i.plan === 'one_time') left -= cut
      const due = d.due < TODAY ? TODAY : d.due
      ;(groups[due] ||= []).push({ text: d.text, amount: d.amount - cut, discount: cut, upfront: upfront(d) })
    }))
    return { invoices: Object.entries(groups).sort().map(([due, lines]) => ({ due, lines, total: lines.reduce((a, l) => a + l.amount, 0) })), noPrice }
  },
  enroll(studentId, programId, { startOn, itemIds, discount, discounts, payNow, method }) {
    const r = enroll(db, studentId, programId, { startOn, itemIds, discount, discounts, issuedOn: TODAY }), s = this.student(studentId)
    if (payNow) {
      const items = r.invoices.map((v) => ({ invoiceId: v.id, amount: db.lines.filter((l) => l.invoiceId === v.id && upfront(l)).reduce((a, l) => a + openOn(db, l), 0) })).filter((x) => x.amount > 0)
      if (items.length) r.payment = pay(db, studentId, { payer: s.parentName, paidOn: TODAY, method, by: this.me[this.role], items })
    }
    save(); this.log('Siswa masuk program', `${s.name}: ${this.program(programId).name}, mulai ${startOn}`, s.branchId)
    return r
  },
  /** Import: existing students, so no one-time fees and no invoice now (SPEC §4.6). */
  enrollOnly(studentId, programId, startOn) { enroll(db, studentId, programId, { startOn, itemIds: this.itemsOf(programId).filter((i) => i.required && i.plan !== 'one_time').map((i) => i.id), issuedOn: TODAY, issue: false }); save() },
  enrollmentsOf: (studentId) => db.enrollments.filter((e) => e.studentId === studentId),
  feesOf: (enrollmentId) => db.fees.filter((f) => f.enrollmentId === enrollmentId),
  /** Ends an enrollment: later unpaid recurring invoices are voided, instalments go on unless waived (SPEC §6.2). */
  stop(enrollmentId, status, waive, debt) {
    const e = db.enrollments.find((x) => x.id === enrollmentId), feeIds = this.feesOf(e.id).map((f) => f.id)
    Object.assign(e, { status, endOn: TODAY })
    db.pauses.filter((p) => p.enrollmentId === e.id && !p.toOn).forEach((p) => { p.toOn = TODAY })
    if (waive) this.feesOf(e.id).filter((f) => f.plan === 'installment').forEach((f) => { f.waived = true })
    db.invoices.filter((v) => !v.voided && !v.paid && v.owed > 0).forEach((v) => {
      const lines = this.linesOf(v.id)
      if (lines.every((l) => feeIds.includes(l.feeId) && ((l.plan === 'recurring' && `${l.key}-01` > TODAY) || (waive && l.plan === 'installment')))) Object.assign(v, { voided: true, owed: 0, reason: 'Program dihentikan' })
    })
    if (debt && debt.how !== 'nanti') this.settleDebt(e.id, debt.how, debt.reason)
    save(); this.log(status === 'selesai' ? 'Program selesai' : 'Program dihentikan', `${this.student(e.studentId).name}: ${this.program(e.programId).name}${waive ? ', sisa cicilan dihapus' : ''}`, e.branchId)
  },
  /** Copied prices that differ from the price list for the student's grade in month `ym` (recurring fees only). */
  priceOffers(ym, studentIds) {
    return db.fees.filter((f) => f.plan === 'recurring').map((fee) => {
      const e = db.enrollments.find((x) => x.id === fee.enrollmentId), s = this.student(e.studentId), next = priceFor(db, fee.itemId, s.grade, ym)
      return { fee, enrollment: e, student: s, old: fee.nextFrom && fee.nextFrom <= ym ? fee.nextAmount : fee.amount, next }
    }).filter((o) => o.enrollment.status === 'aktif' && !o.student.archived && this.inScope(o.student.branchId) && o.old != null && o.next != null && o.old !== o.next && (!studentIds || studentIds.includes(o.student.id)))
  },
  /** From month `ym` on; earlier periods, also ones issued late, keep the old price. */
  applyPrices(ym, feeIds) {
    this.priceOffers(ym).filter((o) => feeIds.includes(o.fee.id)).forEach((o) => {
      if (o.fee.nextFrom && o.fee.nextFrom < ym) o.fee.amount = o.fee.nextAmount
      Object.assign(o.fee, { nextAmount: o.next, nextFrom: ym })
      this.log('Harga baru diterapkan', `${o.student.name}, ${o.fee.name}: ${rupiah(o.old)} → ${rupiah(o.next)} mulai ${mLabel(ym)}`, o.student.branchId)
    })
    save()
  },
  /** Active enrollments with a fee that has no price: not billed, reported by name. */
  noPrice() { return db.fees.filter((f) => f.amount == null).map((f) => ({ fee: f, e: db.enrollments.find((x) => x.id === f.enrollmentId) })).filter(({ e }) => e.status === 'aktif' && this.inScope(e.branchId) && !this.student(e.studentId).archived).map(({ fee, e }) => ({ fee, student: this.student(e.studentId) })).filter(({ fee, student }) => priceFor(db, fee.itemId, student.grade, TODAY.slice(0, 7)) == null) },
  generate(branchId, ym) { const r = generate(db, branchId, ym, TODAY); save(); return r },
  linesOf: (invoiceId) => db.lines.filter((l) => l.invoiceId === invoiceId),
  /** Derived, not stored (SPEC §6.5). */
  state: (v) => v.voided ? 'batal' : !v.owed ? 'lunas' : v.owed < v.total ? 'sebagian' : 'belum_bayar',
  isOverdue(v) { return v.owed > 0 && v.dueOn < TODAY && !this.student(v.studentId).archived },
  openInvoices: (studentId) => db.invoices.filter((v) => v.studentId === studentId && v.owed > 0).sort(byDue),
  pay(studentId, input) { const p = pay(db, studentId, { ...input, by: this.me[this.role] }); save(); return p },
  allocationsOf: (paymentId) => db.allocations.filter((a) => a.paymentId === paymentId),
  paymentsOf: (invoiceId) => db.payments.filter((p) => p.number && db.allocations.some((a) => a.paymentId === p.id && a.invoiceId === invoiceId)),
  /** Voids an invoice nothing was paid on. The period stays taken unless `again` (SPEC §6.5). */
  voidInvoice(id, reason, again) {
    const v = db.invoices.find((x) => x.id === id)
    if (v.owed < v.total) fail(v.paid ? 'Tagihan ini sudah menerima pembayaran. Batalkan kwitansinya dulu atau buat nota kredit.' : 'Tagihan ini punya nota kredit. Batalkan nota kreditnya dulu.')
    keepUsedLots(db, this.linesOf(id).map((l) => l.id))
    Object.assign(v, { voided: true, owed: 0, reason }); settleLots(db, v)
    if (again) this.linesOf(id).forEach((l) => { l.holds = false; db.lessons.filter((x) => x.lineId === l.id).forEach((x) => { x.lineId = null }) })
    touch(db, id)
    db.invoices.filter((x) => x.lateOf === id && !x.voided && x.owed === x.total).forEach((x) => { Object.assign(x, { voided: true, owed: 0, reason: 'Tagihan asalnya dibatalkan' }); touch(db, x.id) })
    save()
  },
  /** Central admin: every amount goes back to its invoice, the cash entries are voided (SPEC §6.8). */
  voidPayment(id, reason) {
    const p = db.payments.find((x) => x.id === id), excess = db.balance.filter((b) => b.paymentId === id).reduce((a, b) => a + b.delta, 0)
    if (excess > balanceOf(db, p.studentId)) fail('Kelebihan bayar dari kwitansi ini sudah dipakai. Batalkan pemakaian saldonya dulu.')
    release(db, this.allocationsOf(id))
    if (excess) ledger(db, p.studentId, -excess, 'batal', { paymentId: id, by: this.me[this.role], at: TODAY, note: `Kwitansi ${p.number} dibatalkan` })
    Object.assign(p, { voided: true, voidReason: reason })
    db.cash.filter((c) => c.source === 'pembayaran' && c.sourceId === id).forEach((c) => { c.voided = true }); save()
  },

  // ---- phase B
  central() { if (ui.role !== 'pusat') fail('Khusus Admin Pusat.') }, // the server answers 403
  addDays,
  /** Moves the prototype's date on, running each night what the alarm would: the monthly run and the late fees. */
  advance(days) {
    const out = { invoices: 0, late: 0 }
    for (let i = 0; i < days; i++) {
      db.today = addDays(db.today, 1)
      if (db.settings.autoBilling && +db.today.slice(8) === db.settings.billingDay) out.invoices += generate(db, 0, db.today.slice(0, 7), db.today).created
      out.late += runLateFees(db, db.today)
    }
    save(); return out
  },
  months: () => Array.from({ length: 24 }, (_, i) => mAdd('2026-10', i)).filter((m) => m <= TODAY.slice(0, 7)),
  // discounts
  discountText: (d) => d.kind === 'percent' ? `${d.value}%` : rupiah(d.value),
  discountsOf: (feeId) => db.feeDiscounts.filter((d) => d.feeId === feeId),
  cutFor,
  attachDiscount(feeId, discountId, from, to) { attachDiscount(db, feeId, discountId, from, to); save() },
  /** The next periods of a copied fee with a discount added, without writing anything. */
  discountPreview(fee, startOn, extra, n = 6) {
    const out = []
    for (let k = 0, ym = TODAY.slice(0, 7); k < 30 && out.length < n; k++, ym = mAdd(ym, 1)) periodsIn(db, fee, startOn, ym).forEach((d) => {
      if (d.amount == null || db.lines.some((l) => l.feeId === fee.id && l.key === d.key && l.holds)) return
      const list = [...discountsIn(db, fee.id, ym), ...(extra && extra.from <= ym && (!extra.to || extra.to >= ym) ? [extra] : [])]
      out.push({ text: d.text, price: d.amount, amount: d.amount - cutFor(list, d.amount) })
    })
    return out
  },
  endDiscount(id, to) { const d = db.feeDiscounts.find((x) => x.id === id); if (to < d.from) db.feeDiscounts.splice(db.feeDiscounts.indexOf(d), 1); else d.to = to; save() },
  // leave
  pausesOf: (enrollmentId) => db.pauses.filter((p) => p.enrollmentId === enrollmentId),
  openPause: (enrollmentId) => db.pauses.find((p) => p.enrollmentId === enrollmentId && !p.toOn),
  /** Invoices already issued for a period that would now fall in the leave: the admin voids them by hand. */
  issuedInLeave(enrollmentIds, from) { return db.invoices.filter((v) => !v.voided && v.owed > 0 && this.linesOf(v.id).some((l) => l.plan === 'recurring' && `${l.key}-01` >= from && enrollmentIds.includes(db.fees.find((f) => f.id === l.feeId).enrollmentId))) },
  startLeave(enrollmentIds, from) {
    if (!from) fail('Hari pertama cuti wajib diisi.')
    enrollmentIds.forEach((id) => { const e = db.enrollments.find((x) => x.id === id); if (!this.openPause(id)) db.pauses.push({ id: db.next.pause++, enrollmentId: id, fromOn: from < e.startOn ? e.startOn : from, toOn: null }) })
    save()
  },
  /** `back` is the first day back. Issues what the current month now asks for, as enrolling does. */
  endLeave(enrollmentIds, back) {
    const open = db.pauses.filter((p) => enrollmentIds.includes(p.enrollmentId) && !p.toOn)
    if (!back) fail('Tanggal kembali wajib diisi.')
    if (open.some((p) => back < p.fromOn)) fail('Tanggal kembali tidak boleh sebelum hari pertama cuti.')
    if (back > TODAY) fail('Tanggal kembali paling lambat hari ini.')
    open.forEach((p) => { if (back === p.fromOn) return db.pauses.splice(db.pauses.indexOf(p), 1); p.toOn = addDays(back, -1)
      const n = Math.round((Date.parse(back) - Date.parse(p.fromOn)) / 864e5) // a package does not run out during a leave
      db.lots.filter((x) => x.enrollmentId === p.enrollmentId && x.expiresOn && x.expiresOn >= p.fromOn).forEach((x) => { x.expiresOn = addDays(x.expiresOn, n) }); cover(db, p.enrollmentId) })
    const res = { existing: 0, noPrice: [] }, made = []
    open.forEach((p) => { const e = db.enrollments.find((x) => x.id === p.enrollmentId); made.push(...issue(db, this.student(e.studentId), pending(db, e, TODAY.slice(0, 7), TODAY, res), TODAY)) })
    save(); return made
  },
  // balance
  balanceOf: (studentId) => balanceOf(db, studentId),
  ledgerOf: (studentId) => db.balance.filter((b) => b.studentId === studentId),
  useBalance(studentId, items) { useBalance(db, studentId, items, this.me[this.role], TODAY); save() },
  useUndone: (row) => !db.allocations.some((a) => a.balanceId === row.id && !a.voided),
  undoUse(rowId, reason) {
    this.central(); const row = db.balance.find((b) => b.id === rowId)
    release(db, db.allocations.filter((a) => a.balanceId === rowId && !a.voided))
    ledger(db, row.studentId, -row.delta, 'batal', { invoiceId: row.invoiceId, by: 'admin', at: TODAY, note: `Pemakaian dibatalkan: ${reason}` }); save()
  },
  unusedOn: (l) => unusedOn(db, l),
  creditedOn: (lineId) => creditedOn(db, lineId), openOn: (l) => openOn(db, l), paidOnLine: (id) => paidOnLine(db, id),
  notesOf: (invoiceId) => db.notes.filter((n) => n.invoiceId === invoiceId),
  creditNote(lineId, amount, reason, sessions) { this.central(); const n = creditNote(db, lineId, amount, reason, 'admin', TODAY, sessions); save(); return n },
  voidNote(id, reason) {
    this.central(); const n = db.notes.find((x) => x.id === id), v = db.invoices.find((x) => x.id === n.invoiceId)
    if (n.toBalance > balanceOf(db, n.studentId)) fail('Saldo dari nota kredit ini sudah dipakai. Batalkan pemakaian saldonya dulu.')
    if (n.amount > n.toBalance) keepUsedLots(db, [n.lineId])
    if (n.toBalance) ledger(db, n.studentId, -n.toBalance, 'batal', { noteId: id, by: 'admin', at: TODAY, note: `Nota kredit ${v.number} dibatalkan` })
    Object.assign(n, { voided: true, voidReason: reason }); v.owed += n.amount - n.toBalance; v.paid += n.toBalance; touch(db, v.id); settleLots(db, v); save()
  },
  refund(studentId, amount, on, note) {
    this.central()
    if (!(amount >= 1)) fail('Nominal minimal Rp 1.')
    if (amount > balanceOf(db, studentId)) fail('Nominal melebihi saldo siswa.')
    const row = ledger(db, studentId, -amount, 'kembali', { by: 'admin', at: on, note: note || 'Dikembalikan ke orang tua' }), s = this.student(studentId)
    db.cash.push({ id: db.next.cash++, branchId: s.branchId, date: on, type: 'keluar', category: 'Pengembalian', amount, note: `Pengembalian saldo, ${s.name}`, source: 'pengembalian', sourceId: row.id, voided: false }); save()
  },
  refundVoided: (row) => db.cash.find((c) => c.source === 'pengembalian' && c.sourceId === row.id)?.voided,
  voidRefund(rowId, reason) {
    this.central(); const row = db.balance.find((b) => b.id === rowId)
    db.cash.find((c) => c.source === 'pengembalian' && c.sourceId === rowId).voided = true
    ledger(db, row.studentId, -row.delta, 'batal', { by: 'admin', at: TODAY, note: `Pengembalian dibatalkan: ${reason}` }); save()
  },
  // transfers
  waiting() { return db.payments.filter((p) => p.status === 'menunggu' && this.inScope(p.branchId)).sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.id - b.id) },
  waitingFor: (invoiceId) => waitingFor(db, invoiceId), reservedBy: (requestId) => reservedBy(db, requestId),
  verify(id) {
    const p = db.payments.find((x) => x.id === id)
    if (p.status !== 'menunggu') fail('Transfer ini sudah diproses.')
    receive(db, p); Object.assign(p, { verifiedBy: this.me[this.role], verifiedAt: TODAY }); save(); return p
  },
  reject(id, reason) { const p = db.payments.find((x) => x.id === id); if (p.status !== 'menunggu') fail('Transfer ini sudah diproses.'); Object.assign(p, { status: 'ditolak', rejectReason: reason, verifiedBy: this.me[this.role], verifiedAt: TODAY }); save() },
  /** A request exists only with verification and codes on; else the message has no code (SPEC §6.12). */
  codesOn: () => db.settings.verifyTransfers && db.settings.uniqueCode,
  sendBill(studentId, invoiceIds) { const q = sendBill(db, studentId, invoiceIds, TODAY); const reused = !!q.reused; delete q.reused; save(); return { ...q, reused } },
  requests() { return db.requests.filter((q) => this.inScope(q.branchId)).sort((a, b) => b.id - a.id) },
  /** Another branch's request answers like a missing one. */
  findTransfer(amount) { lapse(db, TODAY); save(); return db.requests.find((q) => q.status === 'terbuka' && q.code && q.payable === amount && this.inScope(q.branchId)) || null },
  /** `verified` records and verifies in one step: the staff has the bank statement in front of them. */
  recordRequest(id, paidOn, verified) {
    const q = db.requests.find((x) => x.id === id)
    if (q.status !== 'terbuka' || reservedBy(db, id)) fail('Permintaan ini sudah diproses.')
    const p = pay(db, q.studentId, { payer: this.student(q.studentId).parentName, paidOn, method: 'transfer', by: this.me[this.role], items: q.invoices, received: q.payable, requestId: id, verified })
    if (verified) Object.assign(p, { verifiedBy: this.me[this.role], verifiedAt: TODAY })
    save(); return p
  },
  // ---- phase C: student attendance (SPEC §6.14)
  /** Set by guru.html: the teacher who is looking. Null for the admins. */
  asTeacher: null,
  /** Assigned to the teacher, or taught by them in the schedule. */
  ownStudent(s) { return !this.asTeacher || s.teacherId === this.asTeacher || db.sessions.some((x) => x.teacherId === this.asTeacher && x.studentId === s.id) },
  /** Programs a student can attend on a day; the one that counts sessions or visits first, unless this hour used another before. */
  attends(studentId, date, start) {
    const list = db.enrollments.filter((e) => e.studentId === studentId && e.startOn <= date && (!e.endOn || date <= e.endOn) && !onLeave(db, e.id, date))
    const last = db.lessons.filter((x) => x.start === start && list.some((e) => e.id === x.enrollmentId)).sort(byWhen).at(-1), rank = (e) => e.id === last?.enrollmentId ? 0 : feeBy(db, e.id, 'credit') || feeBy(db, e.id, 'usage') ? 1 : 2
    return list.sort((a, b) => rank(a) - rank(b) || a.id - b.id)
  },
  /** The day's lessons: the weekly schedule, then what was recorded outside it. */
  dayList(date) {
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay() || 7, seen = new Set(), mine = (x) => this.asTeacher ? x.teacherId === this.asTeacher : this.inScope(x.branchId)
    const rows = db.sessions.filter((x) => x.weekday === weekday && mine(x)).map((x) => {
      const s = x.studentId && this.student(x.studentId), options = s ? this.attends(s.id, date, x.start) : [], lesson = s && db.lessons.find((l) => l.date === date && l.start === x.start && options.some((e) => e.id === l.enrollmentId))
      if (lesson) seen.add(lesson.id)
      return { start: x.start, end: x.end, teacherId: x.teacherId, branchId: x.branchId, student: s || null, options, lesson: lesson || null, enrollment: lesson ? options.find((e) => e.id === lesson.enrollmentId) : options[0] || null }
    }).filter((r) => !r.student || !r.student.archived)
    db.lessons.filter((l) => l.date === date && !seen.has(l.id)).forEach((l) => {
      const e = db.enrollments.find((x) => x.id === l.enrollmentId), s = this.student(e.studentId)
      if (this.asTeacher ? this.ownStudent(s) : this.inScope(s.branchId)) rows.push({ start: l.start, end: null, teacherId: l.teacherId, branchId: s.branchId, student: s, options: [e], lesson: l, enrollment: e, extra: true })
    })
    return rows.sort((a, b) => a.start - b.start || (a.student?.name || '').localeCompare(b.student?.name || ''))
  },
  teacherDays: 7,
  /** Throws what the server answers. A lesson that was billed is locked for everybody. */
  mayMark(enrollment, date, lesson) {
    const s = this.student(enrollment.studentId)
    if (this.asTeacher ? !this.ownStudent(s) : !this.inScope(s.branchId)) fail('Siswa tidak ditemukan.')
    if (!date) fail('Tanggal wajib diisi.')
    if (date > TODAY) fail('Kehadiran tidak bisa dicatat untuk tanggal yang akan datang.')
    if (this.asTeacher && date < addDays(TODAY, -this.teacherDays)) fail(`Guru hanya bisa mencatat sampai ${this.teacherDays} hari ke belakang. Minta Admin Cabang.`)
    if (lesson?.lineId) { const v = db.invoices.find((x) => x.id === db.lines.find((l) => l.id === lesson.lineId).invoiceId); fail(this.asTeacher ? 'Kehadiran ini sudah ditagih. Hubungi Admin Cabang.' : `Kehadiran ini sudah ditagih di ${v.number}. Buat nota kredit untuk mengoreksinya.`) }
    if (lesson) return
    if (date < enrollment.startOn || (enrollment.endOn && date > enrollment.endOn)) fail('Siswa tidak ikut program ini di tanggal itu.')
    if (onLeave(db, enrollment.id, date)) fail('Siswa sedang cuti di tanggal ini.')
  },
  /** One tap: writes the lesson, or changes the one that is there. `fresh` refuses a second one (extra lesson). */
  mark({ enrollmentId, date, start, status, teacherId, note, fresh }) {
    const e = db.enrollments.find((x) => x.id === enrollmentId); let l = db.lessons.find((x) => x.enrollmentId === enrollmentId && x.date === date && x.start === start)
    this.mayMark(e, date, l)
    if (l && fresh) fail('Kehadiran sesi ini sudah dicatat.')
    if (!l) { l = { id: db.next.lesson++, enrollmentId, date, start, teacherId, note: '', lineId: null }; db.lessons.push(l) }
    Object.assign(l, { status, by: this.asTeacher ? this.teacher(this.asTeacher).username : this.me[this.role] }); if (note != null) l.note = note
    if (!counts(db, l, 'credit')) db.uses = db.uses.filter((u) => u.lessonId !== l.id)
    cover(db, enrollmentId); save(); return l
  },
  /** Its session goes back to the same package, and from there to the oldest debt. */
  unmark(lessonId) {
    const l = db.lessons.find((x) => x.id === lessonId); this.mayMark(db.enrollments.find((e) => e.id === l.enrollmentId), l.date, l)
    db.uses = db.uses.filter((u) => u.lessonId !== lessonId); db.lessons = db.lessons.filter((x) => x.id !== lessonId); cover(db, l.enrollmentId); save()
  },
  /** What a lesson did: 'paket', 'hutang', 'ditagih', 'kunjungan' or null when it counts for nothing. */
  effect: (l) => l.lineId ? 'ditagih' : counts(db, l, 'usage') ? 'kunjungan' : !counts(db, l, 'credit') ? null : db.uses.some((u) => u.lessonId === l.id) ? 'paket' : 'hutang',
  lessonsOf: (studentId) => db.lessons.filter((l) => db.enrollments.some((e) => e.id === l.enrollmentId && e.studentId === studentId)).sort(byWhen).reverse(),
  /** The package line that covers a lesson. */
  coveredBy: (l) => { const lot = db.lots.find((x) => x.id === db.uses.find((u) => u.lessonId === l.id)?.lotId); return lot && db.lines.find((x) => x.id === lot.lineId) },
  // session packages (SPEC §6.15)
  /** Null when the program has no package. Sessions of an expired lot are not counted. */
  pack(enrollmentId) {
    const fee = feeBy(db, enrollmentId, 'credit'); if (!fee) return null
    const lots = db.lots.filter((x) => x.enrollmentId === enrollmentId).map((x) => ({ ...x, used: lotUses(db, x), free: freeIn(db, x), cancelled: cancelledOn(db, x.lineId), expired: !!x.expiresOn && x.expiresOn < TODAY, text: db.lines.find((l) => l.id === x.lineId).text })), live = lots.filter((x) => !x.expired && x.free > 0)
    return { fee, lots, left: live.reduce((a, x) => a + x.free, 0), until: live.map((x) => x.expiresOn).filter(Boolean).sort()[0] || null, debt: debtsOf(db, enrollmentId).length, oldest: debtsOf(db, enrollmentId)[0]?.date, unpaid: unpaidPack(db, fee) || null }
  },
  visits(enrollmentId) { const fee = feeBy(db, enrollmentId, 'usage'); return fee && { fee, open: db.lessons.filter((x) => x.enrollmentId === enrollmentId && !x.lineId && counts(db, x, 'usage')).length } },
  /** What the next package would do to the debt, without writing anything. */
  refillPreview(enrollmentId) { const p = this.pack(enrollmentId), n = p.fee.params.sessions, pays = Math.min(n, p.debt), line = packLine(db, p.fee); return { ...p, sessions: n, amount: line.amount - line.discount, pays, after: p.left + n - pays, still: p.debt - pays } },
  refill(enrollmentId) {
    const e = db.enrollments.find((x) => x.id === enrollmentId)
    if (e.status !== 'aktif') fail('Program siswa ini sudah berakhir.')
    const [v] = issue(db, this.student(e.studentId), [packLine(db, feeBy(db, enrollmentId, 'credit'))], TODAY); save(); return v
  },
  /** One session of the package, rounded down to the rounding setting. */
  sessionPrice: (fee) => Math.floor((fee.amount || 0) / fee.params.sessions / db.settings.rounding) * db.settings.rounding,
  /** Proposed (SPEC §11, question 16): bill the owed sessions one by one, or drop them with a reason. Both are a line that covers them. */
  settleDebt(enrollmentId, how, reason) {
    const e = db.enrollments.find((x) => x.id === enrollmentId), fee = feeBy(db, enrollmentId, 'credit'), n = debtsOf(db, enrollmentId).length
    if (!n) fail('Tidak ada hutang sesi.')
    if (how === 'hapus' && !reason) fail('Alasan wajib diisi.')
    const amount = n * this.sessionPrice(fee)
    const [v] = issue(db, this.student(e.studentId), [packLine(db, fee, { sessions: n, amount, discount: how === 'hapus' ? amount : 0, text: how === 'hapus' ? `Hutang ${n} sesi dihapus: ${reason}` : `Hutang ${n} sesi, ${fee.name}` })], TODAY)
    save(); this.log(how === 'hapus' ? 'Hutang sesi dihapus' : 'Hutang sesi ditagih', `${this.student(e.studentId).name}: ${n} sesi${reason ? `, ${reason}` : ''}`, e.branchId); return v
  },
  // late fee
  lateFeeOf: (invoiceId) => db.invoices.find((v) => v.lateOf === invoiceId),
  setLateFee(amount, grace) { const s = db.settings; if (amount && !s.lateFee) s.lateFeeSince = TODAY; if (!amount) s.lateFeeSince = null; s.lateFee = amount; s.graceDays = grace; save() },
  daysLate: (v) => Math.round((Date.parse(TODAY) - Date.parse(v.dueOn)) / 864e5),
  /** Weekdays the business holds lessons on (setting bimbel.weekdays). */
  get weekdays() { return db.settings.weekdays },
  log(action, detail, branchId = null) { db.audit.push({ id: db.next.audit++, at: new Date().toISOString(), username: this.me[this.role], branchId, action, detail }); save() },
  windowNow, token, code,
  /** Kiosk devices (SPEC §8.4). `state` is what the public kiosk route answers from the cookie. */
  kiosk: {
    PAIR_TTL, fmtCode: (c) => `${c.slice(0, 4)}-${c.slice(4)}`,
    /** Paired devices the viewer may see: the admin's branch, or all (or the picked one) for the central admin. */
    devices() { syncKk(); return kk.devices.filter((d) => window.S.inScope(d.branchId)) },
    /** { status: 'paired', device } | { status: 'pending', code, expiresAt } | { status: 'new' } (also for a revoked or expired one). */
    state() {
      syncKk()
      const secret = localStorage.getItem(KC), now = Date.now()
      const device = secret && kk.devices.find((d) => d.secret === secret && !d.revokedAt)
      if (device) { // last_seen_at moves at most once a minute
        if (!device.lastSeenAt || now - Date.parse(device.lastSeenAt) > 60000) { device.lastSeenAt = new Date(now).toISOString(); saveKk() }
        return { status: 'paired', device }
      }
      const p = secret && kk.pairings.find((x) => x.secret === secret && x.expiresAt > now)
      return p ? { status: 'pending', code: p.code, expiresAt: p.expiresAt } : { status: 'new' }
    },
    /** POST /api/kiosk/pair: always a fresh secret and code; expired requests are purged, pending ones are capped. */
    pair() {
      syncKk()
      const now = Date.now()
      kk.pairings = kk.pairings.filter((p) => p.expiresAt > now)
      if (kk.pairings.length >= PAIR_CAP) throw new Error('Terlalu banyak permintaan pemasangan. Coba lagi beberapa menit lagi.')
      let c; do { c = Array.from({ length: 8 }, () => PAIR_ALPHABET[Math.floor(Math.random() * PAIR_ALPHABET.length)]).join('') } while (kk.pairings.some((p) => p.code === c))
      const secret = randomHex(16)
      kk.pairings.push({ secret, code: c, createdAt: now, expiresAt: now + PAIR_TTL, agent: agentLabel(navigator.userAgent) })
      localStorage.setItem(KC, secret); saveKk()
    },
    /** What the pair dialog shows after the code is typed, so the admin can compare it with the screen. */
    lookup(raw) {
      syncKk()
      const p = kk.pairings.find((x) => x.code === normCode(raw) && x.expiresAt > Date.now())
      return p ? { agent: p.agent, at: p.createdAt } : null
    },
    /** bimbelKioskApprove: the admin picks the branch (a branch admin only their own) and names the device. */
    approve(raw, branchId, name) {
      syncKk()
      const p = kk.pairings.find((x) => x.code === normCode(raw) && x.expiresAt > Date.now())
      if (!p) throw new Error('Kode tidak ditemukan atau sudah kedaluwarsa. Periksa kode di layar kiosk.')
      if (!branchId) throw new Error('Pilih satu cabang dulu.')
      if (!String(name).trim()) throw new Error('Beri nama perangkat, mis. "Meja depan".')
      const S = window.S
      kk.devices.push({ id: kk.next++, branchId, name: name.trim(), secret: p.secret, approvedBy: S.me[S.role], createdAt: new Date().toISOString(), lastSeenAt: null, revokedAt: null })
      kk.pairings = kk.pairings.filter((x) => x !== p); saveKk()
      S.log('Kiosk dipasangkan', `${name.trim()}, ${S.branchName(branchId)}`, branchId)
    },
    revoke(id) {
      syncKk()
      const d = kk.devices.find((x) => x.id === id && window.S.inScope(x.branchId)) // another branch answers like a missing one
      if (!d) throw new Error('Perangkat tidak ditemukan.')
      d.revokedAt = new Date().toISOString(); saveKk()
      window.S.log('Kiosk dicabut', `${d.name}, ${window.S.branchName(d.branchId)}`, d.branchId)
    },
    /** Prototype only: pretend this browser is a different, unpaired screen. */
    forgetCookie() { localStorage.removeItem(KC) },
  },
  /** Teacher scan state machine (SPEC §8.2). Returns { ok, text }. */
  scan(teacherId, branchId, input, nowMin) {
    const w = windowNow(), v = String(input || '').trim().toUpperCase()
    const valid = [w, w - 1].some((x) => v === token(branchId, x) || v === code(branchId, x))
    if (!valid) return { ok: false, text: 'Kode QR kedaluwarsa atau tidak valid. Pindai kode terbaru di layar cabang.' }
    const t = this.teacher(teacherId)
    if (!t.branches.includes(branchId)) return { ok: false, text: `Anda tidak terdaftar mengajar di ${this.branchName(branchId)}.` }
    let a = db.attendance.find((x) => x.teacherId === teacherId && x.date === TODAY)
    if (a && a.status !== 'hadir') return { ok: false, text: `Hari ini tercatat ${a.status}. Hubungi admin cabang.` }
    if (!a || a.in == null) {
      if (!a) { a = { id: db.next.attendance++, teacherId, branchId, date: TODAY, in: null, out: null, status: 'hadir', note: '', method: 'qr', inAt: Date.now() }; db.attendance.push(a) }
      a.in = nowMin; a.inAt = Date.now(); save()
      return { ok: true, kind: 'datang', text: `Absen datang tercatat pukul ${hm(nowMin)}.` }
    }
    if (a.out == null) {
      if (a.inAt && Date.now() - a.inAt < 60000) return { ok: false, text: `Anda baru saja absen datang pukul ${hm(a.in)}. Absen pulang setelah selesai mengajar.` }
      a.out = nowMin; save()
      return { ok: true, kind: 'pulang', text: `Absen pulang tercatat pukul ${hm(nowMin)}. Durasi ${Math.floor((a.out - a.in) / 60)} j ${(a.out - a.in) % 60} m.` }
    }
    return { ok: false, text: `Absensi hari ini sudah lengkap (datang ${hm(a.in)}, pulang ${hm(a.out)}).` }
  },
  /** wa.me links (SPEC §6.7): a receipt after a payment, or a reminder that names what is left. */
  waTo(s, body) { return `https://wa.me/${s.parentPhone}?text=${encodeURIComponent(`Assalamu'alaikum, Bapak/Ibu wali ${s.name}.\n\n${body}\n\nBimbel Cahaya Ilmu, ${this.branchName(s.branchId)}`)}` },
  waReceipt(p) {
    const list = this.allocationsOf(p.id).map((a) => `- ${db.lines.find((l) => l.id === a.lineId).text}: ${rupiah(a.amount)}${a.after ? ` (sisa ${rupiah(a.after)})` : ''}`).concat(this.extrasOf(p).map((x) => `- ${x.text}: ${rupiah(x.amount)}`)).join('\n')
    return this.waTo(this.student(p.studentId), `Terima kasih, pembayaran ${rupiah(p.amount)} sudah kami terima:\n${list}\n\nNo. kwitansi: ${p.number}\nKwitansi: https://bimbel.example/k/${p.token}`)
  },
  /** What a receipt covers besides invoice lines: money kept as balance, and the code's rupiah. */
  extrasOf(p) {
    const kept = db.balance.filter((b) => b.paymentId === p.id && b.kind === 'lebih').reduce((a, b) => a + b.delta, 0)
    return [...(kept ? [{ text: 'Disimpan sebagai saldo siswa', amount: kept }] : []), ...(p.codeIncome ? [{ text: 'Kode unik transfer', amount: p.codeIncome }] : [])]
  },
  waReminder(invoices, request) {
    const s = this.student(invoices[0].studentId)
    const list = invoices.map((v) => `- ${this.linesOf(v.id).map((l) => l.text).join(', ')}: ${v.paid ? 'sisa ' : ''}${rupiah(v.owed)}, jatuh tempo ${new Date(v.dueOn + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`).join('\n')
    const how = !db.settings.transferInfo ? '' : request?.code ? `\n\nTransfer TEPAT ${rupiah(request.payable)} (sudah termasuk kode unik ${request.code}) ke:\n${db.settings.transferInfo}\nNominal yang tepat membantu kami mengenali pembayaran Bapak/Ibu.` : db.settings.verifyTransfers ? `\n\nTransfer ke:\n${db.settings.transferInfo}` : ''
    return this.waTo(s, `Mengingatkan tagihan yang belum kami terima:\n${list}${how}\n\nMohon abaikan pesan ini bila sudah membayar.`)
  },
}
})()
