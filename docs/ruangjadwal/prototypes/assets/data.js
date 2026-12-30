// Prototype data and rules (../SPEC.md), kept in localStorage so an action on one page shows on the others. "Reset
// data" in the prototype bar restores the seed. Prototype only: the real rules are in src/features/jadwal/rules.ts and
// the real solver in solver.ts; the ones here are short and slow. Names are fictional. Bump the version in KEY when the
// seed's shape changes.
(() => {
const KEY = 'ruangjadwal-proto-v1'

window.PROTO = {
  app: { name: 'RuangJadwal', tagline: '2026/2027 Genap', home: 'app-papan.html' },
  roles: [{ id: 'admin', label: 'Admin', user: { name: 'Admin Jadwal', detail: 'Admin' } }],
  nav: [
    { label: null, items: [
      { id: 'papan', label: 'Papan', icon: 'layout-grid', href: 'app-papan.html' },
      { id: 'buat', label: 'Buat jadwal', icon: 'wand-sparkles', href: 'app-buat.html' },
      { id: 'pelajaran', label: 'Pelajaran', icon: 'book-open', href: 'app-pelajaran.html' },
    ] },
    { label: 'Data (belum ada di prototipe)', items: [
      { id: 'guru', label: 'Guru', icon: 'users', href: '#' },
      { id: 'kelas', label: 'Kelas', icon: 'school', href: '#' },
      { id: 'mapel', label: 'Mapel', icon: 'library', href: '#' },
      { id: 'ruang', label: 'Ruang', icon: 'door-open', href: '#' },
      { id: 'pola', label: 'Pola jam', icon: 'clock', href: '#' },
    ] },
  ],
}

const DAYS = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Ahad']
const at = (text) => { const [h, m] = text.split('.').map(Number); return h * 60 + m }
/** Periods of `minutes` from 07.00, with a break of 20 minutes after each number in `breaks`. */
function hours(count, minutes, breaks) {
  const list = []; let time = at('07.00')
  for (let n = 1; n <= count; n++) { list.push({ n, start: time, end: time + minutes }); time += minutes; if (breaks.includes(n)) { list.push({ start: time, end: time + 20, label: 'Istirahat' }); time += 20 } }
  return list
}
const week = (minutes, breaks) => Object.fromEntries([1, 2, 3, 4, 5, 6].map((day) => [day, day === 5 ? hours(5, minutes, [3]) : hours(8, minutes, breaks)]))

// The master data has no screen here, so it is not stored.
const BELLS = [{ id: 1, name: 'SMP', days: week(40, [3, 6]) }, { id: 2, name: 'SMA', days: week(45, [4, 6]) }]
const CLASSES = ['VII-A', 'VII-B', 'VIII-A', 'VIII-B', 'X-A', 'X-B'].map((name, i) => ({ id: i + 1, name, bell: i < 4 ? 1 : 2 }))
const ROOMS = [{ id: 1, name: 'Lab IPA', capacity: 1 }, { id: 2, name: 'Lab Komputer', capacity: 1 }, { id: 3, name: 'Lapangan', capacity: 2 }]
const SUBJECTS = [['Matematika', 'MTK'], ['B. Indonesia', 'BIN'], ['B. Inggris', 'BIG'], ['IPA', 'IPA'], ['IPS', 'IPS'], ['PAI', 'PAI'], ['PPKn', 'PKN'], ['PJOK', 'PJK'], ['Seni Budaya', 'SBD'], ['Informatika', 'INF'], ['B. Arab', 'ARB'], ['Tahfiz', 'THF'], ['Fisika', 'FIS'], ['Kimia', 'KIM'], ['Biologi', 'BIO'], ['Sejarah', 'SEJ']]
  .map(([name, code], i) => ({ id: i + 1, name, code, hue: [215, 150, 30, 95, 55, 275, 0, 190, 325, 240, 125, 170, 200, 345, 75, 15][i] }))
const whole = (day) => ({ day, start: 0, end: 1440 })
const TEACHERS = [['Fauzan Hakim', 'FZH'], ['Ratna Dewi', 'RTD'], ['Salsabila Nur', 'SLN'], ['Teguh Pratama', 'TGP'], ['Wulan Sari', 'WLS', [whole(3)]], ['Bagus Wicaksono', 'BGW', [whole(6)]], ['Hendra Kusuma', 'HDK', [whole(1)]], ['Laila Rahma', 'LLR'], ['Yusuf Ramadhan', 'YSR'], ['Dimas Aryo', 'DMA', [whole(2), whole(4), whole(5), whole(6), { day: 3, start: at('08.20'), end: 1440 }]], ['Rizky Maulana', 'RZM'], ['Nadia Putri', 'NDP', [whole(5)]], ['Hasan Basri', 'HSB'], ['Umar Said', 'UMS']]
  .map(([name, code, no = []], i) => ({ id: i + 1, name, code, no }))

/** subject, teacher, classes, blocks, rooms; classes in one inner list have the lesson together. */
const PLAN = [
  [1, 1, [1, 2, 3, 4], [2, 2, 1]], [1, 2, [5, 6], [2, 2, 1]], [2, 3, [1, 2, 3, 4], [2, 2, 1]], [2, 4, [5, 6], [2, 2]], [3, 5, [1, 2, 3, 4], [2, 2]], [3, 5, [5, 6], [2, 1]],
  [4, 6, [1, 2, 3, 4], [2, 2], [1]], [5, 8, [1, 2, 3, 4], [2, 2]], [6, 9, [1, 2, 3, 4, 5, 6], [2, 1]], [7, 10, [1, 2, 3, 4, 5, 6], [2]], [8, 11, [[1, 2], [3, 4], [5, 6]], [2], [3]],
  [9, 4, [1, 2, 3, 4], [2]], [10, 12, [1, 2, 3, 4, 5, 6], [2], [2]], [11, 13, [1, 2, 3, 4, 5, 6], [2, 2]], [12, 14, [1, 2, 3, 4], [1, 1, 1, 1, 1]], [12, 14, [5, 6], [1, 1, 1, 1]],
  [13, 7, [5, 6], [2, 2]], [14, 7, [5, 6], [2, 2]], [15, 6, [5, 6], [2, 2], [1]], [16, 8, [5, 6], [2]],
]
// "lesson:block" → "day period room", made with the real solver from the data above.
const PLACES = /*PLACES*/{"1:0":"5 4 0","1:1":"1 2 0","1:2":"3 3 0","2:0":"2 7 0","2:1":"4 2 0","2:2":"6 6 0","3:0":"6 2 0","3:1":"4 4 0","3:2":"1 1 0","4:0":"6 4 0","4:1":"1 4 0","4:2":"4 1 0","5:0":"4 5 0","5:1":"2 1 0","5:2":"3 7 0","6:0":"1 5 0","6:1":"6 5 0","6:2":"3 8 0","7:0":"3 7 0","7:1":"2 7 0","7:2":"5 3 0","8:0":"3 5 0","8:1":"5 1 0","8:2":"1 4 0","9:0":"6 7 0","9:1":"2 5 0","9:2":"4 6 0","10:0":"4 7 0","10:1":"1 2 0","10:2":"6 6 0","11:0":"3 1 0","11:1":"1 5 0","12:0":"1 7 0","12:1":"3 3 0","13:0":"4 7 0","13:1":"1 7 0","14:0":"2 2 0","14:1":"5 4 0","15:0":"1 5 0","15:1":"5 2 0","16:0":"2 4 0","16:1":"4 5 0","17:0":"4 1 0","17:1":"6 8 0","18:0":"4 3 0","18:1":"6 7 0","19:0":"4 5 1","19:1":"2 5 1","20:0":"1 1 1","20:1":"4 7 1","21:0":"2 7 1","21:1":"5 4 1","22:0":"3 7 1","22:1":"5 2 1","23:0":"3 4 0","23:1":"5 1 0","24:0":"6 1 0","24:1":"3 2 0","25:0":"6 5 0","25:1":"2 2 0","26:0":"6 7 0","26:1":"1 7 0","27:0":"6 2 0","27:1":"1 4 0","28:0":"6 4 0","28:1":"4 4 0","29:0":"1 2 0","29:1":"6 1 0","30:0":"3 1 0","30:1":"1 1 0","31:0":"2 5 0","31:1":"5 4 0","32:0":"2 3 0","32:1":"5 3 0","33:0":"3 1 0","34:0":"1 5 0","35:0":"1 7 0","37:0":"1 1 0","38:0":"1 3 0","39:0":"6 7 3","40:0":"4 2 3","41:0":"3 5 3","42:0":"4 1 0","43:0":"3 7 0","44:0":"3 5 0","45:0":"6 2 0","46:0":"2 2 2","47:0":"2 4 2","48:0":"3 7 2","49:0":"3 5 2","50:0":"6 5 2","51:0":"6 3 2","52:0":"1 5 0","52:1":"6 4 0","53:0":"4 5 0","53:1":"1 7 0","54:0":"4 7 0","54:1":"3 2 0","55:0":"2 1 0","55:1":"5 4 0","56:0":"1 3 0","56:1":"5 2 0","57:0":"6 1 0","57:1":"1 1 0","58:0":"1 1 0","58:1":"6 6 0","58:2":"4 3 0","58:3":"3 6 0","58:4":"2 4 0","59:0":"6 3 0","59:1":"2 6 0","59:2":"3 4 0","59:3":"1 3 0","59:4":"5 3 0","60:0":"1 4 0","60:1":"2 1 0","60:2":"6 4 0","60:3":"3 1 0","60:4":"4 1 0","61:0":"2 3 0","61:1":"6 1 0","61:2":"4 4 0","61:3":"1 6 0","61:4":"3 3 0","62:0":"6 7 0","62:1":"1 7 0","62:2":"5 1 0","62:3":"3 8 0","63:0":"2 7 0","63:1":"3 7 0","63:2":"6 8 0","63:3":"5 4 0","64:0":"6 1 0","64:1":"3 3 0","65:0":"5 1 0","65:1":"3 1 0","66:0":"4 7 0","66:1":"2 7 0","67:0":"4 5 0","67:1":"2 5 0","68:0":"4 3 1","68:1":"2 3 1","69:0":"4 1 1","69:1":"2 1 1","70:0":"6 3 0","71:0":"4 7 0"}/*END*/

function seed() {
  const lessons = PLAN.flatMap(([subject, teacher, classes, blocks, rooms = []]) => classes.map((c) => ({ subject, teachers: [teacher], classes: [c].flat(), blocks, rooms, across: false, note: '' }))).map((x, i) => ({ id: i + 1, ...x }))
  const places = {}
  for (const [key, text] of Object.entries(PLACES)) { const [l, i] = key.split(':').map(Number), [day, period, room] = text.split(' ').map(Number); places[key] = { day, period, room: room || null, length: lessons[l - 1].blocks[i], locked: false } }
  // The second draft shows what a later change of the data does: a clash, and lessons without a place.
  const other = structuredClone(places), mine = Object.keys(other).filter((k) => lessons[k.split(':')[0] - 1].classes[0] === 1 && other[k].length === 2), theirs = Object.keys(other).filter((k) => lessons[k.split(':')[0] - 1].teachers[0] === 1 && lessons[k.split(':')[0] - 1].classes[0] === 2 && other[k].length === 2)
  if (theirs.length) { const own = mine.find((k) => lessons[k.split(':')[0] - 1].teachers[0] === 1); const gone = mine.find((k) => k !== own && other[k].day === other[theirs[0]].day && other[k].period === other[theirs[0]].period); if (gone) delete other[gone]; Object.assign(other[own], { day: other[theirs[0]].day, period: other[theirs[0]].period }) }
  return {
    lessons,
    drafts: [
      { id: 1, name: 'Draf 1', status: 'draft', places },
      { id: 2, name: 'Draf 2 (sebelum data berubah)', status: 'draft', places: other },
      { id: 3, name: 'Jadwal awal semester', status: 'published', places: structuredClone(places) },
    ],
    current: 1,
    next: { lesson: lessons.length + 1, draft: 4 },
  }
}

const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.lessons) return v } catch {} return seed() }
const db = load()
const save = () => localStorage.setItem(KEY, JSON.stringify(db))

const find = (list, id) => list.find((x) => x.id === id)
const clock = (m) => String(Math.floor(m / 60)).padStart(2, '0') + '.' + String(m % 60).padStart(2, '0')
const subject = (id) => find(SUBJECTS, id), teacher = (id) => find(TEACHERS, id), klass = (id) => find(CLASSES, id), room = (id) => find(ROOMS, id)
const names = (list) => list.map((x) => x.name).join(' + ')
const bellOf = (classId) => find(BELLS, klass(classId).bell)
const periods = (bell, day) => (bell.days[day] ?? []).filter((x) => x.n)

/** Every block of every lesson: the unit that has a place. */
function blocks() {
  return db.lessons.flatMap((l) => l.blocks.map((length, i) => ({ key: l.id + ':' + i, lesson: l, length, name: `${subject(l.subject).name} ${names(l.classes.map(klass))}` })))
}
/** The clock times of a block in this place, or null when it does not fit there (H5). */
function spot(block, day, period) {
  const bell = bellOf(block.lesson.classes[0]), list = periods(bell, day).slice(period - 1, period - 1 + block.length)
  if (list.length < block.length) return null
  const start = list[0].start, end = list[list.length - 1].end
  if (!block.lesson.across && bell.days[day].some((x) => !x.n && x.start >= start && x.end <= end)) return null
  return { day, start, end }
}
const meet = (a, b) => a.day === b.day && a.start < b.end && b.start < a.end

/** The blocks that have a place, with their times. A place that no longer fits the data counts as none. */
function placed(places) {
  return blocks().flatMap((b) => { const p = places[b.key], s = p && p.length === b.length && spot(b, p.day, p.period); return s ? [{ ...b, ...p, ...s }] : [] })
}
/** All reasons why a block cannot be here, each with the block in the way; `list` is `placed(...)`. */
function refusals(list, block, day, period, roomId) {
  const s = spot(block, day, period), found = []
  if (!s) return [{ rule: 'H5', text: `Tidak cukup ${block.length} jam berurutan.` }]
  for (const id of block.lesson.teachers) if (teacher(id).no.some((m) => meet(m, s))) found.push({ rule: 'H4', text: `${teacher(id).name} tidak bisa pada jam ini.` })
  const others = list.filter((x) => x.key !== block.key && x.day === day), now = others.filter((x) => meet(x, s))
  for (const x of now) {
    const c = x.lesson.classes.find((id) => block.lesson.classes.includes(id)), t = x.lesson.teachers.find((id) => block.lesson.teachers.includes(id))
    if (c) found.push({ rule: 'H1', by: x.key, text: `${klass(c).name} sudah ada ${subject(x.lesson.subject).name}.` })
    if (t) found.push({ rule: 'H2', by: x.key, text: `${teacher(t).name} sudah mengajar ${names(x.lesson.classes.map(klass))} pukul ${clock(x.start)}.` })
  }
  for (const x of others) if (x.lesson.id === block.lesson.id && block.lesson.blocks.length <= Object.keys(bellOf(block.lesson.classes[0]).days).length) found.push({ rule: 'H7', by: x.key, text: `${subject(block.lesson.subject).name} sudah ada pada hari ini.` })
  if (roomId) { const here = now.filter((x) => x.room === roomId); if (here.length >= room(roomId).capacity) found.push({ rule: 'H3', by: here[0].key, text: `Ruang ${room(roomId).name} sudah dipakai ${names(here[0].lesson.classes.map(klass))}.` }) }
  return found
}
/** The best room for a block here: { room, refused: [...] }. */
function tryPlace(list, block, day, period) {
  const options = (block.lesson.rooms.length ? block.lesson.rooms : [null]).map((id) => ({ room: id, refused: refusals(list, block, day, period, id) }))
  return options.sort((a, b) => a.refused.length - b.refused.length)[0]
}

/** Pairs of lessons that clash, and lessons where they cannot be: what must be solved before publishing. */
function conflicts(places) {
  const list = placed(places), seen = new Set()
  return list.flatMap((b) => refusals(list, b, b.day, b.period, b.room).filter((r) => { const id = r.rule + [b.key, r.by].sort(); if (seen.has(id)) return false; seen.add(id); return true }).map((r) => ({ ...r, key: b.key, name: b.name, day: b.day, period: b.period })))
}

/** Empty periods of classes and idle periods of teachers, as SPEC 9 counts them (roughly). */
function quality(places) {
  const list = placed(places), idle = (own, first) => { let sum = 0; for (let day = 1; day < 7; day++) { const x = own.filter((b) => b.day === day).sort((a, b) => a.start - b.start); if (!x.length) continue; let end = first ? at('07.00') : x[0].start; for (const b of x) { let gap = b.start - end; if (first) gap = periods(bellOf(b.lesson.classes[0]), day).filter((p) => p.start >= end && p.end <= b.start).length * 40; else if (gap <= 25) gap = 0; sum += Math.round(Math.max(0, gap) / 42); end = Math.max(end, b.end) } } return sum }
  return { classes: CLASSES.reduce((n, c) => n + idle(list.filter((b) => b.lesson.classes.includes(c.id)), true), 0), teachers: TEACHERS.reduce((n, t) => n + idle(list.filter((b) => b.lesson.teachers.includes(t.id)), false), 0) }
}

const hoursOf = (l) => l.blocks.reduce((a, b) => a + b, 0)
const classHours = (id) => db.lessons.filter((l) => l.classes.includes(id)).reduce((n, l) => n + hoursOf(l), 0)
const classRoom = (id) => Object.keys(bellOf(id).days).reduce((n, day) => n + periods(bellOf(id), Number(day)).length, 0)
const teacherHours = (id) => db.lessons.filter((l) => l.teachers.includes(id)).reduce((n, l) => n + hoursOf(l), 0)
const teacherFree = (id) => Object.keys(BELLS[0].days).reduce((n, day) => n + periods(BELLS[0], Number(day)).filter((p) => !teacher(id).no.some((m) => meet(m, { day: Number(day), ...p }))).length, 0)

/** SPEC 8, "Cek data": what can never work, and what will be hard. */
function checkData() {
  const errors = [], warnings = []
  for (const c of CLASSES) {
    const n = classHours(c.id), m = classRoom(c.id), href = 'app-pelajaran.html?kelas=' + c.id
    if (n > m) errors.push({ text: `${c.name}: ${n} jam pelajaran, hanya ada ${m} jam.`, href, action: 'Lihat pelajaran' })
    if (!n) warnings.push({ text: `${c.name} belum punya pelajaran.`, href, action: 'Tambah pelajaran' })
  }
  for (const t of TEACHERS) {
    const n = teacherHours(t.id), m = teacherFree(t.id), href = 'app-pelajaran.html?guru=' + t.id
    if (n > m) errors.push({ text: `${t.name}: ${n} jam mengajar, hanya ada ${m} jam kosong.`, href, action: 'Lihat pelajaran' })
    else if (n && n >= m * 0.9) warnings.push({ text: `${t.name}: ${n} jam mengajar dari ${m} jam kosong. Jadwalnya akan sulit disusun.`, href, action: 'Lihat pelajaran' })
  }
  return { errors, warnings }
}

/** Why a block has no place: every place counted once, by its first reason. */
function why(places, block) {
  const list = placed(places), counts = {}, moves = []; let total = 0
  for (let day = 1; day < 7; day++) for (const { n } of periods(bellOf(block.lesson.classes[0]), day)) {
    if (!spot(block, day, n)) continue
    total++
    const { refused } = tryPlace(list, block, day, n)
    if (!refused.length) { counts['masih kosong'] = (counts['masih kosong'] ?? 0) + 1; continue }
    const r = refused[0], t = names(block.lesson.teachers.map(teacher))
    const text = { H1: `karena ${names(block.lesson.classes.map(klass))} sudah terisi`, H2: `karena ${t} sudah mengajar`, H4: `karena ${t} tidak bisa`, H7: 'karena sudah ada pada hari itu', H3: 'karena ruang sudah dipakai' }[r.rule]
    counts[text] = (counts[text] ?? 0) + 1
    const by = new Set(refused.map((x) => x.by))
    if (by.size === 1 && !by.has(undefined)) moves.push({ day, period: n, by: [...by][0] })
  }
  const move = moves[0], other = move && blocks().find((b) => b.key === move.by)
  return `${block.name} (${block.length} jam): dari ${total} tempat, ${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(', ')}.` + (move ? ` Bisa di ${DAYS[move.day]} jam ${move.period} kalau ${other.name} dipindah.` : '')
}

/** A small solver: places what is hard first, and takes out what is in the way. Call `step()` until `done`. */
function solver(fixed, chosen) {
  const places = structuredClone(fixed), all = blocks().filter((b) => b.lesson.classes.some((c) => chosen.includes(c)) && !places[b.key]?.locked)
  const mine = all.filter((b) => b.lesson.classes.every((c) => chosen.includes(c)))
  for (const b of mine) delete places[b.key]
  const spots = (b) => { const out = []; for (let day = 1; day < 7; day++) for (const { n } of periods(bellOf(b.lesson.classes[0]), day)) if (!refusals([], b, day, n, null).length) out.push([day, n]); return out }
  const choice = new Map(mine.map((b) => [b.key, spots(b)])), effort = {}
  let queue = [...mine].sort((a, b) => choice.get(b.key).length / b.length - choice.get(a.key).length / a.length), best = { left: Infinity }, still = 0
  const cost = () => { const q = quality(places); return q.classes * 5 + q.teachers }
  const put = (b, day, period, r) => { places[b.key] = { day, period, room: r, length: b.length, locked: false } }
  const keep = () => { const left = mine.filter((b) => !places[b.key]).length, c = cost(); if (left < best.left || (left === best.left && c < best.cost)) { best = { left, cost: c, places: structuredClone(places) }; still = 0; return true } return false }
  const state = { total: mine.length, placed: 0, cost: 0, done: false, get places() { return best.places ?? places } }
  state.step = () => {
    still++
    if (queue.length) {
      const b = queue.pop(), list = placed(places), options = choice.get(b.key).map(([day, n]) => ({ day, n, ...tryPlace(list, b, day, n) })).sort(() => Math.random() - 0.5)
      const free = options.filter((o) => !o.refused.length).sort((x, y) => x.n - y.n)[0]
      if (free) put(b, free.day, free.n, free.room)
      else {
        effort[b.key] = (effort[b.key] ?? 1) + 1
        const weigh = (o) => o.refused.reduce((n, r) => n + (r.by && !places[r.by]?.locked && mine.some((m) => m.key === r.by) ? effort[r.by] ?? 1 : Infinity), 0)
        const o = options.sort((x, y) => weigh(x) - weigh(y))[0]
        if (o && weigh(o) < Infinity && effort[b.key] % 8) { for (const r of o.refused) if (places[r.by]) { delete places[r.by]; queue.push(mine.find((m) => m.key === r.by)) } put(b, o.day, o.n, o.room) } else queue.unshift(b)
      }
      if (still > 600) { for (const k of mine) delete places[k.key]; Object.assign(places, structuredClone(best.places)); queue = [] }
      keep()
    } else {
      const b = mine[Math.floor(Math.random() * mine.length)], old = places[b.key]
      if (old) {
        const before = cost(), list = placed(places), [day, n] = choice.get(b.key)[Math.floor(Math.random() * choice.get(b.key).length)], o = tryPlace(list, b, day, n)
        if (!o.refused.length) { put(b, day, n, o.room); if (cost() > before) places[b.key] = old }
        else { const next = exchange(places, b.key, day, n); if (next) { const was = structuredClone(places); Object.assign(places, next); if (cost() > before) Object.assign(places, was) } }
      }
      keep()
      if (still > 2500) state.done = true
    }
    state.placed = state.total - best.left; state.cost = best.cost
  }
  return state
}

/** The places after `key` and the one block in its way change places, or null when that does not work. */
function exchange(places, key, day, period) {
  const own = places[key]; if (!own) return null
  const all = blocks(), a = all.find((b) => b.key === key), ways = tryPlace(placed(places), a, day, period).refused
  const by = new Set(ways.map((r) => r.by)); if (by.size !== 1 || by.has(undefined)) return null
  const other = all.find((b) => b.key === [...by][0]); if (places[other.key].locked) return null
  if (other.lesson === a.lesson && other.length === a.length) return null // the same card twice: nothing would change
  const next = { ...places }; delete next[key]; delete next[other.key]
  const one = tryPlace(placed(next), a, day, period); if (one.refused.length) return null
  next[key] = { ...own, day, period, room: one.room }
  const two = tryPlace(placed(next), other, own.day, own.period); if (two.refused.length) return null
  next[other.key] = { ...places[other.key], day: own.day, period: own.period, room: two.room }
  return next
}

/** The places after the blocks in the way are taken out (they go back to the tray), or null when that is not enough. */
function replace(places, key, day, period) {
  const block = blocks().find((b) => b.key === key), next = { ...places }; delete next[key]
  const gone = [...new Set(tryPlace(placed(next), block, day, period).refused.map((r) => r.by))]
  if (!gone.length || gone.some((k) => !k || places[k].locked)) return null
  for (const k of gone) delete next[k]
  const { refused, room } = tryPlace(placed(next), block, day, period); if (refused.length) return null
  next[key] = { day, period, room, length: block.length, locked: false }
  return { places: next, gone }
}

window.S = {
  db, save, DAYS, BELLS, CLASSES, ROOMS, SUBJECTS, TEACHERS, PLAN,
  reset() { localStorage.removeItem(KEY); location.reload() },
  role: 'admin',
  find, clock, subject, teacher, klass, room, names, bellOf, periods, blocks, spot, meet, placed, refusals, tryPlace, exchange, replace, conflicts, quality, checkData, why, solver,
  hoursOf, classHours, classRoom, teacherHours, teacherFree,
  draft: () => find(db.drafts, db.current) ?? db.drafts[0],
  addDraft(name, places) { const d = { id: db.next.draft++, name, status: 'draft', places }; db.drafts.unshift(d); db.current = d.id; save(); return d },
  /** SPEC 7. `mode` is "each" (a lesson per class) or "together" (one lesson for all of them). */
  saveLesson(id, input, mode) {
    if (!input.subject) throw new Error('Pilih mapel.')
    if (!input.classes.length) throw new Error('Pilih paling sedikit satu kelas.')
    if (!input.teachers.length) throw new Error('Pilih paling sedikit satu guru.')
    if (!/^[1-6](\+[1-6]){0,9}$/.test(input.blocks)) throw new Error('Blok harus ditulis seperti 2+2+1.')
    if (mode === 'together' && new Set(input.classes.map((c) => klass(c).bell)).size > 1) throw new Error('Kelas gabungan harus memakai pola jam yang sama.')
    const data = { ...input, blocks: input.blocks.split('+').map(Number) }
    if (id) Object.assign(find(db.lessons, id), data)
    else for (const classes of mode === 'together' ? [input.classes] : input.classes.map((c) => [c])) db.lessons.push({ id: db.next.lesson++, ...data, classes })
    save()
  },
  deleteLesson(id) { db.lessons.splice(db.lessons.findIndex((l) => l.id === id), 1); save() },
}
})()
