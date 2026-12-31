import { describe, expect, test } from 'vitest'
import { NEW_BELL, daysOf, planOf, type Plan } from './bells'
import type { State } from './contract'
import { codeFor, hoursOf, parseSplit, publishName, readTeachers, share, shortNames, splitOptions, splitWords, stepsOf, teacherHours, teachersNeeded } from './data'
import { lesson, school, teacher } from './testing/state'

describe('the few numbers of a bell pattern', () => {
  const plans: Record<string, Plan> = {
    usual: NEW_BELL,
    'a Friday of its own': { ...NEW_BELL, own: { 5: { start: 450, breaks: [{ after: 2, minutes: 15, label: 'Salat' }] } } },
    'two breaks after one period': { ...NEW_BELL, breaks: [{ after: 4, minutes: 20, label: 'Istirahat' }, { after: 4, minutes: 10, label: 'Salat' }] },
    'afternoon only on some days': { start: 780, minutes: 35, counts: [4, 0, 4, 0, 0, 0, 6], breaks: [], own: {} },
  }
  test.each(Object.entries(plans))('go to clock times and back: %s', (_, plan) => {
    const days = daysOf(plan)
    expect(daysOf(planOf(days))).toEqual(days)
  })
  test('a day with fewer periods than the breaks is not a day of its own', () => expect(planOf(daysOf(NEW_BELL)).own).toEqual({}))
  test('without periods it starts anew', () => expect(planOf({}).counts).toEqual([0, 0, 0, 0, 0, 0, 0]))
})

describe('TC-30 blocks', () => {
  test('18 as 6+6+6 is accepted, and is a suggestion', () => {
    expect(parseSplit(' 6 + 6+6')).toEqual([6, 6, 6])
    expect(splitOptions(18)).toContainEqual([6, 6, 6])
  })
  test.each([['2,2', 'Blok harus ditulis seperti 2+2+1.'], ['', 'Blok harus ditulis seperti 2+2+1.'], ['7', 'Satu pertemuan 1 sampai 6 jam.'], ['0+2', 'Satu pertemuan 1 sampai 6 jam.'], [Array(11).fill(1).join('+'), 'Paling banyak 10 pertemuan seminggu.']])('"%s" is refused', (text, message) => expect(() => parseSplit(text)).toThrow(message))
  test('every suggestion adds up and is inside the limits', () => {
    for (let hours = 1; hours <= 60; hours++) {
      const options = splitOptions(hours)
      expect(options.length, `${hours}`).toBeGreaterThan(0)
      for (const blocks of options) { expect(hoursOf({ blocks })).toBe(hours); expect(parseSplit(blocks.join('+'))).toEqual(blocks) }
    }
    expect(splitOptions(61)).toEqual([])
  })
  test('in words', () => expect([[2, 2, 1], [2, 2], [3], [3, 2]].map(splitWords)).toEqual(['Tiga pertemuan: 2, 2, dan 1 jam', 'Dua pertemuan: masing-masing 2 jam', 'Satu pertemuan: 3 jam', 'Dua pertemuan: 3 dan 2 jam']))
})

describe('TC-31 sharing out lessons', () => {
  const after = (state: State) => { const given = share(state); return { ...state, lessons: state.lessons.map(item => (given.has(item.id) ? { ...item, teachers: [given.get(item.id)!] } : item)) } }

  test('moves a lesson to make room', () => {
    // Guru 1 teaches both subjects, Guru 2 only the first. Whoever gets the first lesson, both must end with one.
    const state = school({ teachers: [teacher(1, { load: 5, subjects: [1, 2] }), teacher(2, { load: 5 })], lessons: [lesson(1, [2, 2, 1]), lesson(2, [2, 2, 1], { subject: 2 })] })
    expect(share(state)).toEqual(new Map([[1, 2], [2, 1]]))
    const three = school({ teachers: [teacher(1, { load: 4 }), teacher(2, { load: 6 })], lessons: [lesson(1, [2, 2]), lesson(2, [2, 1], { classes: [2] }), lesson(3, [2, 1], { classes: [3] })] })
    expect(after(three).lessons.every(({ teachers }) => teachers.length)).toBe(true)
  })
  test('fills every hour of the teachers there are', () => {
    // Three teachers of 24 hours, and 72 hours in lessons of 5, 4, and 3.
    const lengths = [[2, 2, 1], [2, 2, 1], [2, 2, 1], [2, 2, 1], [2, 2, 1], [2, 2, 1], [2, 2], [2, 2], [2, 2], [2, 2], [2, 2], [2, 2], [2, 1], [2, 1], [2, 1], [2, 1], [2, 1], [2, 1]]
    expect(share(school({ teachers: [teacher(1), teacher(2), teacher(3)], lessons: lengths.map((blocks, i) => lesson(i + 1, blocks, { classes: [1 + i % 3] })) })).size).toBe(18)
  })
  test('nobody gets more than their load or their free time', () => {
    const lessons = Array.from({ length: 20 }, (_, i) => lesson(i + 1, [2, 1], { classes: [1 + i % 3] }))
    const no = [1, 2, 3, 4, 5].map(day => ({ day, start: 0, end: 1440, mark: 'no' as const }))
    const state = after(school({ teachers: [teacher(1, { load: 10 }), teacher(2), teacher(3)], times: [{ kind: 'teacher', id: 3, marks: no }], lessons }))
    expect([1, 2, 3].map(id => teacherHours(state, id))).toEqual([9, 24, 6]) // only Saturday is left for Guru 3
  })
  test('a class teacher gets the own class, an activity nobody, and a lesson with a teacher keeps them', () => {
    const base = school({ teachers: [teacher(1, { subjects: [] }), teacher(2)] })
    const state = { ...base, subjects: [{ ...base.subjects[0]!, teaching: 'class_teacher' as const }, { ...base.subjects[1]!, teaching: 'none' as const }], classes: base.classes.map(item => (item.id === 1 ? { ...item, teacher: 1 } : item)), lessons: [lesson(1, [2]), lesson(2, [2], { classes: [2] }), lesson(3, [1], { subject: 2 }), lesson(4, [2], { classes: [3], teachers: [2] })] }
    expect(share(state)).toEqual(new Map([[1, 1]]))
  })
})

test('TC-32 pasted teachers', () => {
  const state = school({ teachers: [teacher(1, { name: 'Budi Santoso' })] })
  expect(readTeachers('Agus - Matematika, IPA\n\nbudi santoso\tmtk, Sihir\nSiti Nur-Aini\nAGUS', state)).toEqual([
    { name: 'Agus', subjects: [1, 2], unknown: [], exists: false },
    { name: 'budi santoso', subjects: [1], unknown: ['Sihir'], exists: true },
    { name: 'Siti Nur-Aini', subjects: [], unknown: [], exists: false },
  ])
})

test('short names keep the title and differ from each other', () => {
  const short = (...names: string[]) => [...shortNames(names.map((name, i) => ({ id: i, name, code: `G${i}` }))).values()]
  expect(short('Fauzan Hakim', 'Ust. Ahmad Fauzi', 'Siti')).toEqual(['Fauzan', 'Ust. Ahmad', 'Siti'])
  expect(short('Ahmad Fauzi', 'Ahmad Ridwan')).toEqual(['Ahmad F.', 'Ahmad R.'])
  for (const names of [['Ahmad Fauzi', 'Ahmad Fikri', 'Ahmad'], ['Ahmad Fauzi A', 'Ahmad Fauzi B'], ['Ahmad', 'ahmad ']]) expect(new Set(short(...names)).size, names.join()).toBe(names.length)
})

test('a code from a name', () => {
  expect([['Fauzan Hakim', []], ['VII-A', []], ['B. Indonesia', []], ['Ilmu Pengetahuan Alam', []], ['Fauzan Hakim', ['fah']], ['Å', []]].map(([name, taken]) => codeFor(name as string, taken as string[]))).toEqual(['FAH', 'VII-A', 'BIND', 'IPA', 'FAU', 'A1'])
  const taken: string[] = []
  for (let i = 0; i < 40; i++) taken.push(codeFor('Ahmad Fauzi', taken))
  expect(new Set(taken).size).toBe(40)
  expect(taken.every(code => code.length <= 12)).toBe(true)
})

test('the name to propose when a draft is published', () => {
  const draft = (id: number, name: string): State['drafts'][number] => ({ id, name, status: 'draft', revision: 1, createdAt: '', publishedAt: null }), terms = [{ id: 1, name: '2026/2027 Ganjil', active: true }]
  const propose = (name: string, ...others: string[]) => publishName(school({ term: 1, terms, drafts: [draft(1, name), ...others.map((other, i) => draft(i + 2, other))] }), { id: 1, name })
  expect(propose('Draf 2', 'Draf 1')).toBe('Jadwal 2026/2027 Ganjil')
  expect(propose('Salinan Draf 2')).toBe('Jadwal 2026/2027 Ganjil')
  expect(propose('Draf 3', 'Jadwal 2026/2027 Ganjil')).toBe('Jadwal 2026/2027 Ganjil (2)')
  expect(propose('Salinan Jadwal 2026/2027 Ganjil (2)', 'jadwal 2026/2027 ganjil', 'Jadwal 2026/2027 Ganjil (2)')).toBe('Jadwal 2026/2027 Ganjil (3)')
  // A name of the school's own stays.
  expect(propose('Jadwal Ramadan', 'Draf 1')).toBe('Jadwal Ramadan')
  expect(propose('Salinan Jadwal Ramadan', 'Jadwal Ramadan')).toBe('Jadwal Ramadan (2)')
  const long = 'x'.repeat(60)
  expect(propose(`Salinan ${long}`, long)).toBe(`${'x'.repeat(56)} (2)`)
})

test('each step says what it has and what is missing', () => {
  const notes = (state: State) => stepsOf(state).map(({ note, state }) => `${state}: ${note}`)
  expect(notes(school({ classes: [] }))).toEqual(['todo: 45 jam seminggu', 'todo: Belum ada', 'todo: Belum ada', 'todo: Belum ada', 'todo: Belum ada', 'todo: Belum ada'])
  const lessons = [1, 2, 3].map(id => lesson(id, [2], { classes: [id] }))
  expect(notes(school({ lessons, teachers: [teacher(1, { subjects: [2] })] })).slice(2)).toEqual(['done: 2 mapel', 'todo: 1 mapel tanpa guru', 'todo: 3 belum dibagi', 'todo: Belum ada'])
  const heavy = school({ lessons: Array.from({ length: 8 }, (_, i) => lesson(i + 1, [6], { teachers: [1] })), teachers: [teacher(1)] })
  expect(notes(heavy).slice(2)).toEqual(['bad: VII kelebihan jam', 'done: 1 guru', 'bad: 1 guru kelebihan jam', 'todo: Belum ada'])
})

test('teachers needed: by load, but never fewer than the lessons at the same time', () => {
  expect(teachersNeeded(240, 24, 45)).toEqual({ need: 10, atOnce: 6, limited: false })
  expect(teachersNeeded(240, 60, 40)).toEqual({ need: 6, atOnce: 6, limited: true })
})
