// Prototype data, roles, and domain rules (../SPEC.md), kept in localStorage so an action on one page shows on the
// others, also in another tab (the exam page and the monitoring page talk to each other). "Reset data" in the prototype
// bar restores the seed. Prototype only: the real rules run in the Durable Object. Names and places are fictional.
// Bump the version in KEY when the seed's shape changes.
(() => {
const KEY = 'ruangujian-proto-v4'
const MIN = 60_000

/** The app around the pages: its name, roles (the viewer switch), and sidebar (assets/shell.js). */
window.PROTO = {
  app: { name: 'RuangUjian', tagline: 'SMA Tunas Harapan', home: 'app-pengawasan.html' },
  roles: [
    { id: 'admin', label: 'Admin', user: { name: 'Admin Sekolah', detail: 'Admin' } },
    { id: 'guru', label: 'Guru', user: { name: 'Ratna Wulandari', detail: 'Guru' } },
    { id: 'pengawas', label: 'Pengawas', user: { name: 'Joko Prasetyo', detail: 'Pengawas sesi ini' } },
    { id: 'siswa', label: 'Siswa', user: { name: 'Dewi Anggraini', detail: 'Siswa' }, href: 'ujian.html' },
  ],
  nav: [
    { label: null, items: [
      { id: 'pengawasan', label: 'Pengawasan', icon: 'monitor', href: 'app-pengawasan.html' },
      { id: 'ujian', label: 'Ujian', icon: 'clipboard-list', href: 'app-ujian.html', roles: ['admin', 'guru'] },
      { id: 'soal', label: 'Bank soal', icon: 'library', href: 'app-soal.html', roles: ['admin', 'guru'] },
    ] },
    { label: 'Pengelolaan', roles: ['admin'], items: [
      { id: 'awal', label: 'Pengaturan awal', icon: 'wand-sparkles', href: 'awal.html' },
    ] },
  ],
}

/** SPEC 4: the kind of institution changes words and the defaults of new exams, nothing else. */
const KINDS = {
  school: { label: 'Sekolah', hint: 'Ujian harian, tengah semester, dan akhir semester', icon: 'school',
    words: { participant: 'Siswa', group: 'Kelas', subject: 'Mata pelajaran', teacher: 'Guru' },
    defaults: { tries: 1, release: 'hand', lock: 3, ranking: false, entry: 'registered' } },
  course: { label: 'Bimbel', hint: 'Latihan dan tryout yang boleh diulang', icon: 'book-open-check',
    words: { participant: 'Siswa', group: 'Kelompok', subject: 'Mata pelajaran', teacher: 'Tutor' },
    defaults: { tries: 3, release: 'submit', lock: 0, ranking: true, entry: 'registered' } },
  general: { label: 'Umum', hint: 'Tes karyawan, seleksi, dan pelatihan', icon: 'building-2',
    words: { participant: 'Peserta', group: 'Grup', subject: 'Materi', teacher: 'Penguji' },
    defaults: { tries: 1, release: 'hand', lock: 3, ranking: false, entry: 'open' } },
}

const TRIANGLE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 190" font-family="sans-serif" font-size="16"><rect width="320" height="190" fill="#fff"/><path d="M50 150H250V40Z" fill="#e2eadf" stroke="#296c4e" stroke-width="3"/><path d="M234 150V134H250" fill="none" stroke="#296c4e" stroke-width="2"/><text x="138" y="174">8 cm</text><text x="260" y="100">6 cm</text><text x="136" y="86">x</text></svg>')

const bank = () => ({
  banks: [
    { id: 1, name: 'Latihan campuran kelas XI', subject: 'Campuran', owner: 'Ratna Wulandari', shared: true, active: true },
    { id: 2, name: 'Matematika XI', subject: 'Matematika', owner: 'Ratna Wulandari', shared: false, active: true },
    { id: 3, name: 'Grammar kelas XI', subject: 'Bahasa Inggris', owner: 'Hendra Gunawan', shared: true, active: true },
    { id: 4, name: 'Latihan UN 2019', subject: 'Matematika', owner: 'Ratna Wulandari', shared: false, active: false },
  ],
  files: { segitiga: TRIANGLE },
  clips: [{ id: 'kantin', name: 'percakapan-kantin.mp3', seconds: 9, size: '1,4 MB', text: 'Good morning, Sari. The library closes at four today, so please return your books before then.' }],
  passages: [{ id: 1, bank: 1, title: 'Sungai dan kota', body: 'Banyak kota besar tumbuh di tepi sungai. Sungai menyediakan air bersih, jalur angkutan, dan tanah yang subur.\n\nKetika penduduk bertambah, sungai justru sering menjadi tempat pembuangan. Air yang kotor membuat biaya pengolahan naik, dan warga yang tinggal paling dekat dengan sungai menanggung akibatnya lebih dulu.\n\nBeberapa kota mulai membalik keadaan ini. Mereka memindahkan saluran limbah, menanami bantaran, dan membuka jalur pejalan kaki. Setelah warga merasa memiliki sungai itu, sampah berkurang dengan sendirinya.' }],
  questions: [
    { id: 1, type: 'single', points: 1, body: 'Perhatikan segitiga siku-siku berikut.\n![](file:segitiga)\nBerapa panjang sisi $x$?', content: { options: [{ t: '7 cm' }, { t: '9 cm' }, { t: '10 cm', ok: true }, { t: '14 cm' }] }, explanation: '$x = \\sqrt{8^2 + 6^2} = 10$ cm.' },
    { id: 2, type: 'multiple', points: 2, body: 'Manakah yang termasuk bilangan prima? Pilih semua yang benar.', content: { options: [{ t: '2', ok: true }, { t: '9' }, { t: '13', ok: true }, { t: '21' }, { t: '29', ok: true }] }, explanation: '' },
    { id: 3, type: 'single', points: 1, passage: 1, body: 'Apa gagasan utama paragraf kedua?', content: { options: [{ t: 'Sungai menyediakan air bersih bagi kota.' }, { t: 'Pertumbuhan penduduk membuat sungai tercemar dan merugikan warga.', ok: true }, { t: 'Warga sebaiknya pindah dari tepi sungai.' }, { t: 'Biaya hidup di kota besar selalu naik.' }] }, explanation: '' },
    { id: 4, type: 'truefalse', points: 3, passage: 1, body: 'Tentukan benar atau salah setiap pernyataan menurut bacaan.', content: { rows: [{ t: 'Sungai pernah menjadi jalur angkutan kota.', ok: true }, { t: 'Warga di tepi sungai merasakan dampak paling akhir.', ok: false }, { t: 'Sampah berkurang setelah warga merasa memiliki sungai.', ok: true }] }, explanation: '' },
    { id: 5, type: 'single', points: 1, audio: 'kantin', plays: 2, body: 'Listen to the recording. When does the library close?', content: { options: [{ t: 'At two o\'clock' }, { t: 'At four o\'clock', ok: true }, { t: 'At five o\'clock' }, { t: 'It stays open' }] }, explanation: '' },
    { id: 6, type: 'short', points: 1, audio: 'kantin', plays: 2, body: 'What should Sari return? Write one word.', content: { answers: ['books', 'book'] }, explanation: '' },
    { id: 7, type: 'match', points: 3, body: 'Jodohkan negara dengan ibu kotanya.', content: { pairs: [{ l: 'Jepang', r: 'Tokyo' }, { l: 'Mesir', r: 'Kairo' }, { l: 'Kanada', r: 'Ottawa' }], extra: ['Toronto'] }, explanation: '' },
    { id: 8, type: 'order', points: 2, body: 'Urutkan daur hidup kupu-kupu, mulai dari yang pertama.', content: { items: ['Telur', 'Ulat', 'Kepompong', 'Kupu-kupu dewasa'] }, explanation: '' },
    { id: 9, type: 'category', points: 4, body: 'Kelompokkan hewan berikut menurut cara berkembang biaknya.', content: { groups: ['Bertelur', 'Melahirkan'], items: [{ t: 'Ayam', g: 0 }, { t: 'Paus', g: 1 }, { t: 'Penyu', g: 0 }, { t: 'Kelelawar', g: 1 }] }, explanation: '' },
    { id: 10, type: 'blank', points: 2, body: 'Proklamasi kemerdekaan Indonesia dibacakan pada tanggal 17 [[1]] 1945 oleh Ir. [[2]].', content: { blanks: [['Agustus'], ['Soekarno', 'Sukarno']] }, explanation: '' },
    { id: 11, type: 'essay', points: 5, body: 'Menurut pendapatmu, apa satu hal yang bisa dilakukan sekolahmu untuk mengurangi sampah plastik? Jelaskan alasannya.', content: { rubric: 'Satu tindakan yang jelas (2), alasan yang masuk akal (2), bahasa runtut (1).' }, explanation: '' },
    ...[
      [2, 'Himpunan penyelesaian dari $x^2 - 5x + 6 = 0$ adalah …', ['{1, 6}', '{2, 3}', '{-2, -3}', '{-1, -6}'], 1, ['aljabar', 'mudah']],
      [2, 'Jika $f(x) = 2x + 3$, nilai $f(4)$ adalah …', ['8', '9', '11', '14'], 2, ['fungsi', 'mudah']],
      [2, 'Nilai $\\sin 30^\\circ + \\cos 60^\\circ$ adalah …', ['0', '1/2', '1', '2'], 2, ['trigonometri', 'mudah']],
      [2, 'Akar-akar $2x^2 + px + 8 = 0$ kembar untuk p positif. Nilai p adalah …', ['4', '6', '8', '16'], 2, ['aljabar', 'sulit']],
      [2, 'Diketahui $\\tan A = 3/4$ dengan A sudut lancip. Nilai $\\cos A$ adalah …', ['3/5', '4/5', '5/4', '3/4'], 1, ['trigonometri', 'sedang']],
      [2, 'Jika $f(x) = x + 1$ dan $g(x) = x^2$, maka $(g \\circ f)(2)$ adalah …', ['5', '6', '8', '9'], 3, ['fungsi', 'sedang']],
      [2, 'Periode grafik $y = \\sin 2x$ adalah …', ['90°', '180°', '360°', '720°'], 1, ['trigonometri', 'sulit'], false],
      [2, 'Bentuk sederhana dari $(3a^2b)^2$ adalah …', ['3a⁴b²', '6a⁴b²', '9a⁴b²', '9a²b²'], 2, ['aljabar', 'mudah']],
      [3, 'She … to school by bus every day.', ['go', 'goes', 'going', 'gone'], 1, ['tenses', 'mudah']],
      [3, 'If I … you, I would apologize.', ['am', 'was', 'were', 'be'], 2, ['conditional', 'sulit']],
      [3, 'The letter … by the headmaster yesterday.', ['signed', 'was signed', 'is signed', 'signs'], 1, ['passive voice', 'sedang']],
      [4, 'Median dari 4, 7, 7, 9, 12 adalah …', ['4', '7', '8', '9'], 1, ['statistika']],
      [4, 'Hasil dari $5!$ adalah …', ['20', '60', '100', '120'], 3, ['peluang']],
    ].map(([bank, body, options, right, tags, active = true], i) => ({ id: 12 + i, bank, type: 'single', points: 1, body, content: { options: options.map((t, n) => ({ t, ok: n === right })) }, explanation: '', tags, active })),
  ].map((q) => ({ bank: 1, tags: [], active: true, ...q, ...(TAGS[q.id] ? { tags: TAGS[q.id] } : {}) })),
})
/** Tags of the questions of bank 1. */
const TAGS = { 1: ['geometri', 'mudah'], 2: ['bilangan', 'sedang'], 3: ['membaca'], 4: ['membaca'], 5: ['listening'], 6: ['listening'], 8: ['biologi', 'mudah'], 9: ['biologi'], 10: ['sejarah'] }

/** SPEC 7: the settings of a new exam. The kind of institution changes some of them. */
const settings = (kind) => { const d = KINDS[kind].defaults; return { minutes: 90, least: 0, mixQuestions: true, mixOptions: true, all: false, tries: d.tries, partial: true, pass: null, release: d.release, shows: d.release === 'submit' ? 'answers' : 'score', ranking: d.ranking, watch: true, full: true, lock: d.lock } }

const NAMES = ['Dewi Anggraini', 'Ahmad Fauzan', 'Aisyah Putri', 'Bagas Pratama', 'Bunga Lestari', 'Cahyo Nugroho', 'Citra Maharani', 'Dimas Saputra', 'Eka Safitri', 'Fajar Hidayat', 'Fitri Handayani', 'Galih Ramadhan', 'Hana Permata', 'Ilham Maulana', 'Intan Kusuma', 'Kevin Wijaya', 'Laras Ayu', 'Made Wirawan', 'Maria Simbolon', 'Nadia Rahma', 'Nur Halimah', 'Putra Siregar', 'Rizky Aditya', 'Salsabila Zahra', 'Satria Bima', 'Siti Rohmah', 'Teguh Santoso', 'Vina Oktaviani', 'Wahyu Setiawan', 'Yohanes Tambunan', 'Yulia Rahmawati', 'Zaki Firmansyah']

const STAFF = ['Joko Prasetyo', 'Ratna Wulandari', 'Hendra Gunawan', 'Sri Lestari']

/** The other groups: 30 participants of XI-2 and 31 of XI-3, with names mixed from NAMES. */
const others = () => [['XI-2', 30, 5], ['XI-3', 31, 11]].flatMap(([group, count, shift], g) => Array.from({ length: count }, (_, i) => ({
  id: 1000 + g * 100 + i, number: group.replace('XI-', 'XI') + '-' + String(i + 1).padStart(2, '0'), group, active: !(g === 1 && i === 8),
  name: NAMES[(i + shift) % NAMES.length].split(' ')[0] + ' ' + NAMES[(i * 3 + shift) % NAMES.length].split(' ').at(-1) })))

/** The exam's other sessions: tomorrow's, without a proctor yet, and yesterday's, where three never came. */
function moreSessions() {
  const day = (days, hour) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 30, 0, 0); return d.getTime() }
  const base = { entry: 'registered', extra: [], max: 300, askGroup: true, pausedAt: null, pausedMs: 0 }
  return [
    { ...base, exam: 1, id: 2, name: 'Sesi 2', room: 'Lab Komputer 2', groups: ['XI-2'], proctors: [], token: 'JAMBU', code: 'n4kd82hw3p', startsAt: day(1, 7), endsAt: day(1, 9), closed: false },
    { ...base, exam: 1, id: 3, name: 'Sesi 3', room: 'Lab Komputer 1', groups: ['XI-3'], proctors: ['Sri Lestari'], token: 'NANAS', code: 'b7xq51mz9t', startsAt: day(-1, 7), endsAt: day(-1, 9), closed: true, missed: [1103, 1106, 1118] },
  ]
}

/** A session that began 20 minutes ago, with 31 simulated participants. Dewi has not entered: that is the exam page. */
function session(kind) {
  const now = Date.now()
  const people = NAMES.map((name, i) => ({ id: i + 1, number: 'XI1-' + String(i + 1).padStart(2, '0'), name, group: 'XI-1', pin: i ? String(100000 + ((i * 7919 * 37) % 899999)) : '482915' }))
  const attempts = {}
  people.slice(1).forEach((p, i) => {
    if ([8, 19, 27].includes(i)) return
    attempts[p.id] = { pid: p.id, sim: true, status: i === 4 ? 'locked' : i === 11 ? 'submitted' : 'active', online: i !== 6 && i !== 15, startedAt: now - (18 - (i % 5)) * MIN, extraMs: 0, pausedBefore: 0,
      violations: i === 4 ? 3 : [2, 9, 21].includes(i) ? 1 + (i % 2) : 0, answered: i === 11 ? 11 : 1 + (i * 5) % 8, submittedAt: i === 11 ? now - 2 * MIN : null }
  })
  return {
    exam: { id: 1, title: 'Latihan Campuran Semester 1', subject: 'Campuran', owner: 'Ratna Wulandari', status: 'published', items: [], ...settings(kind) },
    paper: bank().questions.filter((q) => q.bank === 1), // the published exam's own copy
    exams: [{ id: 2, title: 'Ulangan harian trigonometri', subject: 'Matematika', owner: 'Ratna Wulandari', status: 'draft', items: [14, 16, 18], ...settings(kind), minutes: 45 }],
    session: { id: 1, exam: 1, name: 'Sesi 1', room: 'Lab Komputer 1', entry: 'registered', groups: ['XI-1'], extra: [], proctors: ['Joko Prasetyo'], max: 300, askGroup: true, code: 'k2m7r94vtc', token: 'MANGGA', startsAt: now - 20 * MIN, endsAt: now + 100 * MIN, pausedAt: null, pausedMs: 0, closed: false },
    people, attempts, wrong: {}, others: others(), sessions: moreSessions(),
    log: [{ at: now - 6 * MIN, who: 'Joko Prasetyo', what: 'Menambah 5 menit', whom: 'Hana Permata' }],
  }
}

const seed = () => ({ org: { kind: 'school', name: 'SMA Tunas Harapan', city: 'Malang', tz: 'WIB', ready: true }, ...bank(), ...session('school'), next: { question: 25, passage: 2, person: 33, session: 4, bank: 5, exam: 3 } })

const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v?.questions ? v : null } catch { return null } }
const db = read() ?? seed()
const save = () => localStorage.setItem(KEY, JSON.stringify(db))
// A session of yesterday is over: start a new one, and keep the question bank.
if (Date.now() > db.session.endsAt + db.session.pausedMs + 30 * MIN) { const { exams, ...fresh } = session(db.org.kind); Object.assign(db, fresh) }
save()
PROTO.app.tagline = db.org.name
const sync = () => { const v = read(); if (v) { Object.keys(db).forEach((k) => delete db[k]); Object.assign(db, v) } }
/** Every change reads the latest data first, because another tab may have written. A rule that throws saves nothing. */
const tx = (change) => { sync(); try { const result = change(); save(); return result } catch (error) { sync(); throw error } }

const ui = (() => { try { return JSON.parse(localStorage.getItem(KEY + '-ui')) || {} } catch { return {} } })()
const saveUi = () => localStorage.setItem(KEY + '-ui', JSON.stringify(ui))
const fail = (message) => { throw new Error(message) }
const word = (key) => KINDS[db.org.kind].words[key]
const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
const number = (s) => /^-?\d+([.,]\d+)?$/.test(norm(s)) ? Number(norm(s).replace(',', '.')) : null
/** SPEC 10, `short`: case and spaces do not matter; two numbers are compared as numbers. */
const same = (a, b) => norm(a) === norm(b) || (number(a) !== null && number(a) === number(b))
const round = (n) => Math.round(n * 100) / 100
const attemptOf = (pid) => db.attempts[pid] ?? fail('Pengerjaan tidak ditemukan.')
const actor = () => PROTO.roles.find((r) => r.id === ui.role)?.user.name ?? PROTO.roles[0].user.name
const log = (what, pid) => db.log.unshift({ at: Date.now(), who: actor(), what, whom: pid ? db.people.find((p) => p.id === pid)?.name : 'Semua' })

const tagOf = (t) => norm(String(t).replace(/^\s*#/, ''))
/** Trimmed, lowercase, and unique. */
function checkTags(tags) {
  const out = [...new Set(tags.map(tagOf).filter(Boolean))]
  if (out.length > 5) fail('Paling banyak 5 tag untuk satu soal.')
  if (out.some((t) => t.length > 30)) fail('Tag paling panjang 30 karakter.')
  return out
}
const bankOf = (id) => db.banks.find((b) => b.id === id)
const examOf = (id) => id === 1 ? db.exam : db.exams.find((e) => e.id === id)
/** A question that a new exam may use. */
const usable = (q) => !!q && q.active && !!bankOf(q.bank)?.active
/** What an exam asks: the copy made when it was published, or the bank's questions while it is a draft. */
const paperOf = (e) => e.id === 1 ? db.paper : e.paper ?? e.items.map((id) => db.questions.find((q) => q.id === id)).filter(Boolean)
const mine = (x) => ui.role !== 'guru' || x.owner === actor()

/** SPEC 3 and 6: what the server refuses for each question type. */
function checkQuestion(q) {
  q.tags = checkTags(q.tags ?? [])
  const c = q.content, filled = (list) => list.map((x) => String(x ?? '').trim()).filter(Boolean)
  if (!q.body.trim()) fail('Pertanyaan wajib diisi.')
  if (!(q.points >= 1 && q.points <= 100)) fail('Poin harus antara 1 dan 100.')
  if (q.type === 'single' || q.type === 'multiple') {
    c.options = c.options.filter((o) => o.t.trim())
    if (c.options.length < 2) fail('Isi paling sedikit dua pilihan.')
    const right = c.options.filter((o) => o.ok).length
    if (q.type === 'single' && right !== 1) fail('Pilih satu jawaban benar.')
    if (q.type === 'multiple' && !right) fail('Pilih paling sedikit satu jawaban benar.')
  }
  if (q.type === 'truefalse' && !(c.rows = c.rows.filter((r) => r.t.trim())).length) fail('Isi paling sedikit satu pernyataan.')
  if (q.type === 'match') { c.pairs = c.pairs.filter((p) => p.l.trim() && p.r.trim()); c.extra = filled(c.extra); if (c.pairs.length < 2) fail('Isi paling sedikit dua pasangan.') }
  if (q.type === 'order' && (c.items = filled(c.items)).length < 2) fail('Isi paling sedikit dua item.')
  if (q.type === 'category') {
    c.items = c.items.filter((i) => i.t.trim())
    if (filled(c.groups).length < 2 || filled(c.groups).length < c.groups.length) fail('Isi nama setiap kelompok, paling sedikit dua.')
    if (c.items.length < 2) fail('Isi paling sedikit dua item.')
    if (c.items.some((i) => !(i.g >= 0 && i.g < c.groups.length))) fail('Setiap item harus masuk satu kelompok.')
  }
  if (q.type === 'short' && !(c.answers = filled(c.answers)).length) fail('Isi paling sedikit satu jawaban yang diterima.')
  if (q.type === 'blank') {
    const marks = [...q.body.matchAll(/\[\[(\d+)\]\]/g)].map((m) => Number(m[1]))
    if (!marks.length) fail('Isi paling sedikit satu bagian kosong.')
    if (marks.some((n) => !filled(c.blanks[n - 1] ?? []).length)) fail('Isi jawaban untuk setiap bagian kosong.')
  }
  return q
}

/** SPEC 6: numbered questions from Word or pasted text. Returns { passages, questions }, each question with `problem` when it cannot be saved yet. */
function parseText(text) {
  const passages = [], questions = []
  let q = null, passage = null, into = null
  const range = (n) => passages.find((p) => n >= p.from && n <= p.to)
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim()
    let m
    if ((m = /^bacaan untuk soal\s+(\d+)\s*(?:-|–|sampai)\s*(\d+)\s*:\s*(.*)$/i.exec(line))) { passage = { from: Number(m[1]), to: Number(m[2]), body: m[3] }; passages.push(passage); q = null; continue }
    if ((m = /^(\d+)[.)]\s+(.*)$/.exec(line)) && (!passage || Number(m[1]) === passage.from)) { passage = null; q = { n: Number(m[1]), body: m[2], options: [], key: null, explanation: '', points: 1 }; into = 'body'; questions.push(q); continue }
    if (passage) { passage.body += (passage.body ? '\n' : '') + line; continue }
    if (!q || !line) continue
    if ((m = /^([A-Ha-h])[.)]\s+(.*)$/.exec(line))) { q.options.push({ letter: m[1].toUpperCase(), t: m[2] }); into = 'option' }
    else if ((m = /^kunci\s*:\s*(.*)$/i.exec(line))) { q.key = m[1].trim(); into = null }
    else if ((m = /^pembahasan\s*:\s*(.*)$/i.exec(line))) { q.explanation = m[1]; into = 'explanation' }
    else if ((m = /^tag\s*:\s*(.*)$/i.exec(line))) { q.tags = m[1].split(','); into = null }
    else if ((m = /^poin\s*:\s*(\d+)$/i.exec(line))) { q.points = Number(m[1]); into = null }
    else if (into === 'option') q.options.at(-1).t += ' ' + line
    else if (into) q[into] += '\n' + line
  }
  return {
    passages: passages.map((p) => ({ from: p.from, to: p.to, body: p.body.trim() })),
    questions: questions.map((r) => {
      const out = { n: r.n, points: r.points, tags: [...new Set((r.tags ?? []).map(tagOf).filter(Boolean))], explanation: r.explanation.trim(), body: r.body.trim(), passageFrom: range(r.n)?.from ?? null, problem: null }
      if (/\[\[.+?\]\]/.test(out.body)) {
        const blanks = []
        out.body = out.body.replace(/\[\[(.+?)\]\]/g, (_, a) => `[[${blanks.push(a.split('/').map((x) => x.trim()).filter(Boolean))}]]`)
        return finish({ ...out, type: 'blank', content: { blanks } })
      }
      if (r.options.length) {
        const keys = (r.key ?? '').toUpperCase().split(/[\s,;]+/).filter(Boolean)
        const problem = !keys.length ? 'Kunci belum ada.' : keys.some((k) => !r.options.some((o) => o.letter === k)) ? 'Kunci tidak cocok dengan pilihan.' : null
        return finish({ ...out, problem, type: keys.length > 1 ? 'multiple' : 'single', content: { options: r.options.map((o) => ({ t: o.t.trim(), ok: keys.includes(o.letter) })) } })
      }
      if (r.key) return finish({ ...out, type: 'short', content: { answers: [r.key] } })
      return finish({ ...out, type: 'essay', content: { rubric: '' } })
    }),
  }
  function finish(q) { if (!q.problem) try { checkQuestion(q) } catch (error) { q.problem = error.message } return q }
}

/** SPEC 10: points of one answer; null for an essay, which waits for a teacher. */
function grade(q, answer, partial = true) {
  if (q.type === 'essay') return null
  const c = q.content
  const share = (rows) => { const right = rows.filter(Boolean).length; return partial ? right / rows.length : Number(right === rows.length) }
  if (answer === undefined || answer === null) return 0
  const part = {
    single: () => Number(!!c.options[answer]?.ok),
    multiple: () => {
      const right = c.options.filter((o) => o.ok).length, hit = answer.filter((i) => c.options[i]?.ok).length, miss = answer.length - hit
      return partial ? Math.max(0, (hit - miss) / right) : Number(hit === right && !miss)
    },
    truefalse: () => share(c.rows.map((r, i) => answer[i] === !!r.ok)),
    match: () => share(c.pairs.map((p, i) => answer[i] === p.r)),
    order: () => share(c.items.map((_, i) => answer[i] === i)),
    category: () => share(c.items.map((x, i) => answer[i] === x.g)),
    blank: () => share(c.blanks.map((list, i) => list.some((a) => same(a, answer[i + 1])))),
    short: () => Number(c.answers.some((a) => same(a, answer))),
  }[q.type]()
  return round(part * q.points)
}

/** SPEC 8: the server decides the time. Milliseconds left; frozen while the session is paused. */
function remaining(a) {
  const s = db.session, now = s.pausedAt ?? Date.now()
  const paused = s.pausedMs - a.pausedBefore
  return Math.min(a.startedAt + db.exam.minutes * MIN + paused, s.endsAt + s.pausedMs) + a.extraMs - now
}

/** What the monitoring screen shows for a participant. */
function statusOf(p) {
  const a = db.attempts[p.id]
  if (!a) return 'absent'
  if (a.status === 'submitted' || remaining(a) <= 0) return 'submitted'
  return a.status === 'locked' ? 'locked' : a.online ? 'active' : 'offline'
}

/** The sessions of an exam, or all; the first is the one that runs now (app-pengawasan.html). */
const sessions = (exam) => [db.session, ...db.sessions].filter((s) => !exam || s.exam === exam)
const everyone = () => [...db.people.filter((p) => p.pin).map((p) => ({ ...p, active: true })), ...db.others]
const endOf = (s) => s.endsAt + s.pausedMs
const phase = (s) => s.closed || Date.now() > endOf(s) ? 'done' : Date.now() < s.startsAt ? 'coming' : 'open'
const invited = (s) => s.entry === 'open' ? [] : everyone().filter((p) => p.active && (s.groups.includes(p.group) || s.extra.includes(p.id)))
/** SPEC 7: a participant may be in only one open or coming session of an exam. */
const clashes = (s) => { const taken = new Set(sessions(s.exam).filter((x) => x.id !== s.id && phase(x) !== 'done').flatMap((x) => invited(x).map((p) => p.id))); return invited(s).filter((p) => taken.has(p.id)) }
const started = (s, p) => s.id === 1 ? !!db.attempts[p.id] : phase(s) === 'done' && !(s.missed ?? []).includes(p.id)
/** Those of a finished session who never started and have no other session waiting. */
const absent = (s) => phase(s) !== 'done' ? [] : invited(s).filter((p) => !started(s, p) && !sessions(s.exam).some((x) => x.id !== s.id && invited(x).some((q) => q.id === p.id)))

window.S = {
  sessions, everyone, phase, invited, absent, STAFF,
  groups: () => [...new Set(everyone().map((p) => p.group))].map((name) => ({ name, count: everyone().filter((p) => p.active && p.group === name).length })),
  /** "Cek kesiapan": what would go wrong, in plain words. */
  readiness(s) {
    const out = []
    if (s.entry === 'registered' && !invited(s).length) out.push(`Belum ada ${word('participant').toLowerCase()}.`)
    if (!s.proctors.length) out.push('Belum ada pengawas.')
    if (s.endsAt - s.startsAt < examOf(s.exam).minutes * MIN) out.push('Rentang sesi lebih pendek dari durasi ujian.')
    if (paperOf(examOf(s.exam)).some((q) => q.audio && !db.clips.some((c) => c.id === q.audio))) out.push('Ada audio yang tidak ditemukan.')
    return out
  },
  /** "Kenapa tidak muncul?": why a participant does or does not get this session. */
  whyNot(s, typed) {
    const p = everyone().find((x) => norm(x.number) === norm(typed)), who = word('participant').toLowerCase()
    if (!norm(typed)) fail('Isi nomor ' + who + '.')
    if (!p) return { ok: false, text: `Tidak ada ${who} dengan nomor ini.` }
    const no = (text) => ({ ok: false, name: p.name, text })
    if (!p.active) return no('Akunnya tidak aktif. Aktifkan lagi di daftar ' + who + '.')
    if (s.entry === 'open') return no('Sesi ini hanya bisa dibuka lewat tautan.')
    if (!invited(s).some((x) => x.id === p.id)) return no(`${word('group')} ${p.group} tidak ikut sesi ini.`)
    if (phase(s) === 'coming') return no('Sesi belum dibuka. Namanya sudah muncul, tombol Mulai belum.')
    if (phase(s) === 'done') return no('Sesi ini sudah berakhir.')
    if (s.id === 1 && db.attempts[p.id]?.status === 'submitted') return no('Sudah mengumpulkan, dan kesempatannya habis.')
    return { ok: true, name: p.name, text: 'Seharusnya muncul. Minta masuk ulang dengan nomor dan PIN.' }
  },
  saveSession(s) {
    s = { ...s, name: s.name.trim(), room: s.room.trim() }
    if (!s.name) fail('Nama sesi wajib diisi.')
    if (!s.startsAt || !s.endsAt) fail('Isi waktu mulai dan selesai.')
    if (s.endsAt <= s.startsAt) fail('Waktu selesai harus setelah waktu mulai.')
    if (s.entry === 'open' && !(s.max >= 1 && s.max <= 1000)) fail('Jumlah peserta harus 1 sampai 1.000.')
    const twice = clashes(s)
    if (twice.length) fail(`${twice.length} ${word('participant').toLowerCase()} sudah ada di sesi lain ujian ini.`)
    tx(() => {
      const found = sessions().find((x) => x.id === s.id)
      if (found) Object.assign(found, s)
      else db.sessions.push({ ...s, id: db.next.session++, code: Array.from({ length: 10 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 31)]).join(''), pausedAt: null, pausedMs: 0, closed: false })
    })
  },
  deleteSession: (id) => tx(() => { db.sessions = db.sessions.filter((s) => s.id !== id) }),
  clashes,
  db, save, sync, KINDS, word, checkQuestion, parseText, grade, remaining, statusOf, same,
  reset() { [KEY, KEY + '-ui'].forEach((k) => localStorage.removeItem(k)); location.reload() },
  get role() { return ui.role ?? PROTO.roles[0].id }, set role(r) { ui.role = r; saveUi() },
  get pid() { return ui.pid ?? null }, set pid(id) { ui.pid = id; saveUi() },
  /** Calls back when another tab changed the data. */
  watch(callback) { window.addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) { sync(); callback() } }) },

  // Pengaturan awal (SPEC 4)
  finishSetup({ kind, name, city, tz }) {
    if (!KINDS[kind]) fail('Pilih jenis lembaga.')
    if (!name.trim()) fail('Nama lembaga wajib diisi.')
    tx(() => { db.org = { kind, name: name.trim(), city: city.trim(), tz, ready: true }; Object.assign(db, session(kind)) })
    ui.pid = null; saveUi()
  },

  // Bank soal (SPEC 6)
  saveQuestion(q) {
    const copy = checkQuestion(JSON.parse(JSON.stringify(q)))
    return tx(() => {
      const at = db.questions.findIndex((x) => x.id === copy.id)
      if (at >= 0) db.questions[at] = copy
      else db.questions.push({ ...copy, id: db.next.question++ })
    })
  },
  mine, usable, paperOf, examOf, bankOf, tagOf,
  /** The tags of these questions with their counts, most used first. */
  tags(list = db.questions) {
    const count = {}
    list.forEach((q) => q.tags.forEach((t) => { count[t] = (count[t] ?? 0) + 1 }))
    return Object.entries(count).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  },
  saveBank({ id, name, subject, shared }) {
    if (!name.trim()) fail('Nama bank wajib diisi.')
    return tx(() => {
      const data = { name: name.trim(), subject: subject.trim(), shared }, found = bankOf(id)
      if (found) { Object.assign(found, data); return id }
      db.banks.push({ id: db.next.bank, ...data, owner: actor(), active: true })
      return db.next.bank++
    })
  },
  copyBank: (id) => tx(() => {
    const from = bankOf(id), to = db.next.bank++, ids = {}
    db.banks.push({ ...from, id: to, name: 'Salinan ' + from.name, owner: actor(), shared: false })
    db.passages.filter((p) => p.bank === id).forEach((p) => { ids[p.id] = db.next.passage++; db.passages.push({ ...p, id: ids[p.id], bank: to }) })
    db.questions.filter((q) => q.bank === id).forEach((q) => db.questions.push({ ...JSON.parse(JSON.stringify(q)), id: db.next.question++, bank: to, ...(q.passage ? { passage: ids[q.passage] } : {}) }))
    return to
  }),
  deleteBank: (id) => tx(() => { db.banks = db.banks.filter((b) => b.id !== id); db.questions = db.questions.filter((q) => q.bank !== id); db.passages = db.passages.filter((p) => p.bank !== id) }),
  /** Drafts that use one of these questions. */
  draftsWith: (ids) => db.exams.filter((e) => e.status === 'draft' && e.items.some((i) => ids.includes(i))),
  setBankActive: (id, active) => tx(() => { bankOf(id).active = active }),
  setActive: (ids, active) => tx(() => { db.questions.filter((q) => ids.includes(q.id)).forEach((q) => { q.active = active }) }),
  addTags: (ids, tags) => tx(() => { db.questions.filter((q) => ids.includes(q.id)).forEach((q) => { q.tags = checkTags([...q.tags, ...tags]) }) }),

  // Ujian (SPEC 7)
  exams: () => [db.exam, ...db.exams].filter(mine),
  createExam(title, subject) {
    if (!title.trim()) fail('Judul ujian wajib diisi.')
    return tx(() => { const id = db.next.exam++; db.exams.push({ id, title: title.trim(), subject: subject.trim(), owner: actor(), status: 'draft', items: [], ...settings(db.org.kind) }); return id })
  },
  saveExam(id, patch) {
    const e = { ...examOf(id), ...patch }
    if (!e.title.trim()) fail('Judul ujian wajib diisi.')
    if (!(e.minutes >= 5 && e.minutes <= 480)) fail('Durasi harus antara 5 dan 480 menit.')
    if (!(e.least >= 0 && e.least <= e.minutes)) fail('Waktu paling singkat tidak boleh lebih dari durasi.')
    if (!(e.tries >= 1 && e.tries <= 10)) fail('Kesempatan harus 1 sampai 10.')
    if (e.pass !== null && !(e.pass >= 0 && e.pass <= 100)) fail('Nilai minimal harus antara 0 dan 100.')
    if (new Set(e.items).size > 200) fail('Paling banyak 200 soal untuk satu ujian.')
    tx(() => { Object.assign(examOf(id), patch) })
  },
  publish(id) {
    const e = examOf(id), list = paperOf(e), off = list.filter((q) => !usable(q)).length
    if (!list.length) fail('Tambahkan paling sedikit satu soal.')
    if (off) fail(`${off} soal tidak aktif. Aktifkan lagi atau keluarkan dari ujian.`)
    tx(() => { const x = examOf(id); x.paper = JSON.parse(JSON.stringify(paperOf(x))); x.status = 'published' })
  },
  unpublish(id) {
    if (id === 1) fail('Ujian ini sudah dikerjakan, jadi soalnya tidak bisa diubah.')
    const n = sessions(id).length
    if (n) fail(`Ujian ini punya ${n} sesi. Hapus sesinya dulu.`)
    tx(() => { const e = examOf(id); e.status = 'draft'; delete e.paper })
  },
  deleteExam: (id) => tx(() => { db.exams = db.exams.filter((e) => e.id !== id); db.sessions = db.sessions.filter((s) => s.exam !== id) }),
  deleteQuestion: (id) => tx(() => { db.questions = db.questions.filter((q) => q.id !== id) }),
  moveQuestion: (id, by) => tx(() => {
    const all = db.questions, own = all.filter((q) => q.bank === all.find((x) => x.id === id).bank), other = own[own.findIndex((q) => q.id === id) + by]
    if (!other) return
    const a = all.findIndex((q) => q.id === id), b = all.indexOf(other);[all[a], all[b]] = [all[b], all[a]]
  }),
  savePassage({ id, title, body, bank }) {
    if (!title.trim()) fail('Judul bacaan wajib diisi.')
    if (!body.trim()) fail('Isi bacaan wajib diisi.')
    return tx(() => {
      const found = db.passages.find((p) => p.id === id)
      if (found) { Object.assign(found, { title: title.trim(), body }); return found.id }
      db.passages.push({ id: db.next.passage, bank, title: title.trim(), body })
      return db.next.passage++
    })
  },
  deletePassage(id) {
    const used = db.questions.filter((q) => q.passage === id).length
    if (used) fail(`Bacaan ini masih dipakai ${used} soal.`)
    tx(() => { db.passages = db.passages.filter((p) => p.id !== id) })
  },
  /** Saves the questions without a problem, with the passages they use. */
  importQuestions({ passages, questions }, bank) {
    const good = questions.filter((q) => !q.problem)
    if (!good.length) fail('Belum ada soal yang bisa disimpan.')
    return tx(() => {
      const ids = {}
      for (const p of passages) if (good.some((q) => q.passageFrom === p.from)) {
        db.passages.push({ id: db.next.passage, bank, title: p.body.split('\n')[0].slice(0, 40), body: p.body }); ids[p.from] = db.next.passage++
      }
      for (const { n, problem, passageFrom, ...q } of good) db.questions.push({ ...q, bank, active: true, id: db.next.question++, ...(passageFrom ? { passage: ids[passageFrom] } : {}) })
      return good.length
    })
  },

  // Peserta (SPEC 8)
  login(numberTyped, pin) {
    return tx(() => {
      const key = norm(numberTyped), w = db.wrong[key] ?? { n: 0, until: 0 }
      if (w.until > Date.now()) return { error: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi, atau minta PIN baru.' }
      const p = db.people.find((x) => norm(x.number) === key && x.pin === pin.trim())
      if (p) { delete db.wrong[key]; return { pid: p.id } }
      w.n++; if (w.n >= 5) { w.until = Date.now() + 15 * MIN; w.n = 0 }
      db.wrong[key] = w
      return { error: 'Nomor atau PIN salah.' }
    })
  },
  enterOpen(name, group) {
    if (name.trim().length < 2) fail('Isi nama lengkap kamu.')
    return tx(() => { const id = db.next.person++; db.people.push({ id, number: 'Tautan', name: name.trim(), group: group.trim() || '-', pin: '' }); return id })
  },
  start(pid, token) {
    return tx(() => {
      const s = db.session
      if (s.closed || Date.now() > s.endsAt + s.pausedMs) fail('Sesi ini sudah berakhir.')
      if (norm(token) !== norm(s.token)) fail('Token salah. Tanyakan kepada pengawas.')
      db.attempts[pid] ??= { pid, status: 'active', online: true, startedAt: Date.now(), extraMs: 0, pausedBefore: s.pausedMs, violations: 0, answered: 0, answers: {}, flags: {}, plays: {}, message: null }
    })
  },
  /** Kept on the device at once. The real page sends it to the server at most once a minute. */
  keep: (pid, patch) => tx(() => { const a = attemptOf(pid); if (a.status !== 'submitted') Object.assign(a, patch) }),
  /** The save that the proctor sees. */
  send: (pid, answered) => tx(() => { const a = attemptOf(pid); if (a.status === 'active') a.answered = answered }),
  violate: (pid) => tx(() => {
    const a = attemptOf(pid)
    if (a.status !== 'active' || db.session.pausedAt) return
    a.violations++
    if (db.exam.lock && a.violations >= db.exam.lock) a.status = 'locked'
  }),
  setOnline: (pid, online) => tx(() => { attemptOf(pid).online = online }),
  submit: (pid, by = 'participant') => tx(() => { const a = attemptOf(pid); if (a.status !== 'submitted') Object.assign(a, { status: 'submitted', submittedAt: Date.now(), by }) }),
  /** { score, waiting }: the score is null while an essay waits. */
  score(a) {
    const points = db.paper.map((q) => grade(q, a.answers?.[q.id]))
    const waiting = points.some((p) => p === null)
    return { waiting, score: waiting ? null : round(points.reduce((s, p) => s + p, 0) / db.paper.reduce((s, q) => s + q.points, 0) * 100) }
  },

  // Pengawas (SPEC 9); each action is logged.
  unlock: (pid) => tx(() => { const a = attemptOf(pid); if (a.status === 'locked') { a.status = 'active'; a.violations = 0; log('Membuka kunci', pid) } }),
  addMinutes(pid, minutes) {
    if (!(Number.isInteger(minutes) && minutes >= 1 && minutes <= 60)) fail('Tambahan waktu harus 1 sampai 60 menit.')
    tx(() => { attemptOf(pid).extraMs += minutes * MIN; log(`Menambah ${minutes} menit`, pid) })
  },
  resetDevice: (pid) => tx(() => { attemptOf(pid).device = (attemptOf(pid).device ?? 0) + 1; log('Mereset perangkat', pid) }),
  finishFor: (pid) => tx(() => { Object.assign(attemptOf(pid), { status: 'submitted', submittedAt: Date.now(), by: 'proctor' }); log('Mengumpulkan jawaban', pid) }),
  message(pid, text) {
    text = text.trim()
    if (!text || text.length > 200) fail('Pesan harus 1 sampai 200 karakter.')
    tx(() => { Object.values(db.attempts).filter((a) => !pid || a.pid === pid).forEach((a) => { a.message = { text, at: Date.now() } }); log(`Mengirim pesan: "${text}"`, pid) })
  },
  pause: () => tx(() => { db.session.pausedAt ??= Date.now(); log('Menjeda sesi') }),
  resume: () => tx(() => { const s = db.session; if (s.pausedAt) { s.pausedMs += Date.now() - s.pausedAt; s.pausedAt = null; log('Melanjutkan sesi') } }),
  renewToken: () => tx(() => { db.session.token = Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPRSTUVWXYZ'[Math.floor(Math.random() * 23)]).join(''); log('Membuat token baru') }),
  close: () => tx(() => { db.session.closed = true; Object.values(db.attempts).forEach((a) => { if (a.status !== 'submitted') Object.assign(a, { status: 'submitted', submittedAt: Date.now(), by: 'proctor' }) }); log('Menutup sesi') }),
  /** Moves the simulated participants a little, so the monitoring screen lives. */
  simulate: () => tx(() => {
    if (db.session.pausedAt || db.session.closed) return
    const working = Object.values(db.attempts).filter((a) => a.sim && a.status === 'active')
    const pick = () => working[Math.floor(Math.random() * working.length)]
    if (!working.length) return
    for (let i = 0; i < 2; i++) { const a = pick(); if (a.online) a.answered = Math.min(db.paper.length, a.answered + 1) }
    if (Math.random() < 0.12) { const a = pick(); a.online = !a.online }
    if (Math.random() < 0.06) { const a = pick(); a.violations++; if (db.exam.lock && a.violations >= db.exam.lock) a.status = 'locked' }
  }),
}
})()
