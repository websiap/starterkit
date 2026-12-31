// Reading and writing the school's data with SQL. Runs only in the Durable Object. The changes themselves are in server.ts.
import { getSetting } from '@/features/settings/read'
import { putSetting } from '@/features/settings/server'
import { LIMITS, type Draft, type DraftInfo, type FullClass, type FullLesson, type Part, type PublicLink, type State } from './contract'
import { TOO_MANY_DRAFTS, codeFor, lessonsOf } from './data'
import { publicOf } from './publish'
import type { FixedTime, OwnerKind, Placement, Priority, SchoolRule } from './rules'

/** A change that the rules refuse, with the message for the person. */
export class Refusal extends Error {}
export const refuse = (message: string): never => { throw new Refusal(message) }

type Row = Record<string, SqlStorageValue>

// Reading.

/** Records in use now, and those out of use that lessons of this term still need. */
function visible<T extends { id: number; active: number }>(rows: T[], lessons: () => FullLesson[], idsOf: (lesson: FullLesson) => number[]): Omit<T, 'active'>[] {
  const needed = rows.every(({ active }) => active) ? null : new Set(lessons().flatMap(idsOf))
  return rows.filter(({ id, active }) => active || needed!.has(id)).map(({ active: _, ...row }) => row)
}

const grouped = (sql: SqlStorage, query: string, ...params: SqlStorageValue[]) => {
  const map = new Map<number, number[]>()
  for (const { a, b } of sql.exec<{ a: number; b: number }>(query, ...params)) { const list = map.get(a); if (list) list.push(b); else map.set(a, [b]) }
  return map
}

/** The lessons of a term from their tables. */
export function lessonsInTables(sql: SqlStorage, term: number | null): FullLesson[] {
  const link = (kind: string) => grouped(sql, `SELECT lesson_id AS a, ${kind}_id AS b FROM jadwal_lesson_${kind === 'class' ? 'classes' : `${kind}s`} JOIN jadwal_lessons ON jadwal_lessons.id = lesson_id WHERE term_id = ?`, term)
  const teachers = link('teacher'), classes = link('class'), rooms = link('room')
  return sql.exec<{ id: number; subject: number; blocks: string; across: number; allRooms: number; fixed: string; note: string }>('SELECT id, subject_id AS subject, blocks, across_break AS across, all_rooms AS allRooms, fixed, note FROM jadwal_lessons WHERE term_id = ? ORDER BY id', term).toArray()
    .map(({ id, subject, blocks, across, allRooms, fixed, note }) => ({ id, subject, note, blocks: JSON.parse(blocks), fixed: JSON.parse(fixed), acrossBreak: across === 1, allRooms: allRooms === 1, teachers: teachers.get(id) ?? [], classes: classes.get(id) ?? [], rooms: rooms.get(id) ?? [] }))
}
/** The same from the row of the term, where `Data.store` puts them. */
export function readLessons(sql: SqlStorage, term: number | null): FullLesson[] {
  const kept = sql.exec<{ lessons: string | null }>('SELECT lessons FROM jadwal_terms WHERE id = ?', term).toArray()[0]?.lessons
  return kept ? JSON.parse(kept) : lessonsInTables(sql, term)
}

const parts: { [P in Part]: (sql: SqlStorage, term: number | null, lessons: () => FullLesson[]) => State[P] } = {
  terms: sql => sql.exec<{ id: number; name: string; active: number }>('SELECT id, name, active FROM jadwal_terms ORDER BY id').toArray().map(row => ({ ...row, active: row.active === 1 })),
  about: sql => ({ school: getSetting(sql, 'jadwal.school'), city: getSetting(sql, 'jadwal.city'), firstDay: Number(getSetting(sql, 'jadwal.firstDay')), load: getSetting(sql, 'jadwal.load'), sample: getSetting(sql, 'jadwal.sample'), priorities: { classGaps: getSetting(sql, 'jadwal.classGaps') as Priority, teacherGaps: getSetting(sql, 'jadwal.teacherGaps') as Priority, spread: getSetting(sql, 'jadwal.spread') as Priority, even: getSetting(sql, 'jadwal.even') as Priority } }),
  travel: sql => getSetting(sql, 'jadwal.travel'),
  sites: sql => sql.exec<{ id: number; name: string }>('SELECT id, name FROM jadwal_sites ORDER BY id').toArray(),
  bells: sql => sql.exec<{ id: number; name: string; days: string }>('SELECT id, name, days FROM jadwal_bells ORDER BY id').toArray().map(({ id, name, days }) => ({ id, name, days: JSON.parse(days) })),
  teachers: (sql, _, lessons) => {
    const subjects = grouped(sql, 'SELECT teacher_id AS a, subject_id AS b FROM jadwal_teacher_subjects')
    return visible(sql.exec<{ id: number; name: string; code: string; maxPerDay: number | null; load: number | null; active: number }>('SELECT id, name, code, max_per_day AS maxPerDay, load, active FROM jadwal_teachers ORDER BY name').toArray(), lessons, lesson => lesson.teachers).map(row => ({ ...row, subjects: subjects.get(row.id) ?? [] }))
  },
  subjects: (sql, _, lessons) => visible(sql.exec<Omit<State['subjects'][number], 'rooms'> & { rooms: string; active: number }>('SELECT id, name, code, color, teaching, rooms, active FROM jadwal_subjects ORDER BY id').toArray(), lessons, lesson => [lesson.subject]).map(row => ({ ...row, rooms: JSON.parse(row.rooms) })),
  rooms: (sql, _, lessons) => visible(sql.exec<State['rooms'][number] & { active: number }>('SELECT id, name, code, capacity, site_id AS site, active FROM jadwal_rooms ORDER BY id').toArray(), lessons, lesson => lesson.rooms),
  classes: (sql, _, lessons) => visible(sql.exec<State['classes'][number] & { active: number }>('SELECT id, name, code, level, bell_id AS bell, room_id AS room, site_id AS site, teacher_id AS teacher, active FROM jadwal_classes ORDER BY id').toArray(), lessons, lesson => lesson.classes),
  times: (sql, term) => sql.exec<{ kind: OwnerKind; id: number; marks: string }>('SELECT owner_kind AS kind, owner_id AS id, marks FROM jadwal_times WHERE term_id = ?', term).toArray().map(row => ({ ...row, marks: JSON.parse(row.marks) })),
  rules: (sql, term) => sql.exec<{ id: number; rule: string }>('SELECT id, rule FROM jadwal_rules WHERE term_id = ? ORDER BY id', term).toArray().map(({ id, rule }) => ({ id, ...JSON.parse(rule) })),
  drafts: (sql, term) => sql.exec<State['drafts'][number]>('SELECT id, name, status, revision, created_at AS createdAt, published_at AS publishedAt FROM jadwal_drafts WHERE term_id = ? ORDER BY id DESC', term).toArray(),
  link: sql => readLink(sql),
  lessons: (_, __, lessons) => lessons(),
}
export const PARTS = Object.keys(parts) as Part[]
export function pick(sql: SqlStorage, term: number | null, names: Part[], known?: FullLesson[]): Partial<State> {
  const lessons = () => known ??= readLessons(sql, term)
  return Object.fromEntries(names.map(name => [name, parts[name](sql, term, lessons)]))
}

export const activeTerm = (sql: SqlStorage) => sql.exec<{ id: number }>('SELECT id FROM jadwal_terms WHERE active = 1').toArray()[0]?.id ?? null
export const termExists = (sql: SqlStorage, id: number) => sql.exec('SELECT id FROM jadwal_terms WHERE id = ?', id).toArray().length > 0

/** The whole state of a term (the active one for null), or null when there is no such term. */
export function readState(sql: SqlStorage, wanted: number | null): State | null {
  if (wanted !== null && !termExists(sql, wanted)) return null
  const term = wanted ?? activeTerm(sql)
  return { term, ...pick(sql, term, PARTS) } as State
}

/** The data of a published timetable; one from before there were rules has none. */
const snapshotOf = (text: string): State => ({ rules: [], ...JSON.parse(text) })

export function readDraft(sql: SqlStorage, id: number): Draft | null {
  const row = sql.exec<{ revision: number; placements: string; snapshot: string | null }>('SELECT revision, placements, snapshot FROM jadwal_drafts WHERE id = ?', id).toArray()[0]
  return row ? { id, revision: row.revision, placements: JSON.parse(row.placements), ...(row.snapshot ? { snapshot: snapshotOf(row.snapshot) } : {}) } : null
}

const readLink = (sql: SqlStorage): PublicLink | null => {
  const row = sql.exec<{ code: string; enabled: number }>('SELECT code, enabled FROM jadwal_link').toArray()[0]
  return row ? { code: row.code, enabled: row.enabled === 1 } : null
}

// What the public link and the members get, kept in memory so that visits read no rows (TC-22). By database, so tests
// never share it.
const shown = new WeakMap<SqlStorage, { link: PublicLink | null; school: string; text: string | null }>()
/** After a change of the published timetable, the active term, or the link. */
export const forgetPublished = (sql: SqlStorage) => { shown.delete(sql) }
/** The link, and the published timetable of the active term as JSON (`Published`), or null. */
export function readPublished(sql: SqlStorage) {
  const kept = shown.get(sql)
  if (kept) return kept
  const row = sql.exec<{ placements: string; snapshot: string; at: string }>("SELECT placements, snapshot, published_at AS at FROM jadwal_drafts WHERE status = 'published' AND term_id = ?", activeTerm(sql)).toArray()[0]
  const timetable = row && publicOf(snapshotOf(row.snapshot), JSON.parse(row.placements), row.at)
  const now = { link: readLink(sql), school: timetable?.school ?? '', text: timetable ? JSON.stringify(timetable) : null }
  shown.set(sql, now)
  return now
}

// Writing.

export const TABLES = { teacher: 'jadwal_teachers', subject: 'jadwal_subjects', room: 'jadwal_rooms', class: 'jadwal_classes' } as const
export type Kind = keyof typeof TABLES
const partOf = (kind: Kind) => (kind === 'class' ? 'classes' : `${kind}s` as const)
const MOST: Record<Kind, [number, string]> = { teacher: [LIMITS.teachers, 'guru'], subject: [LIMITS.subjects, 'mapel'], room: [LIMITS.rooms, 'ruang'], class: [LIMITS.classes, 'kelas'] }

/** How many of these a rule needs; a list of classes or teachers may also be empty, for all of them. */
export const fewest = ({ kind }: Pick<SchoolRule, 'kind'>, list: 'subjects' | 'classes' | 'teachers') => ((list === 'subjects' && (kind === 'apart' || kind === 'next')) || (list === 'classes' && kind === 'together') ? 2 : 1)

/** The data of one term, to change. Each change is one method call; `change` runs it in a transaction. */
export class Data {
  constructor(readonly sql: SqlStorage, readonly term: number, readonly actor: number) {}
  private touched = new Set<Part>()
  touch(...names: Part[]) { for (const name of names) this.touched.add(name) }
  has(...names: Part[]) { return names.some(name => this.touched.has(name)) }
  private get touchedParts() { return [...this.touched] }

  private kept: FullLesson[] | null = null
  /** The lessons of the term, read once and kept in step with every change. Each change makes a new list. */
  get lessons() { return this.kept ??= readLessons(this.sql, this.term) }
  private keep(list: FullLesson[]) { this.kept = list; this.touch('lessons') }
  /** Ends a change: puts the lessons, when they changed, in the row that they are read from. */
  store() { if (this.touched.has('lessons')) this.run('UPDATE jadwal_terms SET lessons = ? WHERE id = ?', JSON.stringify(this.lessons), this.term) }
  read<P extends Part>(...names: P[]) { return pick(this.sql, this.term, names, this.kept ?? undefined) as Pick<State, P> }
  rows<T extends Row>(query: string, ...params: SqlStorageValue[]) { return this.sql.exec<T>(query, ...params).toArray() }
  run(query: string, ...params: SqlStorageValue[]) { this.sql.exec(query, ...params) }

  /** The name of a record in use. A missing one is a stale page, not a mistake of the person. */
  nameOf(kind: Kind | 'bell' | 'site', id: number): string {
    const table = kind === 'bell' ? 'jadwal_bells' : kind === 'site' ? 'jadwal_sites' : TABLES[kind]
    return this.rows<{ name: string }>(`SELECT name FROM ${table} WHERE id = ?`, id)[0]?.name ?? refuse('Data ini sudah dihapus. Muat ulang halaman.')
  }
  exist(kind: Kind | 'bell' | 'site', ids: (number | null)[]) { for (const id of ids) if (id !== null) this.nameOf(kind, id) }

  private codes(kind: Kind) { return this.rows<{ code: string }>(`SELECT code FROM ${TABLES[kind]}`).map(({ code }) => code) }

  /** Adds a record with a code made from its name. One with this name that went out of use comes back instead. */
  add(kind: Kind, name: string, columns: Record<string, SqlStorageValue> = {}, code = ''): number {
    if (!name) refuse('Nama wajib diisi.')
    this.touch(partOf(kind))
    const table = TABLES[kind], old = this.rows<{ id: number; active: number }>(`SELECT id, active FROM ${table} WHERE name = ?`, name)[0]
    if (old?.active) refuse(`Nama sudah dipakai: ${name}.`)
    const [most, word] = MOST[kind]
    if (this.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE active = 1`)[0]!.n >= most) refuse(`Paling banyak ${most} ${word}.`)
    if (old) {
      const set = Object.keys(columns)
      this.run(`UPDATE ${table} SET active = 1${set.map(key => `, ${key} = ?`).join('')} WHERE id = ?`, ...Object.values(columns), old.id)
      return old.id
    }
    const all = { name, code: this.freeCode(kind, code) || codeFor(name, this.codes(kind)), ...columns }
    return this.rows<{ id: number }>(`INSERT INTO ${table} (${Object.keys(all).join(', ')}) VALUES (${Object.keys(all).map(() => '?').join(', ')}) RETURNING id`, ...Object.values(all))[0]!.id
  }
  private freeCode(kind: Kind, code: string, except = 0) {
    if (code && this.rows(`SELECT id FROM ${TABLES[kind]} WHERE code = ? AND id <> ?`, code, except).length) refuse(`Kode sudah dipakai: ${code}.`)
    return code.toUpperCase()
  }

  /** Saves the name, code, and other columns of a record; an empty code is made from the name. */
  save(kind: Kind, id: number, name: string, code: string, columns: Record<string, SqlStorageValue>) {
    this.nameOf(kind, id)
    if (!name) refuse('Nama wajib diisi.')
    this.touch(partOf(kind))
    const table = TABLES[kind]
    if (this.rows(`SELECT id FROM ${table} WHERE name = ? AND id <> ?`, name, id).length) refuse(`Nama sudah dipakai: ${name}.`)
    const all = { name, code: this.freeCode(kind, code, id) || codeFor(name, this.rows<{ code: string }>(`SELECT code FROM ${table} WHERE id <> ?`, id).map(row => row.code)), ...columns }
    this.run(`UPDATE ${table} SET ${Object.keys(all).map(key => `${key} = ?`).join(', ')} WHERE id = ?`, ...Object.values(all), id)
  }

  /** Lessons that use a record, in this term or in the others. */
  uses(kind: Kind, id: number, here = true): number {
    const link = kind === 'subject' ? 'SELECT id AS lesson_id FROM jadwal_lessons WHERE subject_id = ?' : `SELECT lesson_id FROM jadwal_lesson_${kind === 'class' ? 'classes' : `${kind}s`} WHERE ${kind}_id = ?`
    return this.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM jadwal_lessons WHERE id IN (${link}) AND term_id ${here ? '=' : '<>'} ?`, id, this.term)[0]!.n
  }

  /** Deletes a record that this term does not use. When another term uses it, it only goes out of use. */
  drop(kind: Kind, id: number) {
    const name = this.nameOf(kind, id), n = this.uses(kind, id)
    if (n) refuse(`${name} masih dipakai di ${n} pelajaran.`)
    this.touch(partOf(kind), 'times')
    if (kind === 'teacher') { this.run('UPDATE jadwal_classes SET teacher_id = NULL WHERE teacher_id = ?', id); this.touch('classes') }
    if (kind === 'room') {
      this.run('UPDATE jadwal_classes SET room_id = NULL WHERE room_id = ?', id)
      for (const { id: subject, rooms } of this.read('subjects').subjects) if (rooms.includes(id)) this.run('UPDATE jadwal_subjects SET rooms = ? WHERE id = ?', JSON.stringify(rooms.filter(room => room !== id)), subject)
      this.touch('classes', 'subjects')
    }
    if (kind === 'subject') this.touch('teachers')
    const rest = this.uses(kind, id, false)
    this.forgetInRules(kind, other => other === id, rest ? this.term : null)
    if (rest) {
      this.run(`UPDATE ${TABLES[kind]} SET active = 0 WHERE id = ?`, id)
      this.run('DELETE FROM jadwal_times WHERE owner_kind = ? AND owner_id = ? AND term_id = ?', kind, id, this.term)
      if (kind === 'subject') this.run('DELETE FROM jadwal_teacher_subjects WHERE subject_id = ?', id)
    } else {
      this.run('DELETE FROM jadwal_times WHERE owner_kind = ? AND owner_id = ?', kind, id)
      this.run(`DELETE FROM ${TABLES[kind]} WHERE id = ?`, id)
    }
  }

  // Rules of the school.

  /** Takes records out of the rules of a term, or of all for null. A rule that is then about too few of them goes. */
  forgetInRules(kind: Kind, gone: (id: number) => boolean, term: number | null) {
    if (kind === 'room') return
    const list = kind === 'class' ? 'classes' : `${kind}s` as const
    for (const { id, rule: text } of this.rows<{ id: number; rule: string }>('SELECT id, rule FROM jadwal_rules WHERE ? IS NULL OR term_id = ?', term, term)) {
      const rule = JSON.parse(text) as Omit<SchoolRule, 'id'>, left = rule[list].filter(item => !gone(item))
      if (left.length === rule[list].length) continue
      this.touch('rules')
      if (left.length < fewest(rule, list)) this.run('DELETE FROM jadwal_rules WHERE id = ?', id)
      else this.run('UPDATE jadwal_rules SET rule = ? WHERE id = ?', JSON.stringify({ ...rule, [list]: left }), id)
    }
  }

  // Lessons.

  private links(lesson: number, kind: 'teacher' | 'class' | 'room', ids: number[]) {
    const table = `jadwal_lesson_${kind === 'class' ? 'classes' : `${kind}s`}`
    const old = this.rows<{ id: number }>(`SELECT ${kind}_id AS id FROM ${table} WHERE lesson_id = ?`, lesson).map(({ id }) => id)
    for (const id of old) if (!ids.includes(id)) this.run(`DELETE FROM ${table} WHERE lesson_id = ? AND ${kind}_id = ?`, lesson, id)
    for (const id of ids) if (!old.includes(id)) this.run(`INSERT INTO ${table} VALUES (?, ?)`, lesson, id)
  }

  /** Classes in one lesson have the same periods (TC-05). */
  oneBell(classes: number[]) {
    const bells = new Set(classes.map(id => this.rows<{ bell_id: number }>('SELECT bell_id FROM jadwal_classes WHERE id = ?', id)[0]?.bell_id))
    if (bells.size > 1) refuse('Kelas gabungan harus memakai pola jam yang sama.')
  }

  putLesson(lesson: Omit<FullLesson, 'id'> & { id: number | null }): number {
    if (!lesson.classes.length) refuse('Pilih paling sedikit satu kelas.')
    if (!lesson.blocks.length) refuse('Tulis pembagian jamnya, misalnya 2+2+1.')
    this.exist('subject', [lesson.subject]); this.exist('class', lesson.classes); this.exist('teacher', lesson.teachers); this.exist('room', lesson.rooms)
    this.oneBell(lesson.classes)
    const fixed = lesson.fixed.slice(0, lesson.blocks.length), trimmed = fixed.some(Boolean) ? fixed : []
    const values = [lesson.subject, JSON.stringify(lesson.blocks), Number(lesson.acrossBreak), Number(lesson.allRooms && lesson.rooms.length > 1), JSON.stringify(trimmed), lesson.note]
    const rest = this.lessons
    let { id } = lesson
    if (id === null) {
      if (this.lessons.length >= LIMITS.lessons) refuse(`Paling banyak ${LIMITS.lessons} pelajaran.`)
      id = this.rows<{ id: number }>('INSERT INTO jadwal_lessons (term_id, subject_id, blocks, across_break, all_rooms, fixed, note) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id', this.term, ...values)[0]!.id
    } else {
      if (!this.rows(`UPDATE jadwal_lessons SET subject_id = ?, blocks = ?, across_break = ?, all_rooms = ?, fixed = ?, note = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND term_id = ? RETURNING id`, ...values, id, this.term).length) refuse('Pelajaran ini sudah dihapus. Muat ulang halaman.')
    }
    this.links(id, 'class', lesson.classes); this.links(id, 'teacher', lesson.teachers); this.links(id, 'room', lesson.rooms)
    const saved: FullLesson = { ...lesson, id, allRooms: lesson.allRooms && lesson.rooms.length > 1, fixed: trimmed }
    this.keep(lesson.id === null ? [...rest, saved] : rest.map(item => (item.id === id ? saved : item)))
    return id
  }
  newLesson(subject: number, classes: number[], blocks: number[], more: Partial<FullLesson> = {}) {
    const rooms = JSON.parse(this.rows<{ rooms: string }>('SELECT rooms FROM jadwal_subjects WHERE id = ?', subject)[0]?.rooms ?? '[]') as number[]
    return this.putLesson({ id: null, subject, classes, blocks, teachers: [], rooms, acrossBreak: false, allRooms: false, fixed: [], note: '', ...more })
  }
  removeLesson(id: number) { this.keep(this.lessons.filter(lesson => lesson.id !== id)); this.run('DELETE FROM jadwal_lessons WHERE id = ? AND term_id = ?', id, this.term) }

  /** Takes a class out of a lesson; a lesson without classes goes. */
  private leave(lesson: FullLesson, classId: number) {
    const classes = lesson.classes.filter(id => id !== classId)
    if (classes.length) this.putLesson({ ...lesson, classes }); else this.removeLesson(lesson.id)
  }

  /** Gives each class this split of a subject. Teachers, rooms, and fixed times of blocks that remain stay; no blocks takes the subject away. */
  setHours(subject: number, classes: number[], blocks: number[]) {
    this.exist('subject', [subject]); this.exist('class', classes)
    for (const id of classes) {
      const [first, ...more] = lessonsOf(this.lessons, subject, id)
      for (const lesson of blocks.length ? more : first ? [first, ...more] : []) this.leave(lesson, id)
      if (!blocks.length) continue
      if (first) this.putLesson({ ...first, blocks }); else this.newLesson(subject, [id], blocks)
    }
    this.touch('lessons')
  }

  /** Gives a subject these fixed times in the chosen classes and in no others; `together` makes one lesson of them. */
  setFixed(subject: number, classes: number[], times: (FixedTime | null)[], together: boolean) {
    const own = () => this.lessons.filter(lesson => lesson.subject === subject)
    const longer = (blocks: number[]) => [...blocks, ...Array<number>(Math.max(0, times.length - blocks.length)).fill(1)]
    const wanted = times.some(Boolean)
    if (wanted && !classes.length) refuse('Pilih paling sedikit satu kelas.')
    this.exist('class', classes)
    if (wanted && together) {
      this.oneBell(classes)
      const [first, ...more] = own().filter(lesson => lesson.classes.some(id => classes.includes(id)))
      if (first) {
        const all = [first, ...more]
        for (const lesson of more) { const rest = lesson.classes.filter(id => !classes.includes(id)); if (rest.length) this.putLesson({ ...lesson, classes: rest }); else this.removeLesson(lesson.id) }
        this.putLesson({ ...first, classes: [...new Set([...first.classes, ...classes])], teachers: [...new Set(all.flatMap(lesson => lesson.teachers))], rooms: [...new Set(all.flatMap(lesson => lesson.rooms))], blocks: longer(first.blocks), fixed: times })
      } else this.newLesson(subject, classes, longer([]), { fixed: times })
    } else if (wanted) for (const id of classes) {
      const lesson = lessonsOf(own(), subject, id)[0]
      if (lesson) this.putLesson({ ...lesson, blocks: longer(lesson.blocks), fixed: times }); else this.newLesson(subject, [id], longer([]), { fixed: times })
    }
    for (const lesson of own()) if (lesson.fixed.some(Boolean) && !(wanted && lesson.classes.some(id => classes.includes(id)))) this.putLesson({ ...lesson, fixed: [] })
  }

  /** Gives a lesson without a teacher this one. */
  give(lesson: number, teacher: number) {
    this.run('INSERT INTO jadwal_lesson_teachers VALUES (?, ?)', lesson, teacher)
    this.keep(this.lessons.map(item => (item.id === lesson ? { ...item, teachers: [teacher] } : item)))
  }

  setTeacherSubjects(teacher: number, subjects: number[]) {
    this.exist('subject', subjects)
    this.touch('teachers')
    this.run('DELETE FROM jadwal_teacher_subjects WHERE teacher_id = ? AND subject_id NOT IN (SELECT value FROM json_each(?))', teacher, JSON.stringify(subjects))
    for (const subject of subjects) this.run('INSERT OR IGNORE INTO jadwal_teacher_subjects VALUES (?, ?)', teacher, subject)
  }

  /** Changes the pattern of classes, all of a combined lesson or none. */
  setBell(classes: FullClass[], bell: number) {
    this.exist('bell', [bell])
    for (const { id } of classes) this.run('UPDATE jadwal_classes SET bell_id = ? WHERE id = ?', bell, id)
    const changed = new Set(classes.map(({ id }) => id))
    for (const lesson of this.lessons) if (lesson.classes.some(id => changed.has(id))) this.oneBell(lesson.classes)
    this.touch('classes')
  }

  // Drafts.

  /** The name of a class or subject that may be deleted: one that the published timetable does not have. */
  unpublished(kind: 'class' | 'subject', id: number) {
    const name = this.nameOf(kind, id), row = this.rows<{ snapshot: string }>("SELECT snapshot FROM jadwal_drafts WHERE term_id = ? AND status = 'published'", this.term)[0]
    if (row && (JSON.parse(row.snapshot) as State).lessons.some(lesson => (kind === 'class' ? lesson.classes.includes(id) : lesson.subject === id))) refuse(`${name} masih ada di jadwal yang terbit. Kosongkan jamnya dan terbitkan jadwal baru dulu, baru ${name} bisa dihapus.`)
  }
  draft(id: number) { return this.rows<{ name: string; status: DraftInfo['status']; revision: number; placements: string }>('SELECT name, status, revision, placements FROM jadwal_drafts WHERE id = ? AND term_id = ?', id, this.term)[0] ?? refuse('Draf ini sudah dihapus. Muat ulang halaman.') }
  addDraft(name: string, placements: Placement[] | string): number {
    if (this.rows<{ n: number }>("SELECT COUNT(*) AS n FROM jadwal_drafts WHERE term_id = ? AND status = 'draft'", this.term)[0]!.n >= LIMITS.drafts) refuse(TOO_MANY_DRAFTS)
    this.touch('drafts')
    return this.rows<{ id: number }>('INSERT INTO jadwal_drafts (term_id, name, placements) VALUES (?, ?, ?) RETURNING id', this.term, name, typeof placements === 'string' ? placements : JSON.stringify(placements))[0]!.id
  }

  setting(key: string, value: unknown) { putSetting(this.sql, key, value, this.actor); this.touch(key === 'jadwal.travel' ? 'travel' : 'about') }

  /** The changed parts, to answer. */
  answer(): Partial<State> { return pick(this.sql, this.term, this.touchedParts, this.kept ?? undefined) }

  /** Empties the school: everything but the terms and the settings. */
  empty() {
    for (const table of ['drafts', 'times', 'rules', 'lessons', 'classes', 'teachers', 'subjects', 'rooms', 'sites', 'bells']) this.run(`DELETE FROM jadwal_${table}`)
    this.run('UPDATE jadwal_terms SET lessons = NULL')
    this.kept = []
    this.setting('jadwal.sample', false)
    this.touch(...PARTS)
  }
}
