import { describe, expect, test } from 'vitest'
import { checkData, statusOf, unplaced } from './check'
import type { State } from './contract'
import { compile, moveText, open, why, whyText, type Placement, type SchoolRule } from './rules'
import { keep } from './solver'
import { bell, lesson, school, teacher } from './testing/state'

const said = (state: State, kept?: Parameters<typeof checkData>[2]) => {
  const { errors, warnings } = checkData(state, undefined, kept)
  return { errors: errors.map(({ text }) => text), warnings: warnings.map(({ text }) => text), steps: [...errors, ...warnings].map(({ fix }) => fix?.step) }
}
/** One class with lessons, so a test sees only its own findings. */
const one = (more: Partial<State>) => school({ classes: school({}).classes.slice(0, 1), teachers: [teacher(1), teacher(2)], ...more })
const room = (id: number, capacity = 1) => ({ id, name: `Lab ${id}`, code: `L${id}`, capacity, site: null })
const at = (day: number, period: number) => ({ day, period })
/** Every day but these is marked "no". */
const only = (...days: number[]) => [1, 2, 3, 4, 5, 6, 7].filter(day => !days.includes(day)).map(day => ({ day, start: 0, end: 1440, mark: 'no' as const }))
const long = (from: number, count: number, classes: number[], more = {}) => Array.from({ length: count }, (_, i) => lesson(from + i, [2, 2, 2, 2, 2], { classes, ...more }))

describe('TC-10 Cek data', () => {
  test('nothing when all is well', () => expect(said(one({ lessons: [lesson(1, [2, 2], { teachers: [1] })] }))).toEqual({ errors: [], warnings: [], steps: [] }))

  test('a class with more periods than its week, without the times it is away', () => {
    expect(said(one({ lessons: long(1, 5, [1], { teachers: [1] }).map((item, i) => ({ ...item, teachers: [i % 2 + 1] })) })).errors).toEqual(['VII-1: 50 jam pelajaran, hanya ada 45 jam.'])
    const away = said(one({ lessons: [lesson(1, [2, 2, 2, 2, 2], { teachers: [1] })], times: [{ kind: 'class', id: 1, marks: only(1) }] }))
    expect(away.errors[0]).toBe('VII-1: 10 jam pelajaran, hanya ada 8 jam.')
  })
  test('a teacher with more periods than their free time, or than their days allow', () => {
    const lessons = long(1, 2, [1], { teachers: [1] })
    const busy = said(one({ lessons, times: [{ kind: 'teacher', id: 1, marks: only(1, 2) }] }))
    expect([busy.errors[0], busy.steps[0]]).toEqual(['Guru 1: 20 jam mengajar, hanya ada 16 jam kosong.', 'tugas'])
    expect(said(one({ teachers: [teacher(1, { maxPerDay: 3 })], lessons })).errors).toEqual(['Guru 1: 20 jam mengajar, hanya bisa 18 jam dengan paling banyak 3 jam sehari.'])
  })
  test('a teacher in two patterns can use the time of both', () => {
    const evening = { id: 2, name: 'Malam', days: { 1: [{ start: 1140, end: 1185, kind: 'lesson' as const, label: '' }, { start: 1185, end: 1230, kind: 'lesson' as const, label: '' }] } }
    const { classes } = school({}), state = school({ bells: [bell, evening], classes: [classes[0]!, { ...classes[1]!, bell: 2 }], teachers: [teacher(1)], lessons: [lesson(1, [2], { teachers: [1] }), lesson(2, [2], { teachers: [1], classes: [2] })] })
    expect(said({ ...state, times: [{ kind: 'teacher', id: 1, marks: [{ day: 1, start: bell.days[1]![1]!.end, end: 1140, mark: 'no' }, ...only(1)] }] }).errors).toEqual([])
  })
  test('a block that fits nowhere, with the reason', () => {
    const away = said(one({ lessons: [lesson(1, [2], { teachers: [1] })], times: [{ kind: 'subject', id: 1, marks: only() }] }))
    expect(away.errors).toHaveLength(1)
    expect(away.errors[0]).toMatch(/^Matematika VII-1 \(2 jam\): dari \d+ tempat, \d+ karena Matematika tidak bisa\.$/)
    expect(said(one({ lessons: [lesson(1, [6], { teachers: [1] })] })).errors).toEqual(['Matematika VII-1 (6 jam): tidak ada hari dengan 6 jam berurutan.'])
    expect(said(one({ teachers: [teacher(1, { maxPerDay: 1 })], lessons: [lesson(1, [2], { teachers: [1] })] })).errors[0]).toContain('karena Guru 1 paling banyak 1 jam sehari')
  })
  test('more meetings than days on which the teacher is there', () => {
    expect(said(one({ lessons: [lesson(1, [2, 2, 1], { teachers: [1] })], times: [{ kind: 'teacher', id: 1, marks: only(1, 2) }] })).errors).toEqual(['Matematika VII-1: 3 pertemuan seminggu, tetapi hanya ada 2 hari yang bisa.'])
    expect(said(one({ lessons: [lesson(1, [2, 2], { teachers: [1], fixed: [at(1, 1)] })], times: [{ kind: 'teacher', id: 1, marks: only(1) }] })).errors).toEqual(['Matematika VII-1: 2 pertemuan seminggu, tetapi hanya ada 1 hari yang bisa.'])
  })
  test('a room that more lessons need than it holds', () => {
    const state = (capacity: number) => school({ rooms: [room(1, capacity), room(2)], teachers: [1, 2, 3].map(id => teacher(id)), lessons: [1, 2, 3].flatMap(id => long(id * 10, 2, [id], { teachers: [id], rooms: [1] })) })
    expect(said(state(1)).errors).toEqual(['Ruang Lab 1: 60 jam pelajaran, hanya cukup untuk 45 jam.'])
    expect(said(state(2)).errors).toEqual([])
    // A lesson that can also go to another room does not need this one.
    expect(said({ ...state(1), lessons: state(1).lessons.map(item => ({ ...item, rooms: [1, 2] })) }).errors).toEqual([])
  })
  test('fixed times that clash, or do not exist', () => {
    const clash = said(one({ lessons: [lesson(1, [1], { fixed: [at(1, 1)], teachers: [1] }), lesson(2, [1], { subject: 2, fixed: [at(1, 1)], teachers: [2] })] }))
    expect(clash.errors).toEqual(['Waktu tetap: Matematika VII-1. VII-1 sudah ada IPA.'])
    expect(said(one({ lessons: [lesson(1, [1], { fixed: [at(7, 1)], teachers: [1] })] })).errors).toEqual(['Waktu tetap Matematika VII-1: Ahad tidak punya jam ke-1.'])
  })
  test('lessons that stay in the draft and clash there', () => {
    const state = school({ teachers: [teacher(1)], lessons: [lesson(1, [1], { teachers: [1] }), lesson(2, [1], { classes: [2], teachers: [1] }), lesson(3, [1], { classes: [3], teachers: [1] })] })
    const base = [1, 2].map((id): Placement => ({ lesson: id, block: 0, length: 1, day: 1, period: 1, room: null, locked: false }))
    const { errors } = checkData(state, undefined, keep(compile(state), base, [3]).fixed)
    expect(errors).toHaveLength(1)
    expect(errors[0]!.text).toMatch(/^Tetap di tempatnya: Matematika VII-1\. Guru 1 sudah mengajar VII-2 pukul /)
    expect(errors[0]!.fix).toBeNull()
    expect(checkData(state, undefined, keep(compile(state), base, null).fixed).errors).toEqual([])
  })
  test('warnings: no teacher, a class without lessons, a teacher with little room left', () => {
    const [subject] = school({}).subjects, state = one({
      classes: school({}).classes.slice(0, 2), subjects: [subject!, { ...subject!, id: 2, name: 'Upacara', code: 'UPC', teaching: 'none' }], teachers: [teacher(1, { maxPerDay: 2 })],
      lessons: [lesson(1, [2]), lesson(2, [1], { subject: 2 }), lesson(3, [2, 2, 2, 2, 2, 1], { teachers: [1] })],
    })
    expect(said(state)).toEqual({
      errors: [], steps: ['mapel', 'tugas', 'tugas'],
      warnings: ['VII-2 belum punya pelajaran.', '1 pelajaran belum punya guru. Tempatnya tetap dicarikan, tanpa melihat jadwal guru.', 'Guru 1: 11 jam mengajar, bisa 12 jam. Jadwalnya akan sulit disusun.'],
    })
  })
})

describe('strict rules of the school that cannot be kept', () => {
  const rule = (more: Partial<SchoolRule> & Pick<SchoolRule, 'kind'>): SchoolRule => ({ id: 1, strict: true, subjects: [], classes: [], teachers: [], edge: 'first', n: 0, ...more })
  const errors = (own: SchoolRule, lessons: State['lessons'], more: Partial<State> = {}) => said(school({ rules: [own], lessons, teachers: [teacher(1), teacher(2)], ...more })).errors
  const math = lesson(1, [2, 2, 1], { teachers: [1] }), ipa = lesson(2, [1, 1, 1, 1], { subject: 2, teachers: [2] })

  test('subjects apart that need more days than there are', () => {
    expect(errors(rule({ kind: 'apart', subjects: [1, 2] }), [math, ipa])).toEqual(['Matematika dan IPA tidak di hari yang sama: VII-1 perlu 7 hari, hanya ada 6.'])
    expect(errors(rule({ kind: 'apart', subjects: [1, 2] }), [math, { ...ipa, blocks: [2, 1, 1] }])).toEqual([])
    expect(errors(rule({ kind: 'apart', subjects: [1, 2], strict: false }), [math, ipa])).toEqual([])
  })
  test('more periods than the first or last ones of the week, and a block that is too long', () => {
    expect(errors(rule({ kind: 'only', subjects: [1, 2], n: 1 }), [{ ...math, blocks: [1, 1, 1, 1] }, ipa])).toEqual(['Matematika dan IPA hanya di 1 jam pertama: VII-1 punya 8 jam, hanya ada 6.'])
    // One teacher for too many classes, which happens sooner than a class with too many periods.
    const own = rule({ kind: 'only', subjects: [1], n: 1 }), gym = [1, 2, 3].map(id => lesson(id, [1, 1, 1], { classes: [id], teachers: [1] }))
    expect(errors(own, gym)).toEqual(['Matematika hanya di 1 jam pertama: Guru 1 mengajarnya 9 jam, hanya ada 6.'])
    expect(errors({ ...own, classes: [1, 2] }, gym)).toEqual([])
    expect(errors({ ...own, classes: [1, 2] }, gym, { times: [{ kind: 'teacher', id: 1, marks: only(1) }] })).toContain('Matematika hanya di 1 jam pertama: Guru 1 mengajarnya 6 jam, hanya ada 1.')
    const found = said(school({ rules: [rule({ kind: 'only', subjects: [1], n: 1 })], lessons: [lesson(1, [2], { teachers: [1] })], teachers: [teacher(1)] }))
    expect([found.errors[0], found.steps[0]]).toEqual(['Matematika VII-1 (2 jam): dari 33 tempat, 33 karena aturan jam mapel.', 'buat'])
  })
  test('lessons at the same time with one teacher, another split, or no time that suits both', () => {
    const own = rule({ kind: 'together', subjects: [1] }), other = (more = {}) => lesson(2, [2, 2, 1], { classes: [2], teachers: [2], ...more })
    expect(errors(own, [math, other()])).toEqual([])
    expect(errors(own, [math, other({ teachers: [1] })])).toEqual(['Matematika VII-1 dan VII-2 harus serentak, tetapi gurunya sama: Guru 1.'])
    expect(errors(own, [math, other({ blocks: [2, 3] })])).toEqual(['Matematika VII-1 dan VII-2 harus serentak, tetapi pembagian jamnya berbeda: 2+2+1 dan 2+3.'])
    expect(errors(own, [lesson(1, [1], { teachers: [1] }), other({ blocks: [1] })], { times: [{ kind: 'teacher', id: 1, marks: only(1) }, { kind: 'teacher', id: 2, marks: only(2) }] })).toEqual(['Matematika VII-1 dan VII-2 harus serentak, tetapi tidak ada waktu yang bisa untuk keduanya.'])
  })
})

test('TC-33 a status names what is missing; an activity needs no teacher', () => {
  const [subject] = school({}).subjects
  const state = school({ teachers: [teacher(1)], subjects: [subject!, { ...subject!, id: 2, name: 'Upacara', code: 'UPC', teaching: 'none' }], lessons: [lesson(1, [1], { teachers: [1] }), lesson(2, [1], { subject: 2 }), lesson(3, [1], { classes: [2] })] })
  const place = (id: number, period: number, day = 1): Placement => ({ lesson: id, block: 0, length: 1, day, period, room: null, locked: false })
  const status = (placements: Placement[], data = state) => statusOf(data, open(compile(data), placements))
  expect(status([place(1, 1), place(2, 2), place(3, 1)])).toMatchObject({ placed: 3, total: 3, noTeacher: 1, complete: false, text: '1 pelajaran belum punya guru' })
  expect(status([place(1, 1), place(2, 1)]).text).toBe('1 pertemuan belum mendapat tempat, 1 pelajaran belum punya guru, 1 bentrok')
  const taught = { ...state, lessons: state.lessons.map(item => (item.id === 3 ? { ...item, teachers: [1] } : item)) }
  expect(status([place(1, 1), place(2, 2), place(3, 3)], taught)).toMatchObject({ complete: true, text: 'Jadwal lengkap' })
})

test('a block without a place says which lesson is in its way', () => {
  const state = school({ teachers: [teacher(1)], lessons: [lesson(1, [1], { teachers: [1] }), lesson(2, [1], { subject: 2, classes: [2], teachers: [1] })], times: [{ kind: 'subject', id: 1, marks: only(1).concat({ day: 1, start: 465, end: 1440, mark: 'no' }) }] })
  const model = compile(state), timetable = open(model, [{ lesson: 2, block: 0, length: 1, day: 1, period: 1, room: null, locked: false }])
  expect(unplaced(timetable)).toEqual([0])
  expect(unplaced(timetable, [2])).toEqual([])
  const reason = why(timetable, 0)
  expect(whyText(model, 0, reason)).toContain('1 karena Guru 1 sudah mengajar')
  expect(moveText(model, 0, reason)).toBe('Bisa di Senin jam 1 kalau IPA VII-2 dipindah.')
})
