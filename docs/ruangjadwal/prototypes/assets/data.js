// Prototype data and rules (../SPEC.md), kept in localStorage so an action on one page shows on the others. "Reset
// data" in the prototype bar restores the seed. Prototype only: the real rules are in src/features/jadwal/rules.ts and
// the real solver in solver.ts; the ones here are short and slow. Names are fictional. Bump the version in KEY when the
// seed's shape changes.
(() => {
const KEY = 'ruangjadwal-proto-v3'

window.PROTO = {
  app: { name: 'RuangJadwal', tagline: '2026/2027 Genap', home: 'app-susun.html' },
  roles: [{ id: 'admin', label: 'Admin', user: { name: 'Admin Jadwal', detail: 'Admin' } }],
  nav: [
    { label: null, items: [
      { id: 'susun', label: 'Susun jadwal', icon: 'list-checks', href: 'app-susun.html' },
      { id: 'papan', label: 'Papan', icon: 'layout-grid', href: 'app-papan.html' },
    ] },
  ],
}

const DAYS = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Ahad']
const at = (text) => { const [h, m] = text.split('.').map(Number); return h * 60 + m }
/** The entries of a day from the few numbers of a bell pattern: numbered periods and breaks. */
function hours(bell, count, day) {
  const over = bell.perDay?.[day], start = over?.start ?? bell.start, breaks = over?.breaks ?? bell.breaks
  const list = []; let time = start
  for (let n = 1; n <= count; n++) {
    list.push({ n, start: time, end: time + bell.minutes }); time += bell.minutes
    const pause = breaks.find((x) => x.after === n)
    if (pause && n < count) { list.push({ start: time, end: time + pause.minutes, label: 'Istirahat' }); time += pause.minutes }
  }
  return list
}
/** Works out the days again after a change; `counts` is the number of periods per day, Senin first. */
const ring = (bell) => { bell.days = Object.fromEntries(bell.counts.flatMap((count, i) => count ? [[i + 1, hours(bell, count, i + 1)]] : [])); return bell }

const seedBells = () => [
  ring({ id: 1, name: 'SMP', start: at('07.00'), minutes: 40, counts: [8, 8, 8, 8, 5, 8, 0], breaks: [{ after: 3, minutes: 20 }, { after: 6, minutes: 20 }], perDay: {} }),
  ring({ id: 2, name: 'SMA', start: at('07.00'), minutes: 45, counts: [8, 8, 8, 8, 5, 8, 0], breaks: [{ after: 4, minutes: 20 }, { after: 6, minutes: 20 }], perDay: {} }),
]
const seedClasses = () => ['VII-A', 'VII-B', 'VIII-A', 'VIII-B', 'X-A', 'X-B'].map((name, i) => ({ id: i + 1, name, level: name.split('-')[0], bell: i < 4 ? 1 : 2, teacher: null }))
const seedRooms = () => [{ id: 1, name: 'Lab IPA', capacity: 1 }, { id: 2, name: 'Lab Komputer', capacity: 1 }, { id: 3, name: 'Lapangan', capacity: 2 }]
const HUES = [215, 150, 30, 95, 55, 275, 0, 190, 325, 240, 125, 170, 200, 345, 75, 15]
const seedSubjects = () => [['Matematika', 'MTK'], ['B. Indonesia', 'BIN'], ['B. Inggris', 'BIG'], ['IPA', 'IPA'], ['IPS', 'IPS'], ['PAI', 'PAI'], ['PPKn', 'PKN'], ['PJOK', 'PJK'], ['Seni Budaya', 'SBD'], ['Informatika', 'INF'], ['B. Arab', 'ARB'], ['Tahfiz', 'THF'], ['Fisika', 'FIS'], ['Kimia', 'KIM'], ['Biologi', 'BIO'], ['Sejarah', 'SEJ']]
  .map(([name, code], i) => ({ id: i + 1, name, code, hue: HUES[i], rooms: [], teaching: 'teacher' }))
const whole = (day) => ({ day, start: 0, end: 1440 })
const seedTeachers = () => [['Fauzan Hakim', 'FZH'], ['Ratna Dewi', 'RTD'], ['Salsabila Nur', 'SLN'], ['Teguh Pratama', 'TGP'], ['Wulan Sari', 'WLS', [whole(3)]], ['Bagus Wicaksono', 'BGW', [whole(6)]], ['Hendra Kusuma', 'HDK', [whole(1)]], ['Laila Rahma', 'LLR'], ['Yusuf Ramadhan', 'YSR'], ['Dimas Aryo', 'DMA', [whole(2), whole(4), whole(5), whole(6), { day: 3, start: at('08.20'), end: 1440 }]], ['Rizky Maulana', 'RZM'], ['Nadia Putri', 'NDP', [whole(5)]], ['Hasan Basri', 'HSB'], ['Umar Said', 'UMS']]
  .map(([name, code, no = []], i) => ({ id: i + 1, name, code, no, load: null, subjects: [...new Set(PLAN.filter((x) => x[1] === i + 1).map((x) => x[0]))] }))

/** subject, teacher, classes, blocks, rooms; classes in one inner list have the lesson together. */
const PLAN = [
  [1, 1, [1, 2, 3, 4], [2, 2, 1]], [1, 2, [5, 6], [2, 2, 1]], [2, 3, [1, 2, 3, 4], [2, 2, 1]], [2, 4, [5, 6], [2, 2]], [3, 5, [1, 2, 3, 4], [2, 2]], [3, 5, [5, 6], [2, 1]],
  [4, 6, [1, 2, 3, 4], [2, 2], [1]], [5, 8, [1, 2, 3, 4], [2, 2]], [6, 9, [1, 2, 3, 4, 5, 6], [2, 1]], [7, 10, [1, 2, 3, 4, 5, 6], [2]], [8, 11, [[1, 2], [3, 4], [5, 6]], [2], [3]],
  [9, 4, [1, 2, 3, 4], [2]], [10, 12, [1, 2, 3, 4, 5, 6], [2], [2]], [11, 13, [1, 2, 3, 4, 5, 6], [2, 2]], [12, 14, [1, 2, 3, 4], [1, 1, 1, 1, 1]], [12, 14, [5, 6], [1, 1, 1, 1]],
  [13, 7, [5, 6], [2, 2]], [14, 7, [5, 6], [2, 2]], [15, 6, [5, 6], [2, 2], [1]], [16, 8, [5, 6], [2]],
]
// "lesson:block" → "day period room", made with the real solver from the data above.
const PLACES = /*PLACES*/{"1:0":"6 7 0","1:1":"4 2 0","1:2":"2 1 0","2:0":"1 7 0","2:1":"3 4 0","2:2":"5 3 0","3:0":"5 4 0","3:1":"1 5 0","3:2":"3 1 0","4:0":"4 4 0","4:1":"3 2 0","4:2":"6 6 0","5:0":"4 1 0","5:1":"2 1 0","5:2":"6 8 0","6:0":"1 1 0","6:1":"5 1 0","6:2":"3 8 0","7:0":"3 5 0","7:1":"6 2 0","7:2":"1 3 0","8:0":"3 7 0","8:1":"6 4 0","8:2":"1 4 0","9:0":"3 2 0","9:1":"1 1 0","9:2":"6 1 0","10:0":"1 5 0","10:1":"4 7 0","10:2":"3 4 0","11:0":"6 1 0","11:1":"4 7 0","12:0":"2 3 0","12:1":"4 5 0","13:0":"5 4 0","13:1":"2 2 0","14:0":"5 1 0","14:1":"2 4 0","15:0":"4 5 0","15:1":"6 5 0","16:0":"4 1 0","16:1":"6 7 0","17:0":"1 5 0","17:1":"5 3 0","18:0":"4 3 0","18:1":"1 7 0","19:0":"4 4 1","19:1":"2 5 1","20:0":"5 4 1","20:1":"2 7 1","21:0":"3 5 1","21:1":"5 2 1","22:0":"3 7 1","22:1":"1 1 1","23:0":"1 4 0","23:1":"6 5 0","24:0":"3 1 0","24:1":"1 2 0","25:0":"6 7 0","25:1":"4 1 0","26:0":"2 4 0","26:1":"6 1 0","27:0":"1 1 0","27:1":"6 4 0","28:0":"4 1 0","28:1":"6 1 0","29:0":"6 2 0","29:1":"2 4 0","30:0":"5 1 0","30:1":"1 3 0","31:0":"6 5 0","31:1":"3 7 0","32:0":"2 5 0","32:1":"6 7 0","33:0":"3 1 0","34:0":"1 5 0","35:0":"1 7 0","37:0":"1 1 0","38:0":"1 3 0","39:0":"4 7 3","40:0":"2 1 3","41:0":"3 5 3","42:0":"1 7 0","43:0":"2 1 0","44:0":"2 5 0","45:0":"5 4 0","46:0":"2 7 2","47:0":"6 7 2","48:0":"3 7 2","49:0":"1 7 2","50:0":"4 5 2","51:0":"4 7 2","52:0":"5 1 0","52:1":"3 7 0","53:0":"6 2 0","53:1":"4 5 0","54:0":"4 7 0","54:1":"2 7 0","55:0":"3 5 0","55:1":"6 4 0","56:0":"3 3 0","56:1":"1 3 0","57:0":"1 5 0","57:1":"5 3 0","58:0":"6 1 0","58:1":"4 1 0","58:2":"3 3 0","58:3":"2 4 0","58:4":"1 6 0","59:0":"2 6 0","59:1":"3 6 0","59:2":"4 4 0","59:3":"6 6 0","59:4":"1 1 0","60:0":"5 1 0","60:1":"1 3 0","60:2":"3 4 0","60:3":"4 3 0","60:4":"6 4 0","61:0":"4 6 0","61:1":"1 4 0","61:2":"5 3 0","61:3":"6 3 0","61:4":"2 3 0","62:0":"5 4 0","62:1":"3 8 0","62:2":"6 7 0","62:3":"1 7 0","63:0":"3 7 0","63:1":"6 8 0","63:2":"1 8 0","63:3":"5 5 0","64:0":"2 7 0","64:1":"6 3 0","65:0":"6 5 0","65:1":"4 1 0","66:0":"5 1 0","66:1":"2 5 0","67:0":"6 1 0","67:1":"3 1 0","68:0":"2 3 1","68:1":"3 1 1","69:0":"2 1 1","69:1":"3 3 1","70:0":"4 3 0","71:0":"6 3 0"}/*END*/

function seed() {
  const lessons = PLAN.flatMap(([subject, teacher, classes, blocks, rooms = []]) => classes.map((c) => ({ subject, teachers: [teacher], classes: [c].flat(), blocks, rooms, allRooms: false, fixed: [], across: false, note: '' }))).map((x, i) => ({ id: i + 1, ...x }))
  const places = {}
  for (const [key, text] of Object.entries(PLACES)) { const [l, i] = key.split(':').map(Number), [day, period, room] = text.split(' ').map(Number); places[key] = { day, period, room: room || null, length: lessons[l - 1].blocks[i], locked: false } }
  // The second draft shows what a later change of the data does: a clash, and lessons without a place.
  const other = structuredClone(places), mine = Object.keys(other).filter((k) => lessons[k.split(':')[0] - 1].classes[0] === 1 && other[k].length === 2), theirs = Object.keys(other).filter((k) => lessons[k.split(':')[0] - 1].teachers[0] === 1 && lessons[k.split(':')[0] - 1].classes[0] === 2 && other[k].length === 2)
  if (theirs.length) { const own = mine.find((k) => lessons[k.split(':')[0] - 1].teachers[0] === 1); const gone = mine.find((k) => k !== own && other[k].day === other[theirs[0]].day && other[k].period === other[theirs[0]].period); if (gone) delete other[gone]; Object.assign(other[own], { day: other[theirs[0]].day, period: other[theirs[0]].period }) }
  const subjects = seedSubjects(); for (const [id, , , , rooms = []] of PLAN) subjects[id - 1].rooms = rooms
  return {
    full: 24, bells: seedBells(), classes: seedClasses(), rooms: seedRooms(), subjects, teachers: seedTeachers(), lessons,
    drafts: [
      { id: 1, name: 'Draf 1', status: 'draft', places },
      { id: 2, name: 'Draf 2 (sebelum data berubah)', status: 'draft', places: other },
      { id: 3, name: 'Jadwal awal semester', status: 'published', places: structuredClone(places) },
    ],
    current: 1,
    next: { lesson: lessons.length + 1, draft: 4, id: 100 },
  }
}
/** A school that has entered nothing yet. */
const blank = () => ({ full: 24, bells: [ring({ id: 1, name: 'Umum', start: at('07.00'), minutes: 40, counts: [8, 8, 8, 8, 5, 8, 0], breaks: [{ after: 4, minutes: 20 }], perDay: {} })], classes: [], rooms: [], subjects: [], teachers: [], lessons: [], drafts: [], current: 0, next: { lesson: 1, draft: 1, id: 100 } })

const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.lessons) return v } catch {} return seed() }
const db = load()
db.sites ??= []; db.travel ??= 15 // data saved before there were sites
const save = () => localStorage.setItem(KEY, JSON.stringify(db))
const { bells: BELLS, classes: CLASSES, rooms: ROOMS, subjects: SUBJECTS, teachers: TEACHERS, sites: SITES } = db

const find = (list, id) => list.find((x) => x.id === id)
const clock = (m) => String(Math.floor(m / 60)).padStart(2, '0') + '.' + String(m % 60).padStart(2, '0')
const subject = (id) => find(SUBJECTS, id), teacher = (id) => find(TEACHERS, id), klass = (id) => find(CLASSES, id), room = (id) => find(ROOMS, id), site = (id) => find(SITES, id)
const names = (list) => list.map((x) => x.name).join(' + ') || 'tanpa guru'
const bellOf = (classId) => find(BELLS, klass(classId).bell)
const periods = (bell, day) => (bell.days[day] ?? []).filter((x) => x.n)
const fixedOf = (block) => block.lesson.fixed?.[Number(block.key.split(':')[1])] ?? null
const roomsOf = (block, roomId) => block.lesson.allRooms ? [...(block.lesson.rooms ?? [])] : roomId ? [roomId] : []

/** Where a block is held: at its rooms, else where its class is. Nothing when the school has one site. */
const sitesOf = (block, roomIds) => SITES.length ? [...new Set(roomIds.length ? roomIds.map((id) => room(id)?.site) : [klass(block.lesson.classes[0]).site])].filter(Boolean) : []

/** Every block of every lesson: the unit that has a place. */
function blocks() {
  return db.lessons.flatMap((l) => l.blocks.map((length, i) => ({ key: l.id + ':' + i, lesson: l, length, name: `${subject(l.subject).name} ${names(l.classes.map(klass))}` })))
}
/** The clock times of a block in this place, or null when it does not fit there (H5). */
function spot(block, day, period) {
  const bell = bellOf(block.lesson.classes[0]), list = periods(bell, day).slice(period - 1, period - 1 + block.length)
  if (!list.length || list.length < block.length) return null
  const start = list[0].start, end = list[list.length - 1].end
  if (!block.lesson.across && bell.days[day].some((x) => !x.n && x.start >= start && x.end <= end)) return null
  return { day, start, end }
}
const meet = (a, b) => a.day === b.day && a.start < b.end && b.start < a.end

/** The blocks that have a place, with their times. A place that no longer fits the data counts as none. */
function placed(places) {
  return blocks().flatMap((b) => { const p = places[b.key], s = p && p.length === b.length && spot(b, p.day, p.period); return s ? [{ ...b, ...p, room: b.lesson.allRooms ? null : p.room, rooms: roomsOf(b, p.room), ...s }] : [] })
}
/** All reasons why a block cannot be here, each with the block in the way; `list` is `placed(...)`. */
function refusals(list, block, day, period, roomId) {
  const s = spot(block, day, period), found = []
  if (!s) return [{ rule: 'H5', text: `Tidak cukup ${block.length} jam berurutan.` }]
  const fix = fixedOf(block)
  if (fix && (fix.day !== day || fix.period !== period)) found.push({ rule: 'H8', text: `${subject(block.lesson.subject).name} sudah ditetapkan ${DAYS[fix.day]} jam ${fix.period}.` })
  for (const id of block.lesson.teachers) if (teacher(id).no.some((m) => meet(m, s))) found.push({ rule: 'H4', text: `${teacher(id).name} tidak bisa pada jam ini.` })
  const others = list.filter((x) => x.key !== block.key && x.day === day), now = others.filter((x) => meet(x, s))
  for (const x of now) {
    const c = x.lesson.classes.find((id) => block.lesson.classes.includes(id)), t = x.lesson.teachers.find((id) => block.lesson.teachers.includes(id))
    if (c) found.push({ rule: 'H1', by: x.key, text: `${klass(c).name} sudah ada ${subject(x.lesson.subject).name}.` })
    if (t) found.push({ rule: 'H2', by: x.key, text: `${teacher(t).name} sudah mengajar ${names(x.lesson.classes.map(klass))} pukul ${clock(x.start)}.` })
  }
  // A teacher who changes site needs the time to get there.
  const here = sitesOf(block, roomsOf(block, roomId))
  if (here.length && db.travel) for (const x of others) {
    const t = x.lesson.teachers.find((id) => block.lesson.teachers.includes(id)), gap = x.end <= s.start ? s.start - x.end : x.start - s.end
    if (!t || gap < 0 || gap >= db.travel) continue
    const there = sitesOf(x, x.rooms), away = there.find((id) => here.some((h) => h !== id))
    if (away) found.push({ rule: 'H9', by: x.key, text: `${teacher(t).name} mengajar di ${site(away).name} ${x.end <= s.start ? `sampai pukul ${clock(x.end)}` : `mulai pukul ${clock(x.start)}`}, perlu ${db.travel} menit untuk pindah.` })
  }
  for (const x of others) if (x.lesson.id === block.lesson.id && block.lesson.blocks.length <= Object.keys(bellOf(block.lesson.classes[0]).days).length) found.push({ rule: 'H7', by: x.key, text: `${subject(block.lesson.subject).name} sudah ada pada hari ini.` })
  for (const rid of roomsOf(block, roomId)) {
    const r = room(rid); if (!r) continue
    const here = now.filter((x) => (x.rooms ?? (x.room ? [x.room] : [])).includes(rid))
    if (here.length >= r.capacity) found.push({ rule: 'H3', by: here[0].key, text: `Ruang ${r.name} sudah dipakai ${names(here[0].lesson.classes.map(klass))}.` })
  }
  return found
}
/** The best room for a block here: { room, refused: [...] }. */
function tryPlace(list, block, day, period) {
  if (block.lesson.allRooms) return { room: null, refused: refusals(list, block, day, period, null) }
  const options = (block.lesson.rooms.length ? block.lesson.rooms : [null]).map((id) => ({ room: id, refused: refusals(list, block, day, period, id) }))
  return options.sort((a, b) => a.refused.length - b.refused.length)[0]
}

/** Pairs of lessons that clash, and lessons where they cannot be: what must be solved before publishing. */
function conflicts(places) {
  const list = placed(places), seen = new Set()
  return list.flatMap((b) => refusals(list, b, b.day, b.period, b.room).filter((r) => { const id = r.rule + [b.key, r.by].sort(); if (seen.has(id)) return false; seen.add(id); return true }).map((r) => ({ ...r, key: b.key, name: b.name, day: b.day, period: b.period })))
}

function idleOf(own, first) {
  let sum = 0
  for (let day = 1; day < 8; day++) {
    const x = own.filter((b) => b.day === day).sort((a, b) => a.start - b.start); if (!x.length) continue
    let end = first ? bellOf(own[0].lesson.classes[0]).start : x[0].start
    for (const b of x) { let gap = b.start - end; if (first) gap = periods(bellOf(b.lesson.classes[0]), day).filter((p) => p.start >= end && p.end <= b.start).length * 40; else if (gap <= 25) gap = 0; sum += Math.round(Math.max(0, gap) / 42); end = Math.max(end, b.end) }
  }
  return sum
}
/** Days on which a teacher has lessons at more than one site. */
const siteDays = (list, teacherId) => { const days = {}; for (const b of list) if (b.lesson.teachers.includes(teacherId)) for (const id of sitesOf(b, b.rooms)) (days[b.day] ??= new Set()).add(id); return Object.values(days).filter((x) => x.size > 1).length }
/** Empty periods of classes and idle periods of teachers, as SPEC 9 counts them (roughly). */
function quality(places) {
  const list = placed(places)
  return { moves: SITES.length ? TEACHERS.reduce((n, t) => n + siteDays(list, t.id), 0) : 0, classes: CLASSES.reduce((n, c) => n + idleOf(list.filter((b) => b.lesson.classes.includes(c.id)), true), 0), teachers: TEACHERS.reduce((n, t) => n + idleOf(list.filter((b) => b.lesson.teachers.includes(t.id)), false), 0) }
}

const hoursOf = (l) => l.blocks.reduce((a, b) => a + b, 0)
const classHours = (id) => db.lessons.filter((l) => l.classes.includes(id)).reduce((n, l) => n + hoursOf(l), 0)
const classRoom = (id) => Object.keys(bellOf(id).days).reduce((n, day) => n + periods(bellOf(id), Number(day)).length, 0)
const teacherHours = (id) => db.lessons.filter((l) => l.teachers.includes(id)).reduce((n, l) => n + hoursOf(l), 0)
const loadOf = (id) => teacher(id)?.load ?? Math.max(db.full, 1)
const freeInBell = (t, bell) => Object.keys(bell.days).reduce((n, day) => n + periods(bell, Number(day)).filter((p) => !t.no.some((m) => meet(m, { day: Number(day), ...p }))).length, 0)
/** Periods a week a teacher can teach: of the bell pattern with the most of the teacher's classes. */
const teacherFree = (id) => { const own = BELLS.map((b) => [db.lessons.filter((l) => l.teachers.includes(id) && klass(l.classes[0]).bell === b.id).length, b]).sort((a, b) => b[0] - a[0])[0][1]; return freeInBell(teacher(id), own) }
const missing = () => db.lessons.filter((l) => !l.teachers.length && subject(l.subject).teaching !== 'none')

/** SPEC 8, "Cek data": what can never work, and what will be hard. `step` is where it is fixed. */
function checkData() {
  const errors = [], warnings = []
  for (const c of CLASSES) {
    const n = classHours(c.id), m = classRoom(c.id)
    if (n > m) errors.push({ text: `${c.name}: ${n} jam pelajaran, hanya ada ${m} jam.`, step: 'mapel', action: 'Atur jam mapel' })
    if (!n) warnings.push({ text: `${c.name} belum punya pelajaran.`, step: 'mapel', action: 'Isi mapel' })
  }
  const free = missing()
  if (free.length) warnings.push({ text: `${free.length} pelajaran belum punya guru. Tempatnya tetap dicarikan, tanpa melihat jadwal guru.`, step: 'tugas', action: 'Bagi tugas' })
  for (const t of TEACHERS) {
    const n = teacherHours(t.id), m = teacherFree(t.id)
    if (n > m) errors.push({ text: `${t.name}: ${n} jam mengajar, hanya ada ${m} jam kosong.`, step: 'tugas', action: 'Kurangi tugasnya', teacher: t.id })
    else if (n && n >= m * 0.9) warnings.push({ text: `${t.name}: ${n} jam mengajar, bisa ${m} jam. Jadwalnya akan sulit disusun.`, step: 'tugas', action: 'Lihat tugasnya', teacher: t.id })
  }
  const fixedBlocks = blocks().filter((b) => fixedOf(b)), fixedPlaces = {}
  for (const b of fixedBlocks) {
    const fix = fixedOf(b), o = tryPlace([], b, fix.day, fix.period)
    if (!spot(b, fix.day, fix.period)) errors.push({ text: `${b.name}: waktu tetap ${DAYS[fix.day]} jam ${fix.period} tidak cukup ${b.length} jam berurutan.`, step: 'mapel', action: 'Atur waktu tetap' })
    else fixedPlaces[b.key] = { day: fix.day, period: fix.period, room: o.room, length: b.length, locked: true }
  }
  for (const c of conflicts(fixedPlaces)) errors.push({ text: `Waktu tetap ${c.name}: ${c.text}`, step: 'mapel', action: 'Atur waktu tetap' })
  return { errors, warnings }
}

// Helpers for the guided page.
const COUNT_WORDS = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh']
const wordsFor = (parts) => `${COUNT_WORDS[parts.length]} pertemuan: ` + (parts.length > 1 && parts.every((n) => n === parts[0]) ? `masing-masing ${parts[0]} jam` : `${parts.length > 2 ? parts.slice(0, -1).join(', ') + ',' : parts.slice(0, -1).join('')}${parts.length > 1 ? ' dan ' : ''}${parts[parts.length - 1]} jam`)
function parseSplit(text) {
  const clean = String(text ?? '').replace(/\s+/g, '')
  if (!/^\d+(\+\d+)*$/.test(clean)) throw new Error('Blok harus ditulis seperti 2+2+1.')
  const parts = clean.split('+').map(Number)
  if (parts.length > 10) throw new Error('Pembagian paling banyak 10 pertemuan.')
  if (parts.some((n) => n < 1 || n > 6)) throw new Error('Setiap pertemuan harus 1 sampai 6 jam.')
  return parts
}
const pack = (h, max) => { const out = []; while (h > 0) { const n = Math.min(max, h); out.push(n); h -= n } return out }
const balanced = (h, k) => { if (k < 1 || k > 10 || h < k || h > k * 6) return null; const q = Math.floor(h / k), r = h % k; return Array.from({ length: k }, (_, i) => q + (i < r ? 1 : 0)) }
function splitOptions(total) {
  if (!Number.isInteger(total) || total < 1 || total > 60) return []
  const seen = new Set(), out = [], push = (parts) => { if (!parts || !parts.length || parts.length > 10 || parts.some((n) => n < 1 || n > 6)) return; const text = parts.join('+'); if (seen.has(text)) return; seen.add(text); out.push({ text, words: wordsFor(parts) }) }
  push(pack(total, 2))
  push(balanced(total, Math.ceil(total / 3)))
  push(pack(total, 3))
  push(pack(total, 4))
  push(pack(total, 5))
  push(pack(total, 6))
  push(balanced(total, Math.ceil(total / 6)))
  if (total <= 6) push([total])
  if (total <= 10) push(pack(total, 1))
  return out
}

const levels = () => [...new Set(CLASSES.map((c) => c.level))]
const ofLevel = (level) => CLASSES.filter((c) => c.level === level)
const lessonsOf = (subjectId, classId) => db.lessons.filter((l) => l.subject === subjectId && l.classes.includes(classId))
/** The split of a subject for these classes: "2+2+1", '' for none, or null when they differ. */
function splitOf(subjectId, classIds) { const found = new Set(classIds.map((id) => lessonsOf(subjectId, id).map((l) => l.blocks.join('+')).join(' '))); return found.size > 1 ? null : [...found][0] ?? '' }
/** Gives these classes this split, keeping teachers, rooms, and fixed times of blocks that remain; '' removes it. */
function setSplitFor(subjectId, classIds, text) {
  const parts = text ? parseSplit(text) : null
  for (const id of classIds) {
    const [first, ...more] = lessonsOf(subjectId, id)
    for (const l of parts ? more : [first, ...more].filter(Boolean)) { l.classes = l.classes.filter((x) => x !== id); if (!l.classes.length) db.lessons.splice(db.lessons.indexOf(l), 1) }
    if (parts && first) { first.blocks = [...parts]; first.fixed = (first.fixed ?? []).slice(0, parts.length) }
    if (parts && !first) db.lessons.push({ id: db.next.lesson++, subject: subjectId, teachers: [], classes: [id], blocks: [...parts], rooms: [...subject(subjectId).rooms], allRooms: false, fixed: [], across: false, note: '' })
  }
  save()
}
/** The split of a subject in a level: "2+2+1", '' for none, or null when its classes differ. */
const split = (subjectId, level) => splitOf(subjectId, ofLevel(level).map((c) => c.id))
/** Gives all classes of a level this split, with the teachers they have; '' takes the subject away. */
const setSplit = (subjectId, level, text) => setSplitFor(subjectId, ofLevel(level).map((c) => c.id), text)

/** Sets fixed times for a subject in chosen classes; creates 1-hour blocks when no lesson exists yet. */
function setFixed(subjectId, classIds, times, together) {
  if (!classIds.length) throw new Error('Pilih paling sedikit satu kelas.')
  const list = times.map((t) => t ? { day: t.day, period: t.period } : null)
  if (together) {
    if (new Set(classIds.map((c) => klass(c).bell)).size > 1) throw new Error('Kelas gabungan harus memakai pola jam yang sama.')
    const hit = db.lessons.filter((l) => l.subject === subjectId && l.classes.some((c) => classIds.includes(c)))
    if (hit.length) {
      const first = hit[0], ts = new Set(first.teachers), rs = new Set(first.rooms)
      for (const l of hit.slice(1)) { for (const x of l.teachers) ts.add(x); for (const x of l.rooms) rs.add(x); l.classes = l.classes.filter((c) => !classIds.includes(c)); if (!l.classes.length) db.lessons.splice(db.lessons.indexOf(l), 1) }
      first.classes = [...new Set([...first.classes.filter((c) => !classIds.includes(c)), ...classIds])]
      first.teachers = [...ts]; first.rooms = [...rs]
      while (first.blocks.length < list.length) first.blocks.push(1)
      first.fixed = list
    } else db.lessons.push({ id: db.next.lesson++, subject: subjectId, teachers: [], classes: [...classIds], blocks: list.map(() => 1), rooms: [...subject(subjectId).rooms], allRooms: false, fixed: list, across: false, note: '' })
  } else {
    for (const id of classIds) {
      const first = lessonsOf(subjectId, id)[0]
      if (first) { while (first.blocks.length < list.length) first.blocks.push(1); first.fixed = list.map((t) => t ? { ...t } : null) }
      else db.lessons.push({ id: db.next.lesson++, subject: subjectId, teachers: [], classes: [id], blocks: list.map(() => 1), rooms: [...subject(subjectId).rooms], allRooms: false, fixed: list.map((t) => t ? { ...t } : null), across: false, note: '' })
    }
  }
  save()
}

/** Hours that need a teacher in a week, all or of one subject. Classes together count once, two teachers twice. */
const taught = (subjectId) => db.lessons.filter((l) => subject(l.subject).teaching !== 'none' && (!subjectId || l.subject === subjectId)).reduce((n, l) => n + hoursOf(l) * Math.max(1, l.teachers.length), 0)

/** Shares out missing lessons among eligible teachers, using augmenting paths to make room; returns how many are left. */
function share() {
  const assigned = new Set()
  const hoursInBell = (tid, bellId) => db.lessons.filter((l) => l.teachers.includes(tid) && klass(l.classes[0]).bell === bellId).reduce((n, l) => n + hoursOf(l), 0)
  const canTake = (t, l, extra = 0) => {
    const h = hoursOf(l) + extra, bell = bellOf(l.classes[0])
    if (freeInBell(t, bell) < h + hoursInBell(t.id, bell.id)) return false
    return teacherHours(t.id) + h <= loadOf(t.id)
  }
  const candidates = (l) => {
    const s = subject(l.subject)
    if (s.teaching === 'class_teacher') { const tid = klass(l.classes[0]).teacher; const t = tid && teacher(tid); return t ? [t] : [] }
    const level = klass(l.classes[0]).level, known = (t) => db.lessons.some((x) => x.subject === l.subject && x.teachers.includes(t.id) && klass(x.classes[0]).level === level)
    return TEACHERS.filter((t) => t.subjects.includes(l.subject)).sort((a, b) => Number(known(b)) - Number(known(a)) || teacherHours(a.id) - teacherHours(b.id))
  }
  const tryAugment = (l, seenLessons, seenTeachers) => {
    for (const t of candidates(l)) {
      if (canTake(t, l)) { l.teachers = [t.id]; assigned.add(l.id); return true }
      if (seenTeachers.has(t.id)) continue
      seenTeachers.add(t.id)
      const movable = db.lessons.filter((x) => assigned.has(x.id) && x.teachers.includes(t.id) && !seenLessons.has(x.id))
      for (const x of movable) {
        seenLessons.add(x.id)
        const old = x.teachers
        x.teachers = []
        if (canTake(t, l)) {
          l.teachers = [t.id]
          if (tryAugment(x, seenLessons, seenTeachers)) { assigned.add(l.id); return true }
          l.teachers = []
        }
        x.teachers = old
      }
    }
    return false
  }
  const todo = missing().sort((a, b) => candidates(a).length - candidates(b).length || hoursOf(b) - hoursOf(a))
  for (const l of todo) tryAugment(l, new Set([l.id]), new Set())
  save()
  return missing().length
}

/** A short code that is not used yet, from a name: "Fauzan Hakim" → FZH. */
function codeFor(name, list) {
  const words = name.toUpperCase().replace(/[^A-Z ]/g, '').split(/ +/).filter(Boolean), flat = words.join(''), tries = [words[0]?.length === 1 && words[1] ? words[0] + words[1].slice(0, 3) : '', words.length > 2 ? words.slice(0, 3).map((w) => w[0]).join('') : '', (words[0] ?? 'X').slice(0, 2) + (words[1]?.[0] ?? words[0]?.[2] ?? ''), flat.slice(0, 3)]
  for (const x of tries) if (x.length > 1 && !list.some((y) => y.code === x)) return x
  for (let n = 1; ; n++) if (!list.some((y) => y.code === flat.slice(0, 2) + n)) return flat.slice(0, 2) + n
}
const taken = (list, name) => list.some((x) => x.name.toLowerCase() === name.toLowerCase())
const add = {
  level(level, count, bell, naming = 'huruf') {
    level = level.trim(); if (!level) throw new Error('Tulis nama tingkat, misalnya VII.')
    const have = ofLevel(level).length
    if (naming === 'tanpa' && have + count > 1) throw new Error('Nama tanpa akhiran hanya bisa untuk satu kelas.')
    if (naming === 'huruf' && have + count > 26) throw new Error('Paling banyak 26 kelas per tingkat.')
    for (let i = have; i < have + count; i++) {
      const name = naming === 'tanpa' ? level : naming === 'angka' ? `${level}-${i + 1}` : `${level}-${String.fromCharCode(65 + i)}`
      if (taken(CLASSES, name)) continue
      const like = ofLevel(level)[0], id = db.next.id++
      const copy = like ? db.lessons.filter((l) => l.classes.length === 1 && l.classes[0] === like.id) : []
      CLASSES.push({ id, name, level, bell, teacher: null, site: like?.site ?? SITES[0]?.id ?? null })
      for (const l of copy) db.lessons.push({ ...structuredClone(l), id: db.next.lesson++, classes: [id], teachers: [], fixed: [] })
    }
    save()
  },
  subject(name, teaching = 'teacher') { name = name.trim(); if (!name) throw new Error('Nama wajib diisi.'); if (taken(SUBJECTS, name)) throw new Error('Nama sudah dipakai.'); const x = { id: db.next.id++, name, code: codeFor(name, SUBJECTS), hue: HUES[SUBJECTS.length % HUES.length], rooms: [], teaching }; SUBJECTS.push(x); save(); return x },
  teacher(name) { name = name.trim(); if (!name) throw new Error('Nama wajib diisi.'); if (taken(TEACHERS, name)) throw new Error(`Nama sudah dipakai: ${name}.`); const x = { id: db.next.id++, name, code: codeFor(name, TEACHERS), no: [], load: null, subjects: [] }; TEACHERS.push(x); save(); return x },
  room(name, capacity = 1) { name = name.trim(); if (!name) throw new Error('Nama wajib diisi.'); if (taken(ROOMS, name)) throw new Error('Nama sudah dipakai.'); const x = { id: db.next.id++, name, capacity: Math.max(1, Math.min(20, Number(capacity) || 1)), site: SITES[0]?.id ?? null }; ROOMS.push(x); save(); return x },
  site(name) { name = name.trim(); if (!name) throw new Error('Nama wajib diisi.'); if (taken(SITES, name)) throw new Error('Nama sudah dipakai.'); const x = { id: db.next.id++, name }; SITES.push(x); save(); return x },
}
/** Turns sites on: two of them, with everything at the first. A school with one site never sees them. */
function useSites() {
  if (SITES.length) return
  add.site('Lokasi 1'); add.site('Lokasi 2')
  for (const x of [...CLASSES, ...ROOMS]) x.site = SITES[0].id
  save()
}
const listOf = (kind) => ({ subject: SUBJECTS, teacher: TEACHERS, class: CLASSES, room: ROOMS, site: SITES })[kind]
function rename(kind, id, name) {
  name = String(name ?? '').trim(); if (!name) throw new Error('Nama wajib diisi.')
  const list = listOf(kind), item = find(list, id)
  if (!item) throw new Error('Data tidak ditemukan.')
  if (list.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new Error('Nama sudah dipakai.')
  item.name = name; save(); return item
}
const uses = (kind, id) => db.lessons.filter((l) => kind === 'subject' ? l.subject === id : kind === 'class' ? l.classes.includes(id) : kind === 'teacher' ? l.teachers.includes(id) : kind === 'room' && l.rooms.includes(id)).length
function drop(kind, id) {
  if (kind === 'site') {
    const c = CLASSES.filter((x) => x.site === id).length, r = ROOMS.filter((x) => x.site === id).length
    if (c || r) throw new Error(`${site(id).name} masih dipakai ${[c && `${c} kelas`, r && `${r} ruang`].filter(Boolean).join(' dan ')}.`)
    SITES.splice(SITES.findIndex((x) => x.id === id), 1)
    if (SITES.length < 2) { SITES.splice(0); for (const x of [...CLASSES, ...ROOMS]) x.site = null }
  } else if (kind === 'class') {
    for (const l of [...db.lessons]) if (l.classes.includes(id)) { l.classes = l.classes.filter((x) => x !== id); if (!l.classes.length) db.lessons.splice(db.lessons.indexOf(l), 1) }
    CLASSES.splice(CLASSES.findIndex((x) => x.id === id), 1)
  } else if (kind === 'subject') {
    for (const l of [...db.lessons]) if (l.subject === id) db.lessons.splice(db.lessons.indexOf(l), 1)
    SUBJECTS.splice(SUBJECTS.findIndex((x) => x.id === id), 1)
    for (const t of TEACHERS) t.subjects = t.subjects.filter((x) => x !== id)
  } else {
    const n = uses(kind, id)
    if (n) throw new Error(`${(kind === 'teacher' ? teacher(id) : room(id)).name} masih dipakai di ${n} pelajaran.`)
    if (kind === 'teacher') { TEACHERS.splice(TEACHERS.findIndex((x) => x.id === id), 1); for (const c of CLASSES) if (c.teacher === id) c.teacher = null }
    if (kind === 'room') { ROOMS.splice(ROOMS.findIndex((x) => x.id === id), 1); for (const s of SUBJECTS) s.rooms = s.rooms.filter((x) => x !== id) }
  }
  save()
}

/** Parses pasted teacher lines: one per line; subjects after tab or " - ", comma-separated. */
function parseTeachers(text) {
  const seen = new Set(), out = []
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue
    const tab = line.indexOf('\t'), dash = tab < 0 ? line.indexOf(' - ') : -1, cut = tab >= 0 ? tab : dash
    const name = (cut >= 0 ? line.slice(0, cut) : line).trim(), rest = cut >= 0 ? line.slice(cut + (tab >= 0 ? 1 : 3)) : ''
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    const subjects = [], unknown = []
    for (const token of rest.split(',').map((x) => x.trim()).filter(Boolean)) {
      const low = token.toLowerCase(), s = SUBJECTS.find((x) => x.name.toLowerCase() === low || x.code.toLowerCase() === low)
      if (s) { if (!subjects.includes(s.id)) subjects.push(s.id) } else unknown.push(token)
    }
    out.push({ name, subjects, unknown, exists: taken(TEACHERS, name) })
  }
  return out
}
function saveTeachers(rows) {
  for (const row of rows) {
    const existing = TEACHERS.find((t) => t.name.toLowerCase() === row.name.toLowerCase())
    if (existing) { for (const sid of row.subjects) if (!existing.subjects.includes(sid)) existing.subjects.push(sid) }
    else TEACHERS.push({ id: db.next.id++, name: row.name, code: codeFor(row.name, TEACHERS), no: [], load: null, subjects: [...new Set(row.subjects)] })
  }
  save()
}

/** A teacher's name for a small card: the first name with its title, and only as much more as tells teachers apart. */
function short(id) {
  const forms = (t) => {
    const words = t.name.trim().split(/\s+/), n = words.length > 1 && /^(pak|bu|ibu|bapak|ustadz|ustadzah|(ust|ustz|kh|dr|drs|ir|hj|h)\.?)$/i.test(words[0]) ? 2 : 1, first = words.slice(0, n).join(' '), next = words[n]
    return [first, ...(next ? [`${first} ${next[0]}.`, `${first} ${next}`] : []), `${first} ${t.code}`]
  }
  const own = forms(teacher(id)), others = TEACHERS.filter((t) => t.id !== id).map(forms)
  return own.find((name, i) => !others.some((o) => o[0] === own[0] && (i === 0 || o.includes(name)))) ?? own.at(-1)
}
/** Who teaches a subject. An activity keeps no teacher; a subject of class teachers goes to them where they are chosen. */
function setTeaching(id, teaching) {
  const s = subject(id); if (s.teaching === teaching) return
  s.teaching = teaching
  for (const l of db.lessons) if (l.subject === id) {
    if (teaching === 'none') l.teachers = []
    if (teaching === 'class_teacher' && l.classes.length === 1) l.teachers = [klass(l.classes[0]).teacher].filter(Boolean)
  }
  save()
}
/** The lessons that the old class teacher had follow the new one. */
function setClassTeacher(classId, teacherId) {
  const c = klass(classId), old = c.teacher
  c.teacher = teacherId || null
  if (old) for (const l of db.lessons) if (l.classes.length === 1 && l.classes[0] === classId && subject(l.subject).teaching === 'class_teacher' && l.teachers.includes(old)) l.teachers = l.teachers.flatMap((id) => id === old ? c.teacher ?? [] : id)
  save()
}
/** Replaces a teacher in all lessons, or only lessons of chosen classes; keeps draft placements untouched. */
function replaceTeacher(from, to, classIds) {
  const target = teacher(to); if (!target) throw new Error('Guru pengganti tidak ditemukan.')
  const list = db.lessons.filter((l) => l.teachers.includes(from) && (!classIds || l.classes.some((c) => classIds.includes(c))))
  const active = find(db.drafts, db.current) ?? db.drafts[0], clash = () => conflicts(active?.places ?? {}), name = (x) => x.rule + [x.key, x.by].sort(), before = new Set(clash().map(name))
  for (const l of list) {
    l.teachers = [...new Set(l.teachers.map((id) => id === from ? to : id))]
    if (subject(l.subject).teaching === 'teacher' && !target.subjects.includes(l.subject)) target.subjects.push(l.subject)
  }
  for (const c of CLASSES) if (c.teacher === from && (!classIds || classIds.includes(c.id))) c.teacher = to
  save()
  return { lessons: list.length, conflicts: clash().filter((x) => !before.has(name(x))) }
}

function status(places) {
  const total = blocks().length, placedCount = placed(places).length, unplaced = total - placedCount
  const noTeacher = missing().length, conflictCount = conflicts(places).length
  const complete = unplaced === 0 && noTeacher === 0 && conflictCount === 0
  const parts = []
  if (unplaced) parts.push(`${unplaced} pelajaran belum mendapat tempat`)
  if (noTeacher) parts.push(`${noTeacher} pelajaran belum punya guru`)
  if (conflictCount) parts.push(`${conflictCount} bentrok`)
  return { placed: placedCount, total, noTeacher, conflicts: conflictCount, complete, text: complete ? 'Jadwal lengkap' : parts.join(', ') }
}

function recap(places) {
  const list = placed(places)
  return TEACHERS.map((t) => {
    const own = list.filter((b) => b.lesson.teachers.includes(t.id))
    const days = Array.from({ length: 7 }, (_, i) => own.filter((b) => b.day === i + 1).reduce((n, b) => n + b.length, 0))
    const bothDays = Array.from({ length: 7 }, (_, i) => new Set(own.filter((b) => b.day === i + 1).map((b) => klass(b.lesson.classes[0]).bell)).size > 1 ? 1 : 0).reduce((a, b) => a + b, 0)
    return { bothSites: siteDays(list, t.id), id: t.id, name: t.name, days, total: days.reduce((a, b) => a + b, 0), load: loadOf(t.id), idle: idleOf(own, false), bothDays }
  })
}

/** The state of each step of the guided page: what is there, and what is missing. */
function steps() {
  const { errors } = checkData(), over = levels().filter((x) => ofLevel(x).some((c) => classHours(c.id) > classRoom(c.id))), none = SUBJECTS.filter((s) => s.teaching !== 'none' && taught(s.id) && (s.teaching === 'class_teacher' ? db.lessons.some((l) => l.subject === s.id && !klass(l.classes[0]).teacher) : !TEACHERS.some((t) => t.subjects.includes(s.id)))), left = missing().length
  const week = [...new Set(BELLS.map((b) => Object.values(b.days).flat().filter((x) => x.n).length))]
  return [
    { id: 'jam', label: 'Jam belajar', note: `${week.join(' / ')} jam seminggu`, state: CLASSES.length ? 'done' : 'todo' },
    { id: 'kelas', label: 'Kelas', note: CLASSES.length ? `${CLASSES.length} kelas` : 'Belum ada', state: CLASSES.length ? 'done' : 'todo' },
    { id: 'mapel', label: 'Mapel', note: over.length ? `${over.join(', ')} kelebihan jam` : db.lessons.length ? `${SUBJECTS.length} mapel` : 'Belum ada', state: over.length ? 'bad' : db.lessons.length && CLASSES.every((c) => classHours(c.id)) ? 'done' : 'todo' },
    { id: 'guru', label: 'Guru', note: none.length && TEACHERS.length ? `${none.length} mapel tanpa guru` : TEACHERS.length ? `${TEACHERS.length} guru` : 'Belum ada', state: !TEACHERS.length || none.length ? 'todo' : 'done' },
    { id: 'tugas', label: 'Pembagian tugas', note: left ? `${left} belum dibagi` : errors.some((e) => e.teacher) ? 'Cek jam guru' : db.lessons.length ? 'Semua sudah dibagi' : 'Belum ada', state: errors.some((e) => e.teacher) ? 'bad' : left || !db.lessons.length ? 'todo' : 'done' },
    { id: 'buat', label: 'Buat jadwal', note: db.drafts.length ? `${db.drafts.length} jadwal` : 'Belum ada', state: db.drafts.length ? 'done' : 'todo' },
  ]
}

/** Why a block has no place: every place counted once, by its first reason. */
function why(places, block) {
  const list = placed(places), counts = {}, moves = []; let total = 0
  for (let day = 1; day < 8; day++) for (const { n } of periods(bellOf(block.lesson.classes[0]), day)) {
    if (!spot(block, day, n)) continue
    total++
    const { refused } = tryPlace(list, block, day, n)
    if (!refused.length) { counts['masih kosong'] = (counts['masih kosong'] ?? 0) + 1; continue }
    const r = refused[0], t = names(block.lesson.teachers.map(teacher))
    const text = { H1: `karena ${names(block.lesson.classes.map(klass))} sudah terisi`, H2: `karena ${t} sudah mengajar`, H4: `karena ${t} tidak bisa`, H7: 'karena sudah ada pada hari itu', H9: `karena ${t} perlu waktu pindah lokasi`, H3: 'karena ruang sudah dipakai', H8: 'karena waktu sudah ditetapkan' }[r.rule]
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
  const pinned = new Set()
  for (const b of mine) delete places[b.key]
  // Fixed blocks go in first and never move.
  for (const b of mine) {
    const fix = fixedOf(b); if (!fix) continue
    pinned.add(b.key)
    const o = tryPlace(placed(places), b, fix.day, fix.period)
    places[b.key] = { day: fix.day, period: fix.period, room: o.room, length: b.length, locked: true }
  }
  const movable = mine.filter((b) => !pinned.has(b.key))
  const spots = (b) => { const out = []; for (let day = 1; day < 8; day++) for (const { n } of periods(bellOf(b.lesson.classes[0]), day)) if (!refusals([], b, day, n, null).length) out.push([day, n]); return out }
  const choice = new Map(movable.map((b) => [b.key, spots(b)])), effort = {}
  let queue = [...movable].sort((a, b) => choice.get(b.key).length / b.length - choice.get(a.key).length / a.length), best = { left: Infinity }, still = 0
  const cost = () => { const q = quality(places); return q.classes * 5 + q.teachers + q.moves }
  const put = (b, day, period, r) => { places[b.key] = { day, period, room: r, length: b.length, locked: false } }
  const keep = () => { const left = mine.filter((b) => !places[b.key]).length, c = cost(); if (left < best.left || (left === best.left && c < best.cost)) { best = { left, cost: c, places: structuredClone(places) }; still = 0; return true } return false }
  const state = { total: mine.length, placed: 0, cost: 0, done: false, get places() { return best.places ?? places } }
  if (!movable.length) { keep(); state.placed = state.total - best.left; state.cost = best.cost; state.done = true; return state }
  state.step = () => {
    still++
    if (queue.length) {
      const b = queue.pop(), list = placed(places), options = choice.get(b.key).map(([day, n]) => ({ day, n, ...tryPlace(list, b, day, n) })).sort(() => Math.random() - 0.5)
      const free = options.filter((o) => !o.refused.length).sort((x, y) => x.n - y.n)[0]
      if (free) put(b, free.day, free.n, free.room)
      else {
        effort[b.key] = (effort[b.key] ?? 1) + 1
        const weigh = (o) => o.refused.reduce((n, r) => n + (r.by && !places[r.by]?.locked && !pinned.has(r.by) && movable.some((m) => m.key === r.by) ? effort[r.by] ?? 1 : Infinity), 0)
        const o = options.sort((x, y) => weigh(x) - weigh(y))[0]
        if (o && weigh(o) < Infinity && effort[b.key] % 8) { for (const r of o.refused) if (places[r.by]) { delete places[r.by]; queue.push(movable.find((m) => m.key === r.by)) } put(b, o.day, o.n, o.room) } else queue.unshift(b)
      }
      if (still > 600) { for (const k of movable) delete places[k.key]; Object.assign(places, structuredClone(best.places)); queue = [] }
      keep()
    } else {
      const b = movable[Math.floor(Math.random() * movable.length)], old = places[b.key]
      if (old && choice.get(b.key).length) {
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
  const all = blocks(), a = all.find((b) => b.key === key)
  if (fixedOf(a)) return null
  const ways = tryPlace(placed(places), a, day, period).refused
  const by = new Set(ways.map((r) => r.by)); if (by.size !== 1 || by.has(undefined)) return null
  const other = all.find((b) => b.key === [...by][0]); if (places[other.key].locked || fixedOf(other)) return null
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
  if (!gone.length || gone.some((k) => !k || places[k].locked || fixedOf(blocks().find((b) => b.key === k)))) return null
  for (const k of gone) delete next[k]
  const { refused, room } = tryPlace(placed(next), block, day, period); if (refused.length) return null
  next[key] = { day, period, room, length: block.length, locked: false }
  return { places: next, gone }
}

window.S = {
  db, save, DAYS, BELLS, CLASSES, SITES, useSites, site, sitesOf, ROOMS, SUBJECTS, TEACHERS, ring, levels, ofLevel, lessonsOf, splitOf, setSplitFor, split, setSplit, setFixed, setTeaching, setClassTeacher, parseSplit, splitOptions, taught, share, add, rename, uses, drop, parseTeachers, saveTeachers, replaceTeacher, short, missing, loadOf, status, recap, steps, codeFor,
  reset() { localStorage.removeItem(KEY); location.reload() },
  /** Starts again: an empty school, or the sample. */
  begin(empty) { localStorage.setItem(KEY, JSON.stringify(empty ? blank() : seed())); location.href = 'app-susun.html' },
  role: 'admin',
  find, clock, subject, teacher, klass, room, names, bellOf, periods, blocks, spot, meet, placed, refusals, tryPlace, exchange, replace, conflicts, quality, checkData, why, solver,
  hoursOf, classHours, classRoom, teacherHours, teacherFree,
  draft: () => find(db.drafts, db.current) ?? db.drafts[0] ?? { id: 0, name: 'Belum ada jadwal', status: 'none', places: {} },
  addDraft(name, places) { const d = { id: db.next.draft++, name, status: 'draft', places }; db.drafts.unshift(d); db.current = d.id; save(); return d },
  /** SPEC 7. `mode` is "each" (a lesson per class) or "together" (one lesson for all of them). */
  saveLesson(id, input, mode) {
    if (!input.subject) throw new Error('Pilih mapel.')
    if (!input.classes.length) throw new Error('Pilih paling sedikit satu kelas.')
    const parts = parseSplit(input.blocks)
    if (mode === 'together' && new Set(input.classes.map((c) => klass(c).bell)).size > 1) throw new Error('Kelas gabungan harus memakai pola jam yang sama.')
    const prev = id ? find(db.lessons, id) : null
    const data = { ...input, blocks: parts, allRooms: Boolean(input.allRooms ?? prev?.allRooms), fixed: input.fixed ?? prev?.fixed ?? [] }
    if (id) Object.assign(prev, data)
    else for (const classes of mode === 'together' ? [input.classes] : input.classes.map((c) => [c])) db.lessons.push({ id: db.next.lesson++, ...data, classes })
    save()
  },
  deleteLesson(id) { db.lessons.splice(db.lessons.findIndex((l) => l.id === id), 1); save() },
}
})()
