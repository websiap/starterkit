// Prototype data and domain rules (SPEC.md §4–§8), kept in localStorage so an action on one page shows on the
// others (pay a bill, then see it in the cash book). "Reset data" in the top bar restores the seed.
// Prototype only: the real rules run in the Durable Object. Names and places are fictional.
(() => {
const KEY = 'bimbel-proto-v3'
const TODAY = '2026-11-24' // a Tuesday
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
  ].map(([branchId, teacherId, studentId, weekday, s, e], i) => ({ id: i + 1, branchId, teacherId, studentId, weekday, start: parseHm(s), end: parseHm(e) }))
  // Programs, fee items and price lists (SPEC §6.1). Grade 12 has no price in "Reguler", to show "harga belum diatur".
  const programs = [
    { id: 1, name: 'Reguler', branchId: null, active: true }, { id: 2, name: 'Intensif UTBK', branchId: null, active: true },
    { id: 3, name: 'Calistung', branchId: 2, active: true } ]
  const item = (id, programId, name, category, plan, params, required = true) => ({ id, programId, name, category, plan, params, required, active: true })
  const items = [
    item(1, 1, 'Pendaftaran', 'Pendaftaran', 'one_time', {}), item(2, 1, 'SPP', 'SPP', 'recurring', { interval: 1, periods: null, dueDay: 31, prorate: false }),
    item(3, 2, 'Pendaftaran', 'Pendaftaran', 'one_time', {}), item(4, 2, 'Modul UTBK', 'Modul', 'one_time', {}, false),
    item(5, 2, 'Paket UTBK', 'Paket UTBK', 'installment', { dp: 1000000, count: 3, interval: 1, dueDay: 10 }),
    item(6, 3, 'Pendaftaran', 'Pendaftaran', 'one_time', {}), item(7, 3, 'SPP Calistung', 'SPP', 'recurring', { interval: 1, periods: 6, dueDay: 10, prorate: true }) ]
  const prices = [ [1, 0, 12, 100000], [2, 0, 3, 150000], [2, 4, 6, 175000], [2, 7, 9, 200000], [2, 10, 11, 225000], [3, 10, 12, 150000], [4, 10, 12, 250000],
    [5, 10, 12, 4000000], [6, 0, 0, 75000], [7, 0, 0, 240000], [2, 4, 6, 190000, '2027-01'], [2, 7, 9, 220000, '2027-01'],
  ].map(([itemId, min, max, amount, from = '2026-07'], i) => ({ id: i + 1, itemId, min, max, amount, from }))
  const db = { branches, teachers, students, sessions, programs, items, prices, enrollments: [], fees: [], invoices: [], lines: [], payments: [], allocations: [], counters: {}, cash: [], attendance: [], audit: [], promotions: [], next: {},
    settings: { weekdays: [1, 2, 3, 4, 5, 6], autoBilling: true, billingDay: 1, rounding: 1000 } }
  db.next = { student: 33, teacher: 9, session: 16, program: 4, item: 8, price: 13, enrollment: 1, fee: 1, invoice: 1, line: 1, payment: 1, allocation: 1, cash: 1, attendance: 1, audit: 1, branch: 4 }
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
  generate(db, 0, '2026-11', '2026-11-01')
  // October mostly paid (some in two parts), November partly; one receipt for two months, one for three fees.
  const payAll = (invoices, paidOn, method, part) => pay(db, invoices[0].studentId, { payer: db.students.find((s) => s.id === invoices[0].studentId).parentName, paidOn, method, by: 'kasir.pnk', items: invoices.map((v) => ({ invoiceId: v.id, amount: part ?? v.owed })) })
  const of = (studentId) => db.invoices.filter((v) => v.studentId === studentId && v.owed > 0).sort(byDue)
  payAll(of(1), '2026-11-05', 'transfer'); payAll(of(11).filter((v) => v.total === 1400000), '2026-10-05', 'transfer'); payAll(of(12).filter((v) => v.total === 1150000), '2026-10-12', 'tunai', 650000)
  db.invoices.filter((v) => v.owed > 0 && db.lines.some((l) => l.invoiceId === v.id && l.programId === 1)).forEach((v, i) => {
    const oct = v.dueOn < '2026-11-01', method = i % 4 ? 'tunai' : 'transfer'
    if (oct && i % 5 !== 3) { if (i % 7 === 2) payAll([v], '2026-10-06', method, 100000); payAll([v], `2026-10-${String(8 + (i % 20)).padStart(2, '0')}`, method) }
    if (!oct && i % 7 === 1) payAll([v], '2026-11-10', method, 75000)
    else if (!oct && i % 3 === 0) payAll([v], `2026-11-${String(3 + (i % 18)).padStart(2, '0')}`, method)
  })
  db.payments.slice(0, 12).forEach((x) => { x.sentAt = x.paidOn })
  // Attendance: last 7 days for active teachers; today partial.
  const days = ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-23', TODAY]
  days.forEach((d, di) => db.teachers.filter((t) => t.active).forEach((t) => {
    const k = (t.id * 7 + di) % 11
    if (d === TODAY && t.id > 4) return
    if (k === 0) return db.attendance.push({ id: db.next.attendance++, teacherId: t.id, branchId: t.branches[0], date: d, in: null, out: null, status: 'izin', note: 'Acara keluarga', method: 'manual' })
    if (k === 5 && d !== TODAY) return db.attendance.push({ id: db.next.attendance++, teacherId: t.id, branchId: t.branches[0], date: d, in: null, out: null, status: 'sakit', note: 'Surat dokter', method: 'manual' })
    const inMin = 13 * 60 + 20 + ((t.id * 13 + di * 7) % 40)
    const out = d === TODAY && t.id !== 3 ? null : inMin + 150 + ((t.id + di) % 4) * 15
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
  const rest = fee.amount - p.dp, part = Math.floor(rest / p.count / step) * step, first = p.dp ? 1 : 0, out = []
  if (p.dp && k === 0) out.push({ key: 'dp', due: startOn, amount: fee.amount == null ? null : p.dp, text: `${fee.name}, DP` })
  const n = k / p.interval - first + 1
  if (Number.isInteger(n) && n >= 1 && n <= p.count) out.push({ key: `cicil-${n}`, due: dueIn(ym, day), amount: fee.amount == null ? null : n === p.count ? rest - part * (p.count - 1) : part, text: `${fee.name}, cicilan ${n} dari ${p.count}` })
  return out
}

/** Writes one invoice per due date for a student (SPEC §6.4). */
function issue(db, student, drafts, issuedOn) {
  const branch = db.branches.find((b) => b.id === student.branchId), made = []
  for (const due of [...new Set(drafts.map((d) => d.due))].sort()) {
    const lines = drafts.filter((d) => d.due === due), y = issuedOn.slice(0, 4), ck = `INV-${branch.id}-${y}`
    db.counters[ck] = (db.counters[ck] || 0) + 1
    const total = lines.reduce((a, l) => a + l.amount - (l.discount || 0), 0)
    const inv = { id: db.next.invoice++, number: `INV/${branch.code}/${y}/${String(db.counters[ck]).padStart(6, '0')}`, branchId: branch.id, studentId: student.id, issuedOn, dueOn: due, total, paid: 0, owed: total, voided: false, reason: '' }
    db.invoices.push(inv); made.push(inv)
    lines.forEach((l) => db.lines.push({ id: db.next.line++, invoiceId: inv.id, feeId: l.fee.id, programId: l.fee.programId, key: l.key, category: l.fee.category, plan: l.fee.plan, text: l.text, price: l.amount, discount: l.discount || 0, amount: l.amount - (l.discount || 0), holds: true }))
  }
  return made
}
/** Lines of the month that no live line holds yet; reports fees without a price. */
function pending(db, enrollment, ym, issuedOn, res) {
  const s = db.students.find((x) => x.id === enrollment.studentId), out = []
  db.fees.filter((f) => f.enrollmentId === enrollment.id).forEach((fee) => {
    if (fee.plan === 'installment' ? fee.waived : fee.plan === 'recurring' && (enrollment.status !== 'aktif' || s.status !== 'aktif')) return
    if (fee.amount == null) fee.amount = priceFor(db, fee.itemId, s.grade, ym) // takes the list price at the first run that finds one
    periodsIn(db, fee, enrollment.startOn, ym).forEach((d) => {
      if (db.lines.some((l) => l.feeId === fee.id && l.key === d.key && l.holds)) return res.existing++
      if (d.amount == null) return res.noPrice.push(s.name)
      out.push({ ...d, due: d.due < issuedOn ? issuedOn : d.due, fee })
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
function enroll(db, studentId, programId, { startOn, itemIds, issuedOn, discount = 0, issue: now = true }) {
  const s = db.students.find((x) => x.id === studentId)
  if (db.enrollments.some((e) => e.studentId === studentId && e.programId === programId && e.status === 'aktif')) fail('Siswa sudah terdaftar di program ini.')
  const chosen = db.items.filter((i) => i.programId === programId && itemIds.includes(i.id)), ym = startOn.slice(0, 7)
  const once = chosen.filter((i) => i.plan === 'one_time').reduce((a, i) => a + (priceFor(db, i.id, s.grade, ym) || 0), 0)
  if (discount > once) fail('Diskon melebihi biaya pendaftaran.')
  const e = { id: db.next.enrollment++, studentId, programId, branchId: s.branchId, startOn, endOn: null, status: 'aktif' }
  db.enrollments.push(e)
  chosen.forEach((i) => db.fees.push({ id: db.next.fee++, enrollmentId: e.id, itemId: i.id, programId, name: i.name, category: i.category, plan: i.plan, params: i.params, amount: priceFor(db, i.id, s.grade, ym), nextAmount: null, nextFrom: null, waived: false }))
  if (!now) return { enrollment: e, invoices: [], noPrice: [] }
  const res = { existing: 0, noPrice: [] }, drafts = pending(db, e, ym, issuedOn, res)
  drafts.filter((d) => d.fee.plan === 'one_time').forEach((d) => { d.discount = Math.min(discount, d.amount); discount -= d.discount })
  return { enrollment: e, invoices: issue(db, s, drafts, issuedOn), noPrice: res.noPrice }
}
/** What is paid at registration: one-time fees, then the DP (SPEC §4.1). A payment fills an invoice in the same order. */
const payRank = (l) => l.key === 'once' ? 0 : l.key === 'dp' ? 1 : 2, upfront = (l) => payRank(l) < 2
/** One payment is one receipt, whatever it covers; one cash entry per fee category (SPEC §6.6). */
function pay(db, studentId, { payer, paidOn, method, by, items }) {
  if (!items.length) fail('Pilih minimal satu tagihan.')
  const picked = items.map((i) => ({ ...i, inv: db.invoices.find((v) => v.id === i.invoiceId && v.studentId === studentId) }))
  picked.forEach(({ inv, amount }) => {
    if (inv.voided) fail('Tagihan dibatalkan.')
    if (!inv.owed) fail('Tagihan ini sudah lunas.')
    if (!(amount >= 1) || amount > inv.owed) fail('Nominal harus antara Rp 1 dan sisa tagihan.')
  })
  const branch = db.branches.find((b) => b.id === picked[0].inv.branchId), [y, m] = paidOn.split('-'), ck = `${branch.id}-${y}-${m}`, id = db.next.payment++
  db.counters[ck] = (db.counters[ck] || 0) + 1
  const p = { id, studentId, branchId: branch.id, number: `KW/${branch.code}/${y}/${m}/${String(db.counters[ck]).padStart(4, '0')}`,
    token: Array.from({ length: 22 }, (_, i) => 'abcdefghijkmnpqrstuvwxyz23456789'[(id * 31 + i * 17 + db.counters[ck] * 7) % 32]).join(''),
    payer, paidOn, method, by, amount: picked.reduce((a, x) => a + x.amount, 0), sentAt: null, voided: false, voidReason: '' }
  db.payments.push(p)
  const cats = {}
  picked.forEach(({ inv, amount }) => {
    let left = amount
    db.lines.filter((l) => l.invoiceId === inv.id).sort((a, b) => payRank(a) - payRank(b) || a.id - b.id).forEach((l) => {
      const open = l.amount - paidOnLine(db, l.id), take = Math.min(open, left)
      if (take <= 0) return
      left -= take; cats[l.category] = (cats[l.category] || 0) + take
      db.allocations.push({ id: db.next.allocation++, paymentId: id, lineId: l.id, invoiceId: inv.id, amount: take, after: open - take, voided: false })
    })
    inv.paid += amount; inv.owed -= amount
  })
  const name = db.students.find((x) => x.id === studentId).name
  Object.entries(cats).forEach(([category, amount]) => db.cash.push({ id: db.next.cash++, branchId: branch.id, date: paidOn, type: 'masuk', category, amount, note: `${category}, ${name} (${p.number})`, source: 'pembayaran', sourceId: id, voided: false }))
  return p
}
const paidOnLine = (db, lineId) => db.allocations.filter((a) => a.lineId === lineId && !a.voided).reduce((a, x) => a + x.amount, 0)

// QR token: a stand-in for HMAC(branch secret, window) so the kiosk tab and the teacher tab agree (SPEC §8.1).
const WINDOW = 30
const windowNow = () => Math.floor(Date.now() / 1000 / WINDOW)
function hash(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
const token = (branchId, w) => (hash(`secret-${branchId}:${w}`).toString(32) + hash(`x${branchId}:${w}`).toString(32)).slice(0, 10).toUpperCase()
const code = (branchId, w) => String(hash(`code-${branchId}:${w}`) % 1000000).padStart(6, '0')

const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.students) return v } catch {} return seed() }
const db = load()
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
  db, save, TODAY, NOW_MIN, LEVELS, DAYS, MONTHS, WINDOW, level, gradeLabel, hm, parseHm,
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
      : `Cicilan: ${p.dp ? `DP ${rupiah(p.dp)} + ` : ''}${p.count} kali ${every}, jatuh tempo ${due}`
  },
  /** All periods of a fee from its start, at most `n`, without writing anything. */
  schedule(item, amount, startOn, n = 12) {
    const out = [], fee = { ...item, amount }
    for (let k = 0; k < 60 && out.length < n; k++) out.push(...periodsIn(db, fee, startOn, mAdd(startOn.slice(0, 7), k)))
    return out
  },
  /** Invoices an enrollment would issue today, grouped by due date as the server does (SPEC §6.4). */
  previewEnroll(programId, itemIds, grade, startOn, discount) {
    const ym = startOn.slice(0, 7), groups = {}, noPrice = []
    let left = discount
    db.items.filter((i) => i.programId === programId && itemIds.includes(i.id)).forEach((i) => periodsIn(db, { ...i, amount: priceFor(db, i.id, grade, ym) }, startOn, ym).forEach((d) => {
      if (d.amount == null) return noPrice.push(i.name)
      const cut = i.plan === 'one_time' ? Math.min(left, d.amount) : 0; left -= cut
      const due = d.due < TODAY ? TODAY : d.due
      ;(groups[due] ||= []).push({ text: d.text, amount: d.amount - cut, discount: cut, upfront: upfront(d) })
    }))
    return { invoices: Object.entries(groups).sort().map(([due, lines]) => ({ due, lines, total: lines.reduce((a, l) => a + l.amount, 0) })), noPrice }
  },
  enroll(studentId, programId, { startOn, itemIds, discount, payNow, method }) {
    const r = enroll(db, studentId, programId, { startOn, itemIds, discount, issuedOn: TODAY }), s = this.student(studentId)
    if (payNow) {
      const items = r.invoices.map((v) => ({ invoiceId: v.id, amount: db.lines.filter((l) => l.invoiceId === v.id && upfront(l)).reduce((a, l) => a + l.amount, 0) })).filter((x) => x.amount > 0)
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
  stop(enrollmentId, status, waive) {
    const e = db.enrollments.find((x) => x.id === enrollmentId), feeIds = this.feesOf(e.id).map((f) => f.id)
    Object.assign(e, { status, endOn: TODAY })
    if (waive) this.feesOf(e.id).filter((f) => f.plan === 'installment').forEach((f) => { f.waived = true })
    db.invoices.filter((v) => !v.voided && !v.paid && v.owed > 0).forEach((v) => {
      const lines = this.linesOf(v.id)
      if (lines.every((l) => feeIds.includes(l.feeId) && ((l.plan === 'recurring' && `${l.key}-01` > TODAY) || (waive && l.plan === 'installment')))) Object.assign(v, { voided: true, owed: 0, reason: 'Program dihentikan' })
    })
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
  state: (v) => v.voided ? 'batal' : !v.owed ? 'lunas' : v.paid ? 'sebagian' : 'belum_bayar',
  isOverdue(v) { return v.owed > 0 && v.dueOn < TODAY && !this.student(v.studentId).archived },
  openInvoices: (studentId) => db.invoices.filter((v) => v.studentId === studentId && v.owed > 0).sort(byDue),
  pay(studentId, input) { const p = pay(db, studentId, { ...input, by: this.me[this.role] }); save(); return p },
  allocationsOf: (paymentId) => db.allocations.filter((a) => a.paymentId === paymentId),
  paymentsOf: (invoiceId) => db.payments.filter((p) => db.allocations.some((a) => a.paymentId === p.id && a.invoiceId === invoiceId)),
  /** Voids an invoice nothing was paid on. The period stays taken unless `again` (SPEC §6.5). */
  voidInvoice(id, reason, again) {
    const v = db.invoices.find((x) => x.id === id)
    if (v.paid) fail('Tagihan ini sudah menerima pembayaran. Batalkan kwitansinya dulu atau buat nota kredit.')
    Object.assign(v, { voided: true, owed: 0, reason })
    if (again) this.linesOf(id).forEach((l) => { l.holds = false })
    save()
  },
  /** Central admin: every amount goes back to its invoice, the cash entries are voided (SPEC §6.8). */
  voidPayment(id, reason) {
    const p = db.payments.find((x) => x.id === id)
    Object.assign(p, { voided: true, voidReason: reason })
    this.allocationsOf(id).forEach((a) => { a.voided = true; const v = db.invoices.find((x) => x.id === a.invoiceId); v.paid -= a.amount; v.owed += a.amount })
    db.cash.filter((c) => c.source === 'pembayaran' && c.sourceId === id).forEach((c) => { c.voided = true }); save()
  },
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
    const list = this.allocationsOf(p.id).map((a) => `- ${db.lines.find((l) => l.id === a.lineId).text}: ${rupiah(a.amount)}${a.after ? ` (sisa ${rupiah(a.after)})` : ''}`).join('\n')
    return this.waTo(this.student(p.studentId), `Terima kasih, pembayaran ${rupiah(p.amount)} sudah kami terima:\n${list}\n\nNo. kwitansi: ${p.number}\nKwitansi: https://bimbel.example/k/${p.token}`)
  },
  waReminder(invoices) {
    const s = this.student(invoices[0].studentId)
    const list = invoices.map((v) => `- ${this.linesOf(v.id).map((l) => l.text).join(', ')}: ${v.paid ? 'sisa ' : ''}${rupiah(v.owed)}, jatuh tempo ${new Date(v.dueOn + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`).join('\n')
    return this.waTo(s, `Mengingatkan tagihan yang belum kami terima:\n${list}\n\nMohon abaikan pesan ini bila sudah membayar.`)
  },
}
})()
