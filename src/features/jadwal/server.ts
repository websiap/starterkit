// The changes to the school's data and their rules. Runs only in the Durable Object. `change` runs one change in a
// transaction and answers the parts of the state it touched, so the page is up to date without asking again.
import { NEW_BELL, daysOf } from './bells'
import { LIMITS, type Answer, type Change, type Input, type Results } from './contract'
import { statusOf } from './check'
import { STALE_DATA, STALE_DRAFT, missing, same, share } from './data'
import { importRows } from './import'
import { freeze, newCode } from './publish'
import { DAY_NAMES, compile, conflicts, open, placementsOf, type BellEntry, type Placement } from './rules'
import { fillSample } from './sample'
import { Data, Refusal, TABLES, activeTerm, fewest, forgetPublished, readState, refuse, termExists, type Kind } from './store'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/** The entries of each day in time order, or a message for the first one that is wrong (TC-02). */
export function checkDays(days: Record<number, BellEntry[]>): Record<number, BellEntry[]> {
  const sorted: Record<number, BellEntry[]> = {}
  for (let day = 1; day <= 7; day++) {
    const list = [...days[day] ?? []].sort((a, b) => a.start - b.start || a.end - b.end)
    let period = 0, last = 0
    for (const { start, end, kind, label } of list) {
      if (kind === 'lesson') period++
      const what = kind === 'lesson' ? `Jam ke-${period} hari ${DAY_NAMES[day]}` : `${label || 'Istirahat'} hari ${DAY_NAMES[day]}`
      if (end <= start) refuse(`${what} selesai sebelum mulai.`)
      if (start < last) refuse(`${what} bertabrakan dengan jam sebelumnya.`)
      last = end
    }
    if (list.length) sorted[day] = list
  }
  return sorted
}
export const DEFAULT_BELL = 'Umum'

const changes: { [C in Exclude<Change, 'start'>]: (data: Data, input: Input<C>) => C extends keyof Results ? Results[C] : void } = {
  emptySchool: data => { data.empty(); addDefaultBell(data) },
  loadSample(data, { sample }) {
    // Only what the app itself put there may be replaced.
    const { about } = data.read('about'), used = ['classes', 'teachers', 'subjects', 'rooms', 'lessons', 'drafts'].some(table => data.rows(`SELECT id FROM jadwal_${table} LIMIT 1`).length)
    if (!about.sample && used) refuse('Sekolah ini sudah berisi data. Contoh hanya bisa dimuat di sekolah yang masih kosong.')
    data.empty(); fillSample(data, sample); data.setting('jadwal.sample', true)
  },

  addTerm(data, { name, copyFrom }) {
    if (!name) refuse('Nama wajib diisi.')
    if (data.rows('SELECT id FROM jadwal_terms WHERE name = ?', name).length) refuse('Nama sudah dipakai.')
    if (data.rows('SELECT id FROM jadwal_terms').length >= LIMITS.terms) refuse(`Paling banyak ${LIMITS.terms} semester.`)
    if (copyFrom !== null && !termExists(data.sql, copyFrom)) refuse('Semester yang disalin sudah dihapus. Muat ulang halaman.')
    const { id } = data.rows<{ id: number }>('INSERT INTO jadwal_terms (name) VALUES (?) RETURNING id', name)[0]!
    if (copyFrom !== null) {
      // Only records still in use come along.
      const from = new Data(data.sql, copyFrom, data.actor), to = new Data(data.sql, id, data.actor)
      const { lessons } = from
      const active = (kind: Kind) => new Set(data.rows<{ id: number }>(`SELECT id FROM ${TABLES[kind]} WHERE active = 1`).map(row => row.id))
      const teachers = active('teacher'), classes = active('class'), rooms = active('room'), subjects = active('subject')
      for (const lesson of lessons) {
        const own = { ...lesson, id: null, teachers: lesson.teachers.filter(x => teachers.has(x)), classes: lesson.classes.filter(x => classes.has(x)), rooms: lesson.rooms.filter(x => rooms.has(x)) }
        if (own.classes.length && subjects.has(lesson.subject)) to.putLesson(own)
      }
      to.store()
      data.run('INSERT INTO jadwal_rules (term_id, rule) SELECT ?, rule FROM jadwal_rules WHERE term_id = ? ORDER BY id', id, copyFrom)
      for (const [kind, ids] of [['teacher', teachers], ['class', classes], ['subject', subjects]] as const) to.forgetInRules(kind, item => !ids.has(item), id)
      for (const [kind, ids] of [['teacher', teachers], ['class', classes], ['subject', subjects], ['room', rooms]] as const) {
        data.run('INSERT INTO jadwal_times (term_id, owner_kind, owner_id, marks) SELECT ?, owner_kind, owner_id, marks FROM jadwal_times WHERE term_id = ? AND owner_kind = ? AND owner_id IN (SELECT value FROM json_each(?))', id, copyFrom, kind, JSON.stringify([...ids]))
      }
    }
    data.touch('terms')
    return { id }
  },
  renameTerm(data, { id, name }) {
    if (!name) refuse('Nama wajib diisi.')
    if (data.rows('SELECT id FROM jadwal_terms WHERE name = ? AND id <> ?', name, id).length) refuse('Nama sudah dipakai.')
    data.run('UPDATE jadwal_terms SET name = ? WHERE id = ?', name, id)
    data.touch('terms')
  },
  activateTerm(data, { id }) {
    if (!termExists(data.sql, id)) refuse('Semester ini sudah dihapus. Muat ulang halaman.')
    data.run('UPDATE jadwal_terms SET active = 0 WHERE active = 1')
    data.run('UPDATE jadwal_terms SET active = 1 WHERE id = ?', id)
    data.touch('terms')
  },
  deleteTerm(data, { id, name }) {
    const term = data.rows<{ name: string; active: number }>('SELECT name, active FROM jadwal_terms WHERE id = ?', id)[0]
    if (!term) return
    if (term.active) refuse('Semester aktif tidak bisa dihapus.')
    if (!same(term.name, name)) refuse('Nama yang ditulis tidak sama dengan nama semester.')
    data.run('DELETE FROM jadwal_terms WHERE id = ?', id)
    // Records that only this term still used are not needed any more.
    for (const kind of ['class', 'subject', 'teacher', 'room'] as const) {
      const link = kind === 'subject' ? 'SELECT subject_id FROM jadwal_lessons' : `SELECT ${kind}_id FROM jadwal_lesson_${kind === 'class' ? 'classes' : `${kind}s`}`
      const gone = new Set(data.rows<{ id: number }>(`DELETE FROM ${TABLES[kind]} WHERE active = 0 AND id NOT IN (${link}) RETURNING id`).map(row => row.id))
      if (gone.size) data.forgetInRules(kind, item => gone.has(item), null)
    }
    data.touch('terms')
  },
  setLoad: (data, { load }) => data.setting('jadwal.load', load),

  saveBell(data, { id, name, days }) {
    if (!name) refuse('Nama wajib diisi.')
    const checked = JSON.stringify(checkDays(days))
    if (data.rows('SELECT id FROM jadwal_bells WHERE name = ? AND id <> ?', name, id ?? 0).length) refuse('Nama sudah dipakai.')
    if (id === null) {
      if (data.rows('SELECT id FROM jadwal_bells').length >= LIMITS.bells) refuse(`Paling banyak ${LIMITS.bells} pola jam.`)
      data.run('INSERT INTO jadwal_bells (name, days) VALUES (?, ?)', name, checked)
    } else { data.exist('bell', [id]); data.run(`UPDATE jadwal_bells SET name = ?, days = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, name, checked, id) }
    data.touch('bells')
  },
  deleteBell(data, { id }) {
    const n = data.rows<{ n: number }>('SELECT COUNT(*) AS n FROM jadwal_classes WHERE bell_id = ?', id)[0]!.n
    if (n) refuse(`Pola jam ini masih dipakai ${n} kelas.`)
    if (data.rows('SELECT id FROM jadwal_bells').length < 2) refuse('Paling sedikit harus ada satu pola jam.')
    data.run('DELETE FROM jadwal_bells WHERE id = ?', id)
    data.touch('bells')
  },

  useSites(data) {
    if (data.rows('SELECT id FROM jadwal_sites').length) return
    data.run("INSERT INTO jadwal_sites (name) VALUES ('Lokasi 1'), ('Lokasi 2')")
    data.run('UPDATE jadwal_classes SET site_id = (SELECT MIN(id) FROM jadwal_sites)')
    data.run('UPDATE jadwal_rooms SET site_id = (SELECT MIN(id) FROM jadwal_sites)')
    data.touch('sites', 'classes', 'rooms')
  },
  addSite(data, { name }) {
    if (!name) refuse('Nama wajib diisi.')
    if (data.rows('SELECT id FROM jadwal_sites WHERE name = ?', name).length) refuse('Nama sudah dipakai.')
    if (data.rows('SELECT id FROM jadwal_sites').length >= LIMITS.sites) refuse(`Paling banyak ${LIMITS.sites} lokasi.`)
    data.run('INSERT INTO jadwal_sites (name) VALUES (?)', name)
    data.touch('sites')
  },
  renameSite(data, { id, name }) {
    if (!name) refuse('Nama wajib diisi.')
    if (data.rows('SELECT id FROM jadwal_sites WHERE name = ? AND id <> ?', name, id).length) refuse('Nama sudah dipakai.')
    data.run('UPDATE jadwal_sites SET name = ? WHERE id = ?', name, id)
    data.touch('sites')
  },
  deleteSite(data, { id }) {
    const name = data.nameOf('site', id), count = (table: string) => data.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE site_id = ? AND active = 1`, id)[0]!.n
    const classes = count('jadwal_classes'), rooms = count('jadwal_rooms')
    if (classes || rooms) refuse(`${name} masih dipakai ${[classes && `${classes} kelas`, rooms && `${rooms} ruang`].filter(Boolean).join(' dan ')}.`)
    // The last but one turns sites off again.
    const off = data.rows('SELECT id FROM jadwal_sites').length <= 2
    for (const table of ['jadwal_classes', 'jadwal_rooms']) data.run(`UPDATE ${table} SET site_id = NULL WHERE site_id = ?${off ? ' OR 1' : ''}`, id)
    data.run(`DELETE FROM jadwal_sites WHERE id = ?${off ? ' OR 1' : ''}`, id)
    data.touch('sites', 'classes', 'rooms')
  },
  setTravel: (data, { minutes }) => data.setting('jadwal.travel', minutes),

  addLevel(data, { level, naming, count, bell }) {
    if (!level) refuse('Tulis nama tingkat, misalnya VII.')
    data.exist('bell', [bell])
    const { lessons } = data, { classes, sites } = data.read('classes', 'sites')
    const own = classes.filter(item => same(item.level, level)), model = own[0]
    if (naming === 'none' && own.length + count > 1) refuse('Nama tanpa tambahan hanya bisa untuk satu kelas.')
    if (naming === 'letters' && own.length + count > 26) refuse('Paling banyak 26 kelas per tingkat.')
    const taken = new Set(classes.map(({ name }) => name.toLowerCase()))
    for (let made = 0, n = 0; made < count; n++) {
      const name = naming === 'none' ? level : `${model?.level ?? level}-${naming === 'numbers' ? n + 1 : String.fromCharCode(65 + n)}`
      if (naming === 'letters' && n >= 26) refuse('Paling banyak 26 kelas per tingkat.')
      if (naming !== 'none' && taken.has(name.toLowerCase())) continue
      const id = data.add('class', name, { level: model?.level ?? level, bell_id: model?.bell ?? bell, site_id: model?.site ?? sites[0]?.id ?? null, room_id: null, teacher_id: null })
      made++
      // A class added to a level gets the hours of that level.
      if (model) for (const lesson of lessons) if (lesson.classes.length === 1 && lesson.classes[0] === model.id) data.putLesson({ ...lesson, id: null, classes: [id], teachers: [], fixed: [] })
    }
  },
  saveClass(data, { id, name, code, level, bell, room, site }) {
    data.exist('room', [room]); data.exist('site', [site])
    data.save('class', id, name, code, { level: level || name, room_id: room, site_id: site })
    data.setBell(data.read('classes').classes.filter(item => item.id === id), bell)
  },
  setLevelBell: (data, { level, bell }) => data.setBell(data.read('classes').classes.filter(item => item.level === level), bell),
  setClassTeacher(data, { id, teacher }) {
    data.exist('teacher', [teacher])
    const { lessons } = data, { classes, subjects } = data.read('classes', 'subjects')
    const old = classes.find(item => item.id === id)?.teacher ?? null
    data.run('UPDATE jadwal_classes SET teacher_id = ? WHERE id = ?', teacher, id)
    data.touch('classes')
    // The lessons that the old class teacher had follow the new one.
    if (old) for (const lesson of lessons) if (lesson.classes.length === 1 && lesson.classes[0] === id && lesson.teachers.includes(old) && subjects.find(item => item.id === lesson.subject)?.teaching === 'class_teacher') {
      data.putLesson({ ...lesson, teachers: [...new Set(lesson.teachers.flatMap(item => (item === old ? (teacher ? [teacher] : []) : [item])))] })
    }
  },
  deleteClass(data, { id }) {
    data.unpublished('class', id)
    for (const lesson of data.lessons) if (lesson.classes.includes(id)) { if (lesson.classes.length > 1) data.putLesson({ ...lesson, classes: lesson.classes.filter(item => item !== id) }); else data.removeLesson(lesson.id) }
    data.drop('class', id)
  },

  addSubjects(data, { items }) {
    const { subjects, classes } = data.read('subjects', 'classes')
    items.forEach(({ name, blocks }, i) => {
      if (items.length > 1 && subjects.some(item => same(item.name, name))) return
      const id = data.add('subject', name, { color: (subjects.length + i) % 12 })
      if (blocks.length) for (const item of classes) data.newLesson(id, [item.id], blocks)
    })
  },
  saveSubject(data, { id, name, code, color, teaching, rooms, fixed }) {
    const { lessons } = data, { subjects, classes } = data.read('subjects', 'classes')
    const old = subjects.find(item => item.id === id)
    data.exist('room', rooms)
    data.save('subject', id, name, code, { color, teaching, rooms: JSON.stringify(rooms) })
    const equal = (a: number[], b: number[]) => a.length === b.length && a.every(item => b.includes(item))
    for (const lesson of lessons) if (old && lesson.subject === id) {
      const next = { ...lesson }
      // Lessons follow the subject's rooms, except those that were given rooms of their own.
      if (!lesson.allRooms && equal(lesson.rooms, old.rooms)) next.rooms = rooms
      if (teaching !== old.teaching && teaching === 'none') next.teachers = []
      if (teaching !== old.teaching && teaching === 'class_teacher' && lesson.classes.length === 1) { const own = classes.find(item => item.id === lesson.classes[0])?.teacher; next.teachers = own ? [own] : [] }
      if (!equal(next.rooms, lesson.rooms) || !equal(next.teachers, lesson.teachers)) data.putLesson(next)
    }
    if (fixed) data.setFixed(id, fixed.classes, fixed.times, fixed.together)
  },
  deleteSubject(data, { id }) {
    data.unpublished('subject', id)
    for (const lesson of data.lessons) if (lesson.subject === id) data.removeLesson(lesson.id)
    data.drop('subject', id)
  },
  setHours: (data, { subject, classes, blocks }) => data.setHours(subject, classes, blocks),

  addRoom(data, { name, capacity }) { data.add('room', name, { capacity, site_id: data.read('sites').sites[0]?.id ?? null }) },
  saveRoom(data, { id, name, code, capacity, site }) { data.exist('site', [site]); data.save('room', id, name, code, { capacity, site_id: site }) },
  deleteRoom: (data, { id }) => data.drop('room', id),

  addTeachers(data, { rows }) {
    if (!rows.length) refuse('Tulis paling sedikit satu nama.')
    for (const { name, subjects } of rows) {
      const old = data.read('teachers').teachers.find(item => same(item.name, name))
      const id = old?.id ?? data.add('teacher', name)
      data.setTeacherSubjects(id, [...new Set([...old?.subjects ?? [], ...subjects])])
    }
  },
  saveTeacher(data, { id, name, code, load, maxPerDay, subjects }) {
    data.save('teacher', id, name, code, { load, max_per_day: maxPerDay })
    data.setTeacherSubjects(id, subjects)
  },
  deleteTeacher: (data, { id }) => data.drop('teacher', id),
  replaceTeacher(data, { from, to, name, classes: only }) {
    data.exist('teacher', [from, to])
    if (to === from) refuse('Pilih guru lain sebagai pengganti.')
    if (to === null && !name) refuse('Pilih atau tulis nama guru pengganti.')
    const next = to ?? data.add('teacher', name)
    const { lessons } = data, { subjects, classes, teachers } = data.read('subjects', 'classes', 'teachers')
    const list = lessons.filter(lesson => lesson.teachers.includes(from) && (!only || lesson.classes.some(id => only.includes(id))))
    for (const lesson of list) data.putLesson({ ...lesson, teachers: [...new Set(lesson.teachers.map(id => (id === from ? next : id)))] })
    const taught = list.map(lesson => lesson.subject).filter(id => subjects.find(item => item.id === id)?.teaching === 'teacher')
    data.setTeacherSubjects(next, [...new Set([...teachers.find(item => item.id === next)?.subjects ?? [], ...taught])])
    for (const item of classes) if (item.teacher === from && (!only || only.includes(item.id))) { data.run('UPDATE jadwal_classes SET teacher_id = ? WHERE id = ?', next, item.id); data.touch('classes') }
    return { lessons: list.length }
  },

  saveLesson(data, { together, ...lesson }) {
    if (lesson.id !== null || together || lesson.classes.length < 2) { data.putLesson(lesson); return }
    for (const id of lesson.classes) data.putLesson({ ...lesson, classes: [id] })
  },
  setLessonTeacher(data, { id, teacher }) {
    const lesson = data.lessons.find(item => item.id === id) ?? refuse('Pelajaran ini sudah dihapus. Muat ulang halaman.')
    data.putLesson({ ...lesson, teachers: teacher === null ? [] : [teacher] })
  },
  deleteLesson: (data, { id }) => data.removeLesson(id),
  share(data) {
    const state = readState(data.sql, data.term)!, given = share(state)
    for (const [lesson, teacher] of given) data.give(lesson, teacher)
    return { left: missing(state).length - given.size }
  },

  setTimes(data, { kind, id, marks }) {
    data.exist(kind, [id])
    if (marks.some(({ start, end }) => end <= start)) refuse('Waktu selesai harus setelah waktu mulai.')
    if (marks.length) data.run('INSERT INTO jadwal_times VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET marks = excluded.marks', data.term, kind, id, JSON.stringify(marks))
    else data.run('DELETE FROM jadwal_times WHERE term_id = ? AND owner_kind = ? AND owner_id = ?', data.term, kind, id)
    data.touch('times')
  },
  setPriority: (data, { rule, value }) => data.setting(`jadwal.${rule}`, value),

  /** The rules of SPEC 13. */
  saveRule(data, { id, ...input }) {
    const { kind } = input, patterns = kind === 'patterns'
    const rule = { ...input, subjects: patterns ? [] : input.subjects, classes: patterns ? [] : input.classes, teachers: patterns ? input.teachers : [], edge: kind === 'only' ? input.edge : 'first' as const, n: patterns || kind === 'only' ? input.n : 0 }
    if (!patterns && rule.subjects.length < fewest(rule, 'subjects')) refuse(fewest(rule, 'subjects') > 1 ? 'Pilih paling sedikit dua mapel.' : 'Pilih mapelnya.')
    if (rule.classes.length && rule.classes.length < fewest(rule, 'classes')) refuse('Pilih paling sedikit dua kelas.')
    if (kind === 'only' && !rule.n) refuse('Tulis paling sedikit 1 jam.')
    data.exist('subject', rule.subjects); data.exist('class', rule.classes); data.exist('teacher', rule.teachers)
    const text = JSON.stringify(rule), others = data.rows<{ id: number; rule: string }>('SELECT id, rule FROM jadwal_rules WHERE term_id = ?', data.term).filter(row => row.id !== id)
    if (others.some(row => row.rule === text)) refuse('Aturan ini sudah ada.')
    if (id === null) {
      if (others.length >= LIMITS.rules) refuse(`Paling banyak ${LIMITS.rules} aturan.`)
      data.run('INSERT INTO jadwal_rules (term_id, rule) VALUES (?, ?)', data.term, text)
    } else if (!data.rows('UPDATE jadwal_rules SET rule = ? WHERE id = ? AND term_id = ? RETURNING id', text, id, data.term).length) refuse('Aturan ini sudah dihapus. Muat ulang halaman.')
    data.touch('rules')
  },
  deleteRule(data, { id }) { data.run('DELETE FROM jadwal_rules WHERE id = ? AND term_id = ?', id, data.term); data.touch('rules') },

  addDraft(data, { placements }) {
    // The data can have changed since the page read it: a place that is gone counts as not placed.
    const state = readState(data.sql, data.term)!, kept = placementsOf(open(compile(state), placements))
    const numbers = state.drafts.map(({ name }) => Number(/^Draf (\d+)$/.exec(name)?.[1] ?? 0))
    return { id: data.addDraft(`Draf ${Math.max(0, ...numbers) + 1}`, kept), left: placements.length - kept.length }
  },
  /** The board's save: it starts from a revision, and every placement must point to something (TC-17, TC-18). */
  saveDraft(data, { id, revision, placements }) {
    const draft = data.draft(id)
    if (draft.status !== 'draft') refuse('Jadwal ini sudah terbit, jadi tidak bisa diubah.')
    if (draft.revision !== revision) refuse(STALE_DRAFT)
    const timetable = open(compile(readState(data.sql, data.term)!), placements), kept = placementsOf(timetable)
    const allowed = new Set(kept.map(({ lesson, block, room }) => `${lesson} ${block} ${room}`))
    if (kept.length !== placements.length || placements.some(({ lesson, block, room }) => !allowed.has(`${lesson} ${block} ${room}`))) refuse(STALE_DATA)
    data.run('UPDATE jadwal_drafts SET placements = ?, revision = revision + 1, updated_at = ? WHERE id = ?', JSON.stringify(kept), new Date().toISOString(), id)
    data.touch('drafts')
    return { revision: revision + 1, clashes: conflicts(timetable).length }
  },
  renameDraft(data, { id, name }) {
    data.draft(id)
    if (!name) refuse('Nama wajib diisi.')
    data.run('UPDATE jadwal_drafts SET name = ? WHERE id = ?', name, id)
    data.touch('drafts')
  },
  copyDraft(data, { id }) {
    const { name, status, placements } = data.draft(id), title = `Salinan ${name}`.slice(0, 60)
    if (status === 'draft') return { id: data.addDraft(title, placements), left: 0 }
    // A timetable of long ago: what the data does not have any more is left out, and counted.
    const old: Placement[] = JSON.parse(placements), kept = placementsOf(open(compile(readState(data.sql, data.term)!), old))
    return { id: data.addDraft(title, kept), left: old.length - kept.length }
  },
  deleteDraft(data, { id }) {
    if (data.draft(id).status === 'published') refuse('Jadwal yang terbit tidak bisa dihapus.')
    data.run('DELETE FROM jadwal_drafts WHERE id = ?', id)
    data.touch('drafts')
  },
  /** Freezes a draft as the timetable in effect; the one before it goes to the archive in the same write (TC-20). */
  publishDraft(data, { id, revision, name, left, noTeacher }) {
    const draft = data.draft(id)
    if (!name) refuse('Tulis nama jadwalnya.')
    if (draft.status !== 'draft') refuse('Jadwal ini sudah terbit.')
    if (draft.revision !== revision) refuse(STALE_DRAFT)
    const state = readState(data.sql, data.term)!, timetable = open(compile(state), JSON.parse(draft.placements)), now = statusOf(state, timetable)
    if (now.clashes) refuse(`Masih ada ${now.clashes} bentrok. Selesaikan dulu di papan.`)
    if (now.total - now.placed !== left || now.noTeacher !== noTeacher) refuse(STALE_DATA)
    const at = new Date().toISOString()
    data.run("UPDATE jadwal_drafts SET status = 'archived' WHERE term_id = ? AND status = 'published'", data.term)
    data.run("UPDATE jadwal_drafts SET status = 'published', name = ?, placements = ?, snapshot = ?, revision = revision + 1, updated_at = ?, published_at = ? WHERE id = ?", name, JSON.stringify(placementsOf(timetable)), JSON.stringify(freeze(state)), at, at, id)
    data.run('INSERT OR IGNORE INTO jadwal_link (id, code) VALUES (1, ?)', newCode())
    data.touch('drafts', 'link')
  },
  setLink(data, { enabled }) { data.run('UPDATE jadwal_link SET enabled = ?', Number(enabled)); data.touch('link') },
  /** Another address; the old one stops working. */
  renewLink(data) { data.run('UPDATE jadwal_link SET code = ?', newCode()); data.touch('link') },
  importRows: (data, input) => ({ rows: importRows(data, input) }),
}

function addDefaultBell(data: Data) {
  changes.saveBell(data, { id: null, name: DEFAULT_BELL, days: daysOf(NEW_BELL) })
}

/** Undoes the transaction, and carries what it answers: an import that only looks, say. */
class Undo extends Error { constructor(readonly answer: unknown) { super('undo') } }

/** Runs one change for a term. `error` has the message of a rule that refused it; then nothing changed. */
export function change<C extends Change>(storage: Storage, actor: number, term: number | null, name: C, input: Input<C>): Answer<C> | { error: string } {
  const { sql } = storage
  let shows = false
  try {
    const answer = storage.transactionSync(() => {
      if (name === 'start') return start(sql, actor, input as Input<'start'>) as Answer<C>
      const id = term ?? activeTerm(sql)
      if (id === null || !termExists(sql, id)) return refuse('Semester ini sudah dihapus. Muat ulang halaman.')
      const data = new Data(sql, id, actor)
      const run = changes[name as Exclude<Change, 'start'>] as (data: Data, input: unknown) => unknown
      const result = run(data, input) ?? null
      if (name === 'importRows' && !(input as Input<'importRows'>).commit) throw new Undo({ state: {}, result })
      data.store()
      shows = data.has('terms', 'link')
      return { state: data.answer(), result } as Answer<C>
    })
    if (shows) forgetPublished(sql)
    return answer
  } catch (error) {
    if (error instanceof Undo) return error.answer as Answer<C>
    if (error instanceof Refusal) return { error: error.message }
    throw error
  }
}

/** The first run: names the school and its first term, with one bell pattern or a sample school. */
function start(sql: SqlStorage, actor: number, { school, city, firstDay, term, sample }: Input<'start'>): Answer<'start'> {
  if (activeTerm(sql) !== null) return refuse('Sekolah ini sudah disiapkan. Muat ulang halaman.')
  if (!school) refuse('Tulis nama sekolah.')
  if (!term) refuse('Tulis nama semester, misalnya 2026/2027 Ganjil.')
  const { id } = sql.exec<{ id: number }>('INSERT INTO jadwal_terms (name, active) VALUES (?, 1) RETURNING id', term).one()
  const data = new Data(sql, id, actor)
  data.setting('jadwal.school', school); data.setting('jadwal.city', city); data.setting('jadwal.firstDay', String(firstDay))
  if (sample) { fillSample(data, sample); data.setting('jadwal.sample', true) } else addDefaultBell(data)
  data.store()
  return { state: readState(sql, id)!, result: null }
}
