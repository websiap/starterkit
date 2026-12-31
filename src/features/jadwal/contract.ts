// What the server and the pages share: the school's data as one object, and the changes to it. No React, Hono, or
// database imports.
import type { Bell, BellEntry, Class, FixedTime, Lesson, Mark, OwnerKind, Placement, Priority, Room, School, SchoolRule, Subject, Teacher, Weights } from './rules'

export const LIMITS = { terms: 20, bells: 20, sites: 10, teachers: 200, subjects: 100, rooms: 100, classes: 100, lessons: 1500, entries: 24, blocks: 10, blockLength: 6, load: 60, importRows: 1500, drafts: 30, rules: 30 }

export type Teaching = 'teacher' | 'class_teacher' | 'none'
export type FullBell = Bell & { name: string }
export type FullTeacher = Teacher & { code: string; load: number | null; subjects: number[] }
export type FullSubject = Subject & { code: string; color: number; teaching: Teaching; rooms: number[] }
export type FullRoom = Room & { code: string }
export type FullClass = Class & { code: string; level: string; teacher: number | null }
export type FullLesson = Lesson & { note: string }
export type Term = { id: number; name: string; active: boolean }
/** The soft rules whose weight a school chooses (SPEC 9). */
export type Preference = Exclude<keyof Weights, 'avoid' | 'rules'>
/** A draft without its placements: those are read one draft at a time. */
export type DraftInfo = { id: number; name: string; status: 'draft' | 'published' | 'archived'; revision: number; createdAt: string; publishedAt: string | null }
/** `snapshot` is the data of a published or archived timetable as it was then; a draft has none and follows the data. */
export type Draft = { id: number; revision: number; placements: Placement[]; snapshot?: State }
/** The public address `/j/<code>`, made when a timetable is published for the first time. */
export type PublicLink = { code: string; enabled: boolean }

/** One lesson of the published timetable, for people who only look at it. */
export type Card = { day: number; period: number; length: number; start: number; end: number; subject: number; classes: number[]; teachers: number[]; rooms: number[] }
type Named = { id: number; name: string }
/**
 * The published timetable as the public link and members get it: names and times, and nothing else of the school
 * (SPEC 2). `days` starts with the first day of the school's week.
 */
export type Published = {
  school: string; city: string; term: string; publishedAt: string; days: number[]
  breaks: { bell: number; day: number; start: number; end: number; label: string }[]
  subjects: (Named & { color: number })[]; classes: (Named & { bell: number })[]; teachers: Named[]; rooms: Named[]
  cards: Card[]
}

/** The sample schools to choose from (`sample.ts` has their data), with what each one shows. */
export const SAMPLES = [
  { id: 'sd', name: 'SD', size: '6 kelas, 10 guru', text: 'Guru kelas memegang sebagian besar mapel. Kelas 1–2 pulang lebih awal, dan ada upacara tiap Senin.' },
  { id: 'smp', name: 'SMP pagi dan siang', size: '7 kelas, 14 guru', text: 'Kelas VII masuk siang. Beberapa guru mengajar pagi dan siang, paling banyak 2 hari seminggu.' },
  { id: 'sma', name: 'SMA dengan mapel pilihan', size: '6 kelas, 13 guru', text: 'Lima hari sekolah. Kelas XI dan XII punya mapel pilihan yang berjalan bersamaan.' },
  { id: 'smk', name: 'SMK dua jurusan', size: '6 kelas, 16 guru', text: 'Praktik 6 jam berturut-turut di lab, sebagian dengan dua guru.' },
  { id: 'yayasan', name: 'SMP dan SMA satu yayasan', size: '6 kelas, 14 guru', text: 'Jam pelajaran SMP dan SMA berbeda, dan beberapa guru mengajar di keduanya.' },
  { id: 'pesantren', name: 'Pesantren putra dan putri', size: '6 kelas, 15 guru', text: 'Libur hari Jumat, halaqah tahfiz tiap pagi, dan guru yang pindah antara dua kampus.' },
] as const
export type SampleId = (typeof SAMPLES)[number]['id']

/** Everything the pages show of one term. It is also a `School`, so the rules and the solver take it as it is. */
export type State = Omit<School, 'bells' | 'teachers' | 'subjects' | 'rooms' | 'classes' | 'lessons'> & {
  term: number | null; terms: Term[]
  bells: FullBell[]; teachers: FullTeacher[]; subjects: FullSubject[]; rooms: FullRoom[]; classes: FullClass[]; lessons: FullLesson[]
  drafts: DraftInfo[]; link: PublicLink | null
  about: { school: string; city: string; firstDay: number; load: number; sample: boolean; priorities: Record<Preference, Priority> }
}
export type Part = Exclude<keyof State, 'term'>

// Reading untrusted input. A reader throws on what the pages can never send; what a person can get wrong (an empty or
// taken name) passes, and server.ts answers it with a message.
export class BadInput extends Error {}
type Reader<T> = (value: unknown) => T
const fail = (): never => { throw new BadInput('Data tidak valid.') }
const int = (min: number, max: number): Reader<number> => value => (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fail())
const id = int(1, Number.MAX_SAFE_INTEGER)
const text = (max: number): Reader<string> => value => (typeof value === 'string' && value.trim().length <= max ? value.trim().replace(/\s+/g, ' ') : fail())
const bool: Reader<boolean> = value => (typeof value === 'boolean' ? value : fail())
const one = <T extends string>(...values: T[]): Reader<T> => value => values.find(item => item === value) ?? fail()
const maybe = <T>(read: Reader<T>): Reader<T | null> => value => (value === null || value === undefined ? null : read(value))
const list = <T>(read: Reader<T>, max: number): Reader<T[]> => value => (Array.isArray(value) && value.length <= max ? value.map(read) : fail())
const ids = (max: number): Reader<number[]> => value => [...new Set(list(id, max)(value))]
const object = <S extends Record<string, Reader<unknown>>>(shape: S): Reader<{ [K in keyof S]: ReturnType<S[K]> }> => value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail()
  return Object.fromEntries(Object.entries(shape).map(([key, read]) => [key, read((value as Record<string, unknown>)[key])])) as { [K in keyof S]: ReturnType<S[K]> }
}

const name = text(100), shortName = text(60), code = text(12)
const blocks = list(int(1, LIMITS.blockLength), LIMITS.blocks)
const time: Reader<FixedTime> = object({ day: int(1, 7), period: int(1, LIMITS.entries) })
const times: Reader<(FixedTime | null)[]> = list(maybe(time), LIMITS.blocks)
const entry: Reader<BellEntry> = object({ start: int(0, 1440), end: int(0, 1440), kind: one('lesson', 'other'), label: text(40) })
/** A day that is missing is off, as it is stored. */
const day: Reader<BellEntry[]> = value => (value === undefined ? [] : list(entry, LIMITS.entries)(value))
const days: Reader<Record<number, BellEntry[]>> = object({ 1: day, 2: day, 3: day, 4: day, 5: day, 6: day, 7: day })
const ownerKind: Reader<OwnerKind> = one('teacher', 'class', 'subject', 'room')
const placement: Reader<Placement> = object({ lesson: id, block: int(0, LIMITS.blocks - 1), length: int(1, LIMITS.blockLength), day: int(1, 7), period: int(1, LIMITS.entries), room: maybe(id), locked: bool })
const sample = one<SampleId>(...SAMPLES.map(({ id }) => id))
const mark: Reader<Mark> = object({ day: int(1, 7), start: int(0, 1440), end: int(0, 1440), mark: one('no', 'avoid') })

export type ImportKind = 'teachers' | 'classes' | 'subjects' | 'rooms' | 'lessons'

/** Every change to the data: its name and what it needs. `POST /api/admin/jadwal/<name>` runs it. */
export const CHANGES = {
  start: object({ school: name, city: name, firstDay: int(1, 7), term: shortName, sample: maybe(sample) }),
  emptySchool: object({}),
  /** Another sample instead of the one that is loaded, or in a school that has nothing yet. */
  loadSample: object({ sample }),
  addTerm: object({ name: shortName, copyFrom: maybe(id) }),
  renameTerm: object({ id, name: shortName }),
  activateTerm: object({ id }),
  deleteTerm: object({ id, name: shortName }),
  setLoad: object({ load: int(1, LIMITS.load) }),

  saveBell: object({ id: maybe(id), name: shortName, days }),
  deleteBell: object({ id }),

  useSites: object({}),
  addSite: object({ name: shortName }),
  renameSite: object({ id, name: shortName }),
  deleteSite: object({ id }),
  setTravel: object({ minutes: int(0, 240) }),

  addLevel: object({ level: text(30), naming: one('letters', 'numbers', 'none'), count: int(1, 26), bell: id }),
  saveClass: object({ id, name, code, level: text(30), bell: id, room: maybe(id), site: maybe(id) }),
  setLevelBell: object({ level: text(30), bell: id }),
  setClassTeacher: object({ id, teacher: maybe(id) }),
  deleteClass: object({ id }),

  addSubjects: object({ items: list(object({ name, blocks }), LIMITS.subjects) }),
  saveSubject: object({ id, name, code, color: int(0, 11), teaching: one('teacher', 'class_teacher', 'none'), rooms: ids(10), fixed: maybe(object({ classes: ids(LIMITS.classes), times, together: bool })) }),
  deleteSubject: object({ id }),
  setHours: object({ subject: id, classes: ids(LIMITS.classes), blocks }),

  addRoom: object({ name, capacity: int(1, 20) }),
  saveRoom: object({ id, name, code, capacity: int(1, 20), site: maybe(id) }),
  deleteRoom: object({ id }),

  addTeachers: object({ rows: list(object({ name, subjects: ids(LIMITS.subjects) }), LIMITS.teachers) }),
  saveTeacher: object({ id, name, code, load: maybe(int(1, LIMITS.load)), maxPerDay: maybe(int(1, 16)), subjects: ids(LIMITS.subjects) }),
  deleteTeacher: object({ id }),
  replaceTeacher: object({ from: id, to: maybe(id), name, classes: maybe(ids(LIMITS.classes)) }),

  saveLesson: object({ id: maybe(id), subject: id, classes: ids(20), teachers: ids(10), rooms: ids(10), blocks, acrossBreak: bool, allRooms: bool, fixed: times, note: text(200), together: bool }),
  setLessonTeacher: object({ id, teacher: maybe(id) }),
  deleteLesson: object({ id }),
  share: object({}),

  setTimes: object({ kind: ownerKind, id, marks: list(mark, 7 * LIMITS.entries) }),
  setPriority: object({ rule: one<Preference>('classGaps', 'teacherGaps', 'spread', 'even'), value: one<Priority>('ignore', 'important', 'veryImportant') }),
  /** A new rule for null. What its kind does not use is ignored. */
  saveRule: object({ id: maybe(id), kind: one<SchoolRule['kind']>('apart', 'next', 'only', 'together', 'patterns'), strict: bool, subjects: ids(20), classes: ids(LIMITS.classes), teachers: ids(LIMITS.teachers), edge: one('first', 'last'), n: int(0, LIMITS.entries) }),
  deleteRule: object({ id }),
  addDraft: object({ placements: list(placement, LIMITS.lessons * LIMITS.blocks) }),
  saveDraft: object({ id, revision: id, placements: list(placement, LIMITS.lessons * LIMITS.blocks) }),
  renameDraft: object({ id, name: shortName }),
  copyDraft: object({ id }),
  deleteDraft: object({ id }),
  /** `left` and `noTeacher` are what the person was told and agreed to: blocks without a place, lessons without a teacher. */
  publishDraft: object({ id, revision: id, name: shortName, left: int(0, LIMITS.lessons * LIMITS.blocks), noTeacher: int(0, LIMITS.lessons) }),
  setLink: object({ enabled: bool }),
  renewLink: object({}),
  importRows: object({ kind: one<ImportKind>('teachers', 'classes', 'subjects', 'rooms', 'lessons'), commit: bool, rows: list(list(text(200), 6), LIMITS.importRows) }),
}
export type Change = keyof typeof CHANGES
export type Input<C extends Change> = ReturnType<(typeof CHANGES)[C]>

/** One row of an import: what saving it does, or what is wrong and in which column. */
export type ImportedRow = { state: 'new' | 'changed' | 'same' } | { state: 'wrong'; column: number; message: string }
/** What a change answers besides the parts of the state it touched. */
export type Results = { importRows: { rows: ImportedRow[] }; replaceTeacher: { lessons: number }; share: { left: number }; addTerm: { id: number }; addDraft: { id: number; left: number }; saveDraft: { revision: number; clashes: number }; copyDraft: { id: number; left: number } }
export type Answer<C extends Change> = { state: Partial<State>; result: C extends keyof Results ? Results[C] : null }

/** Reads a request for a change. Throws BadInput for an unknown one or for wrong input. */
export function readChange(change: string, body: unknown): { change: Change; term: number | null; input: Input<Change> } {
  if (!Object.hasOwn(CHANGES, change)) return fail()
  const { term, input } = object({ term: maybe(id), input: value => value })(body)
  return { change: change as Change, term, input: CHANGES[change as Change](input) as Input<Change> }
}
