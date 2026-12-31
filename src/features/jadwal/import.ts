// Import of rows that were pasted or read from Excel (SPEC 5 and 7). Every row is tried for real inside a transaction;
// the caller undoes it for a preview. Runs only in the Durable Object.
import type { FullLesson, ImportKind, ImportedRow, Teaching } from './contract'
import { parseSplit, same } from './data'
import { Refusal, refuse, type Data, type Kind } from './store'

class Wrong extends Refusal { constructor(readonly column: number, message: string) { super(message) } }
const wrong = (column: number, message: string): never => { throw new Wrong(column, message) }
type Named = { id: number; name: string; code: string }

const find = <T extends { name: string }>(list: T[], text: string) => list.find(item => same(item.name, text) || ('code' in item && same(item.code as string, text)))
const one = <T extends { name: string }>(list: T[], text: string, column: number, what: string): T => find(list, text) ?? wrong(column, `${what} "${text}" tidak ada.`)
const many = <T extends Named>(list: T[], text: string, separator: RegExp, column: number, what: string) =>
  [...new Set(text.split(separator).map(item => item.trim()).filter(Boolean).map(item => one(list, item, column, what).id))]
const whole = (text: string, max: number, column: number, what: string) => {
  const n = Number(text)
  return Number.isInteger(n) && n >= 1 && n <= max ? n : wrong(column, `${what} harus angka 1 sampai ${max}.`)
}
const TEACHING: Record<string, Teaching> = { '': 'teacher', 'guru mapel': 'teacher', guru: 'teacher', 'guru kelas': 'class_teacher', 'tanpa guru': 'none' }

type Result = ImportedRow['state'] | void
type RowReader = (cells: string[]) => Result

/** Rows of teachers, classes, subjects, or rooms. A known code or name changes its record; an empty cell leaves what is there. */
function records<T extends Named>(data: Data, kind: Kind, list: () => T[], columns: (cells: string[], old: T | undefined) => Record<string, SqlStorageValue>, after?: (id: number, cells: string[]) => void): RowReader {
  const seen = new Set<number>()
  return cells => {
    const [name = '', code = ''] = cells, all = list()
    if (!name) wrong(0, 'Nama wajib diisi.')
    if (name.length > 100) wrong(0, 'Nama paling panjang 100 huruf.')
    if (code.length > 12) wrong(1, 'Kode paling panjang 12 huruf.')
    const old = (code ? all.find(item => same(item.code, code)) : undefined) ?? all.find(item => same(item.name, name))
    if (old && seen.has(old.id)) wrong(0, 'Data ini muncul dua kali.')
    const before = JSON.stringify(old), values = columns(cells, old)
    const id = old?.id ?? data.add(kind, name, values, code)
    if (old) data.save(kind, id, name, code || old.code, values)
    after?.(id, cells)
    seen.add(id)
    return old ? (JSON.stringify(list().find(item => item.id === id)) === before ? 'same' : 'changed') : 'new'
  }
}

function readerOf(data: Data, kind: Exclude<ImportKind, 'lessons'>): RowReader {
  const { subjects, rooms, teachers, bells, sites } = data.read('subjects', 'rooms', 'teachers', 'bells', 'sites')
  switch (kind) {
    case 'teachers': return records(data, 'teacher', () => data.read('teachers').teachers,
      ([, , , load = ''], old) => ({ load: load ? whole(load, 60, 3, 'Beban') : old?.load ?? null }),
      (id, [, , names = '']) => { if (names) data.setTeacherSubjects(id, many(subjects, names, /[,;+]/, 2, 'Mapel')) })
    case 'subjects': return records(data, 'subject', () => data.read('subjects').subjects,
      ([, , teaching = ''], old) => ({ color: old?.color ?? data.read('subjects').subjects.length % 12, teaching: teaching || !old ? TEACHING[teaching.toLowerCase()] ?? wrong(2, 'Tulis guru mapel, guru kelas, atau tanpa guru.') : old.teaching }))
    case 'rooms': return records(data, 'room', () => data.read('rooms').rooms,
      ([, , capacity = ''], old) => ({ capacity: capacity ? whole(capacity, 20, 2, 'Kapasitas') : old?.capacity ?? 1, site_id: old?.site ?? sites[0]?.id ?? null }))
    case 'classes': return records(data, 'class', () => data.read('classes').classes, ([name = '', , level = '', bell = '', room = '', teacher = ''], old) => ({
      level: (level || old?.level || name.split(/[-\s]/)[0]!).slice(0, 30),
      bell_id: bell ? one(bells, bell, 3, 'Pola jam').id : old?.bell ?? bells[0]?.id ?? wrong(3, 'Buat pola jam lebih dulu.'),
      room_id: room ? one(rooms, room, 4, 'Ruang').id : old?.room ?? null,
      teacher_id: teacher ? one(teachers, teacher, 5, 'Guru').id : old?.teacher ?? null,
      site_id: old?.site ?? sites[0]?.id ?? null,
    }))
  }
}

/** Rows of class, subject, teacher, blocks, and room. A row for a lesson that is there changes it. */
function lessonRows(data: Data, rows: string[][], report: (i: number, run: () => Result) => void) {
  const { classes, subjects, teachers, rooms } = data.read('classes', 'subjects', 'teachers', 'rooms')
  const equal = (a: number[], b: number[]) => a.length === b.length && a.every(id => b.includes(id))
  type Wanted = Omit<FullLesson, 'id' | 'acrossBreak' | 'fixed' | 'note'> & { keepRooms: boolean }
  const wanted = new Map<number, Wanted>(), matched = new Map<number, FullLesson>(), free = new Set(data.lessons)
  rows.forEach(([classText = '', subjectText = '', teacherText = '', blockText = '', roomText = ''], i) => report(i, () => {
    if (!classText) wrong(0, 'Kelas wajib diisi.')
    if (!subjectText) wrong(1, 'Mapel wajib diisi.')
    const subject = one(subjects, subjectText, 1, 'Mapel')
    let blocks: number[] = []
    try { blocks = parseSplit(blockText) } catch (error) { wrong(3, (error as Error).message) }
    const row: Wanted = {
      subject: subject.id, blocks, keepRooms: !roomText,
      classes: many(classes, classText, /\+/, 0, 'Kelas'), teachers: many(teachers, teacherText, /\+/, 2, 'Guru'),
      rooms: roomText ? many(rooms, roomText, /[,;+]/, 4, 'Ruang') : subject.rooms, allRooms: roomText.includes('+'),
    }
    for (const [list, most, column, what] of [[row.classes, 20, 0, 'kelas'], [row.teachers, 10, 2, 'guru'], [row.rooms, 10, 4, 'ruang']] as const) if (list.length > most) wrong(column, `Paling banyak ${most} ${what} dalam satu pelajaran.`)
    wanted.set(i, row)
  }))
  // First the lessons with the same teachers, then any other of the class and subject, so the order of rows does not matter.
  for (const strict of [true, false]) for (const [i, row] of wanted) if (!matched.has(i)) {
    const lesson = [...free].find(item => item.subject === row.subject && equal(item.classes, row.classes) && (!strict || equal(item.teachers, row.teachers)))
    if (lesson) { matched.set(i, lesson); free.delete(lesson) }
  }
  for (const [i, { keepRooms, ...row }] of wanted) report(i, () => {
    const old = matched.get(i)
    if (!old) { data.putLesson({ id: null, acrossBreak: false, fixed: [], note: '', ...row }); return 'new' }
    const next = { ...old, ...row, ...(keepRooms ? { rooms: old.rooms, allRooms: old.allRooms } : {}) }
    if (equal(old.teachers, next.teachers) && equal(old.rooms, next.rooms) && old.allRooms === next.allRooms && old.blocks.join() === next.blocks.join()) return 'same'
    data.putLesson(next)
    return 'changed'
  })
}

export function importRows(data: Data, { kind, rows, commit }: { kind: ImportKind; rows: string[][]; commit: boolean }): ImportedRow[] {
  const results: ImportedRow[] = []
  const report = (i: number, run: () => Result) => {
    try { const state = run(); if (state) results[i] = { state } as ImportedRow } catch (error) {
      if (!(error instanceof Refusal)) throw error
      results[i] = { state: 'wrong', column: error instanceof Wrong ? error.column : 0, message: error.message }
    }
  }
  if (kind === 'lessons') lessonRows(data, rows, report)
  else { const read = readerOf(data, kind); rows.forEach((row, i) => report(i, () => read(row))) }
  const bad = results.filter(({ state }) => state === 'wrong').length
  if (commit && bad) refuse(`${bad} baris masih salah. Tidak ada yang disimpan.`)
  return results
}
