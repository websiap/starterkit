// Prototype data and domain rules (SPEC.md §4–§8), kept in localStorage so an action on one page shows on the
// others (pay a bill, then see it in the cash book). "Reset data" in the top bar restores the seed.
// Prototype only: the real rules run in the Durable Object. Names and places are fictional.
(() => {
const KEY = 'bimbel-proto-v2'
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
  const tariffs = [
    { id: 1, level: 'TK', min: 0, max: 0, amount: 150000, validFrom: '2026-07-01' },
    { id: 2, level: 'SD', min: 1, max: 3, amount: 150000, validFrom: '2026-07-01' },
    { id: 3, level: 'SD', min: 4, max: 6, amount: 175000, validFrom: '2026-07-01' },
    { id: 4, level: 'SMP', min: 7, max: 9, amount: 200000, validFrom: '2026-07-01' },
    { id: 5, level: 'SMA', min: 10, max: 12, amount: 225000, validFrom: '2026-07-01' },
  ]
  const db = { branches, teachers, students, sessions, tariffs, bills: [], receipts: [], counters: {}, cash: [], attendance: [], audit: [], promotions: [], next: {},
    settings: { weekdays: [1, 2, 3, 4, 5, 6], autoBilling: true, billingDay: 1 } }
  db.next = { student: 33, teacher: 9, session: 16, tariff: 6, bill: 1, receipt: 1, cash: 1, attendance: 1, audit: 1, branch: 4 }
  // Registration fees and some expenses in October and November.
  const add = (branchId, date, type, category, amount, note, source = 'manual') => db.cash.push({ id: db.next.cash++, branchId, date, type, category, amount, note, source, voided: false })
  add(1, '2026-10-03', 'keluar', 'Sewa tempat', 1500000, 'Sewa ruko Oktober'); add(1, '2026-10-10', 'keluar', 'Honor guru', 2400000, 'Honor minggu 1–2')
  add(1, '2026-10-12', 'keluar', 'ATK', 185000, 'Spidol, kertas'); add(2, '2026-10-03', 'keluar', 'Sewa tempat', 1250000, 'Sewa Oktober')
  add(2, '2026-10-15', 'keluar', 'Honor guru', 1800000, 'Honor Oktober'); add(1, '2026-11-03', 'keluar', 'Sewa tempat', 1500000, 'Sewa ruko November')
  add(1, '2026-11-08', 'masuk', 'Pendaftaran', 100000, 'Pendaftaran siswa baru: Galih Ramadhan', 'pendaftaran')
  add(1, '2026-11-12', 'keluar', 'Listrik & air', 320000, 'Tagihan PLN dan PDAM'); add(2, '2026-11-04', 'keluar', 'Sewa tempat', 1250000, 'Sewa November')
  add(2, '2026-11-14', 'keluar', 'Honor guru', 1900000, 'Honor November')
  generate(db, 0, 2026, 10); generate(db, 0, 2026, 11)
  // October mostly paid (some in two installments), November partly.
  db.bills.forEach((b, i) => {
    const payer = db.students.find((s) => s.id === b.studentId).parentName, method = i % 4 ? 'tunai' : 'transfer'
    if (b.month === 10 && i % 5 !== 3) {
      if (i % 7 === 2) { pay(db, b.id, payer, '2026-10-06', method, 'kasir.pnk', 100000); pay(db, b.id, payer, '2026-10-20', method, 'kasir.pnk') }
      else pay(db, b.id, payer, `2026-10-${String(5 + (i % 20)).padStart(2, '0')}`, method, 'kasir.pnk')
    }
    if (b.month === 11 && i % 7 === 1) pay(db, b.id, payer, '2026-11-10', method, 'kasir.pnk', 75000)
    else if (b.month === 11 && i % 3 === 0) pay(db, b.id, payer, `2026-11-${String(3 + (i % 18)).padStart(2, '0')}`, method, 'kasir.pnk')
  })
  db.receipts.slice(0, 12).forEach((r) => { r.sentAt = r.paidOn })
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
  log('2026-07-01T02:10:00Z', 'admin', null, 'Tarif diubah', 'SD kelas 4–6: Rp 175.000 berlaku Juli 2026')
  log('2026-10-01T17:10:00Z', 'sistem', null, 'Tagihan bulanan dibuat', 'Oktober 2026: 30 tagihan, 0 sudah ada')
  log('2026-11-01T17:10:00Z', 'sistem', null, 'Tagihan bulanan dibuat', 'November 2026: 30 tagihan, 0 sudah ada')
  log('2026-11-08T03:22:00Z', 'kasir.pnk', 1, 'Siswa didaftarkan', 'Galih Ramadhan, kelas 8, diskon Rp 0')
  log('2026-11-19T08:40:00Z', 'kasir.pnk', 1, 'Absensi manual', 'Nur Aini, 19 Nov: izin (Acara keluarga)')
  log('2026-11-20T06:05:00Z', 'admin', 3, 'Cabang dinonaktifkan', 'Cabang Gedangan')
  return db
}

/** Monthly bills, idempotent: one per active, non-archived student and month (SPEC §6.2). */
function generate(db, branchId, year, month) {
  const res = { created: 0, existing: 0, noTariff: [] }
  db.students.filter((s) => s.status === 'aktif' && !s.archived && (!branchId || s.branchId === branchId)
    && db.branches.find((b) => b.id === s.branchId).active).forEach((s) => {
    if (db.bills.some((b) => b.studentId === s.id && b.year === year && b.month === month)) return res.existing++
    const t = rate(db, s.grade, year, month)
    if (!t) return res.noTariff.push(s.name)
    db.bills.push({ id: db.next.bill++, branchId: s.branchId, studentId: s.id, year, month, amount: t.amount, paid: 0, status: 'belum_bayar', reason: '' })
    res.created++
  })
  return res
}
function rate(db, grade, year, month) {
  const first = `${year}-${String(month).padStart(2, '0')}-01`
  return db.tariffs.filter((t) => t.level === level(grade) && t.min <= grade && grade <= t.max && t.validFrom <= first)
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0] || null
}
/** Pays a bill in full or in part (installment): one receipt per payment, numbered from the per-branch, per-month
 *  counter, plus a cash entry of the amount received (SPEC §6.3). */
function pay(db, billId, payerName, paidOn, method, by, amount) {
  const bill = db.bills.find((b) => b.id === billId)
  if (bill.status === 'lunas') throw new Error('Tagihan ini sudah lunas.')
  if (bill.status === 'batal') throw new Error('Tagihan dibatalkan.')
  const remaining = bill.amount - bill.paid
  amount = amount ?? remaining
  if (!(amount > 0) || amount > remaining) throw new Error(`Nominal harus antara Rp 1 dan sisa tagihan ${remaining.toLocaleString('id-ID')}.`)
  const branch = db.branches.find((b) => b.id === bill.branchId)
  const [y, m] = paidOn.split('-')
  const ck = `${branch.id}-${y}-${m}`
  db.counters[ck] = (db.counters[ck] || 0) + 1
  const number = `KW/${branch.code}/${y}/${m}/${String(db.counters[ck]).padStart(4, '0')}`
  const token = Array.from({ length: 22 }, (_, i) => 'abcdefghijkmnpqrstuvwxyz23456789'[(billId * 31 + i * 17 + db.counters[ck] * 7) % 32]).join('')
  const receipt = { id: db.next.receipt++, billId, branchId: branch.id, number, token, payerName, paidOn, method, amount, by, sentAt: null, voided: false, voidReason: '' }
  db.receipts.push(receipt)
  bill.paid += amount
  bill.status = bill.paid >= bill.amount ? 'lunas' : 'sebagian'
  const s = db.students.find((x) => x.id === bill.studentId)
  db.cash.push({ id: db.next.cash++, branchId: branch.id, date: paidOn, type: 'masuk', category: 'SPP', amount, note: `SPP ${MONTHS[bill.month]} ${bill.year}${bill.status === 'sebagian' ? ' (cicilan)' : ''}, ${s.name} (${number})`, source: 'spp', sourceId: receipt.id, voided: false })
  return receipt
}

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
  rate: (grade, y, m) => rate(db, grade, y, m),
  generate(branchId, y, m) { const r = generate(db, branchId, y, m); save(); return r },
  pay(billId, payer, date, method, amount) { const r = pay(db, billId, payer, date, method, this.me[this.role], amount); save(); return r },
  /** Non-voided receipts of a bill, oldest first; an installment's number is its position here. */
  receiptsOf: (billId) => db.receipts.filter((r) => r.billId === billId && !r.voided),
  remaining: (bill) => bill.amount - bill.paid,
  /** Voids a receipt (central admin): the bill's paid amount and status are recomputed, the cash entry is voided. */
  voidReceipt(rid, reason) {
    const r = db.receipts.find((x) => x.id === rid), bill = db.bills.find((b) => b.id === r.billId)
    r.voided = true; r.voidReason = reason
    bill.paid -= r.amount; bill.status = bill.paid >= bill.amount ? 'lunas' : bill.paid > 0 ? 'sebagian' : 'belum_bayar'
    db.cash.filter((c) => c.source === 'spp' && c.sourceId === r.id).forEach((c) => c.voided = true); save()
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
  /** wa.me link with the receipt or a reminder (SPEC §6.4). */
  waLink(bill) {
    const s = this.student(bill.studentId), rs = this.receiptsOf(bill.id), r = rs[rs.length - 1], period = `${MONTHS[bill.month]} ${bill.year}`
    const sign = `\n\nBimbel Cahaya Ilmu, ${this.branchName(bill.branchId)}`
    const text = bill.status === 'lunas'
      ? `Assalamu'alaikum, Bapak/Ibu wali ${s.name}.\n\nTerima kasih, SPP ${period} sebesar ${P.rp(bill.amount)} sudah lunas.\nNo. kwitansi: ${r.number}\nKwitansi: https://bimbel.example/k/${r.token}${sign}`
      : bill.status === 'sebagian'
        ? `Assalamu'alaikum, Bapak/Ibu wali ${s.name}.\n\nTerima kasih, cicilan SPP ${period} sebesar ${P.rp(r.amount)} sudah kami terima. Sisa tagihan ${P.rp(this.remaining(bill))}.\nNo. kwitansi: ${r.number}\nKwitansi: https://bimbel.example/k/${r.token}${sign}`
        : `Assalamu'alaikum, Bapak/Ibu wali ${s.name}.\n\nMengingatkan SPP ${period} sebesar ${P.rp(bill.amount)} belum kami terima. Mohon abaikan pesan ini bila sudah membayar.${sign}`
    return `https://wa.me/${s.parentPhone}?text=${encodeURIComponent(text)}`
  },
}
})()
