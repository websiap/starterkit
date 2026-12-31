import { describe, expect, test } from 'vitest'
import { accountSession, call } from '../../../tests/helpers'
import { NEW_BELL, daysOf, planOf } from './bells'
import { checkData, statusOf } from './check'
import { SAMPLES, type Answer, type Draft } from './contract'
import { classHours, loadOf, missing, teacherFree, teacherHours, weekOf, weightsOf } from './data'
import { WEIGHTS, compile, conflicts, open as openTimetable, placementsOf, type Placement } from './rules'
import { createSolver, keep } from './solver'
import { start as open } from './testing/app'

/** Two classes of 7, two subjects, three teachers, a laboratory. */
async function small() {
  const app = await open(), bell = (await app.state()).bells[0]!.id
  await app.change('addLevel', { level: 'VII', naming: 'letters', count: 2, bell })
  await app.change('addRoom', { name: 'Lab', capacity: 1 })
  await app.change('addSubjects', { items: [{ name: 'Matematika', blocks: [2, 2, 1] }, { name: 'IPA', blocks: [2, 2] }] })
  const { subjects: [mtk, ipa] } = await app.state()
  await app.change('addTeachers', { rows: [{ name: 'Agus', subjects: [mtk!.id] }, { name: 'Budi', subjects: [ipa!.id] }, { name: 'Citra', subjects: [] }] })
  const state = await app.state(), named = <T extends { name: string }>(list: T[], name: string) => list.find(item => item.name === name)!
  return { ...app, bell, mtk: mtk!.id, ipa: ipa!.id, agus: named(state.teachers, 'Agus').id, budi: named(state.teachers, 'Budi').id, citra: named(state.teachers, 'Citra').id, a: named(state.classes, 'VII-A').id, b: named(state.classes, 'VII-B').id, lab: state.rooms[0]!.id }
}

test('TC-01 only an admin reads and changes the data', async () => {
  const { cookie, change } = await open()
  const member = await accountSession(cookie, 'guru', 'member')
  for (const [who, status] of [['', 401], [member, 403]] as const) {
    expect((await call('/api/admin/jadwal', { cookie: who })).status).toBe(status)
    expect((await call('/api/admin/jadwal/addRoom', { method: 'POST', cookie: who, body: { term: null, input: { name: 'Lab', capacity: 1 } } })).status).toBe(status)
  }
  expect((await change('addRoom', { name: 'Lab', capacity: 1 })).state.rooms).toHaveLength(1)
})

test('input that no page sends is a 400, and a stale term or record a message', async () => {
  const { cookie, post, state } = await open()
  for (const [name, input] of [['nothing', {}], ['toString', {}], ['addRoom', null], ['addRoom', { name: 'Lab', capacity: 0 }], ['addRoom', { name: 'x'.repeat(101), capacity: 1 }], ['setHours', { subject: 1, classes: [1], blocks: [7] }], ['setTimes', { kind: 'school', id: 1, marks: [] }]] as const) expect((await post(name, input)).status, name).toBe(400)
  expect((await post('addRoom', { name: 'Lab', capacity: 1 }, 99)).status).toBe(409)
  expect((await post('deleteRoom', { id: 99 })).status).toBe(409)
  expect((await call('/api/admin/jadwal?term=99', { cookie })).status).toBe(404)
  expect((await state()).rooms).toEqual([])
})

test('the first run gives an empty school, once', async () => {
  const { post, state } = await open()
  const { bells, terms, about, lessons } = await state()
  expect({ bells: bells.map(bell => [bell.name, weekOf(bell)]), terms: terms.map(({ name, active }) => [name, active]), about, lessons }).toEqual({ bells: [['Umum', 45]], terms: [['2026/2027 Ganjil', true]], about: { school: 'Sekolah Contoh', city: 'Bandung', firstDay: 1, load: 24, sample: false, priorities: { classGaps: 'veryImportant', teacherGaps: 'important', spread: 'important', even: 'important' } }, lessons: [] })
  expect((await post('start', { school: 'Lain', city: '', firstDay: 1, term: 'Lain', sample: 'sd' })).status).toBe(409)
})

describe('TC-40 the sample schools', () => {
  test.each(SAMPLES)('$name fits, and says what it is', async ({ id, size }) => {
    const { state } = await open(id), school = await state()
    expect(`${school.classes.length} kelas, ${school.teachers.length} guru`).toBe(size)
    expect([missing(school).length, school.about.sample]).toEqual([0, true])
    expect(checkData(school)).toEqual({ errors: [], warnings: [] })
    for (const teacher of school.teachers) {
      expect(teacherHours(school, teacher.id), teacher.name).toBeLessThanOrEqual(loadOf(school, teacher))
      expect(teacher.subjects.length, teacher.name).toBeGreaterThan(0)
    }
    const solver = createSolver(compile(school), { seed: 1, weights: weightsOf(school) })
    for (let steps = 0; steps < 100_000 && (solver.progress().placed < solver.progress().total || solver.progress().classGaps); steps += 1000) solver.run(1000)
    const { placed, total, classGaps } = solver.progress()
    expect([placed, classGaps]).toEqual([total, 0])
    expect(conflicts(solver.result())).toEqual([])
  }, 30_000)

  test('one can be loaded instead of another, and taken out, but never over data of the school', async () => {
    const { state, change } = await open('yayasan')
    await change('addDraft', { placements: [] })
    await change('loadSample', { sample: 'pesantren' })
    const now = await state()
    expect([now.classes[0]!.name, now.sites.length, now.rules.length, now.drafts, now.about.sample, now.terms.length]).toEqual(['1 Putra', 2, 1, [], true, 1])
    const { state: after } = await change('emptySchool', {})
    expect([after.classes, after.teachers, after.subjects, after.rooms, after.lessons, after.times, after.sites, after.rules, after.about!.sample, after.bells!.length, after.terms!.length]).toEqual([[], [], [], [], [], [], [], [], false, 1, 1])
    await change('loadSample', { sample: 'sd' })
    await change('emptySchool', {})
    await change('addRoom', { name: 'Aula', capacity: 1 })
    await expect(change('loadSample', { sample: 'sd' })).rejects.toThrow('Sekolah ini sudah berisi data.')
    expect((await state()).rooms.map(({ name }) => name)).toEqual(['Aula'])
  })
})

test('TC-02 periods that overlap are refused with day and period', async () => {
  const { change, state } = await open(), days = daysOf(NEW_BELL)
  days[2]![2] = { ...days[2]![2]!, start: days[2]![2]!.start - 5 }
  await expect(change('saveBell', { id: null, name: 'Pagi', days })).rejects.toThrow('Jam ke-3 hari Selasa bertabrakan dengan jam sebelumnya.')
  await expect(change('saveBell', { id: null, name: 'umum', days: daysOf(NEW_BELL) })).rejects.toThrow('Nama sudah dipakai.')
  expect((await state()).bells).toHaveLength(1)
})

test('a pattern can be saved and copied as it is stored', async () => {
  const { change, state } = await open(), [bell] = (await state()).bells
  await change('saveBell', { id: null, name: 'Salinan', days: bell!.days })
  const { bells } = await state()
  expect(bells.map(({ days }) => days)).toEqual([bell!.days, bell!.days])
  expect(planOf(bells[1]!.days)).toEqual(NEW_BELL)
})

test('TC-03 an import saves every row or none, and a known code updates its row', async () => {
  const { change, state, agus, mtk, a, b } = await small()
  const code = (await state()).teachers.find(({ id }) => id === agus)!.code
  const good = [['Agus Salim', code, 'Matematika, IPA', '18'], ['Dewi', '', '', ''], ['Budi', '', '', '']]
  const states = (answer: Answer<'importRows'>) => answer.result.rows.map(row => (row.state === 'wrong' ? [row.column, row.message] : row.state))
  expect(states(await change('importRows', { kind: 'teachers', rows: good, commit: false }))).toEqual(['changed', 'new', 'same'])
  expect((await state()).teachers.map(({ name }) => name)).toEqual(['Agus', 'Budi', 'Citra'])
  const bad = [...good, ['Eko', '', 'Sihir', '']]
  expect(states(await change('importRows', { kind: 'teachers', rows: bad, commit: false }))[3]).toEqual([2, 'Mapel "Sihir" tidak ada.'])
  await expect(change('importRows', { kind: 'teachers', rows: bad, commit: true })).rejects.toThrow('1 baris masih salah. Tidak ada yang disimpan.')
  expect((await state()).teachers).toHaveLength(3)
  await change('importRows', { kind: 'teachers', rows: good, commit: true })
  expect((await state()).teachers.find(({ id }) => id === agus)).toMatchObject({ name: 'Agus Salim', code, load: 18 })

  const lessons = [['VII-A', 'Matematika', 'Agus Salim', '3+2', ''], ['VII-A + VII-B', 'IPA', 'Budi+Dewi', '2', 'Lab'], ['VIII-A', 'IPA', '', '2', ''], ['VII-A', 'IPA', '', '2,2', '']]
  expect(states(await change('importRows', { kind: 'lessons', rows: lessons, commit: false }))).toEqual(['changed', 'new', [0, 'Kelas "VIII-A" tidak ada.'], [3, 'Blok harus ditulis seperti 2+2+1.']])
  const { state: after } = await change('importRows', { kind: 'lessons', rows: lessons.slice(0, 2), commit: true })
  expect(after.lessons).toHaveLength(5)
  expect(after.lessons!.find(lesson => lesson.subject === mtk && lesson.classes[0] === a)).toMatchObject({ blocks: [3, 2], teachers: [agus] })
  expect(after.lessons!.at(-1)).toMatchObject({ classes: [a, b], blocks: [2] })
  expect(states(await change('importRows', { kind: 'lessons', rows: lessons.slice(0, 2), commit: false }))).toEqual(['same', 'same'])

  expect(states(await change('importRows', { kind: 'classes', rows: [['VII-A', '', 'VII', 'Umum', 'Lab', 'Budi'], ['VIII-A', '', '', '', '', ''], ['VIII-B', '', '', 'Sore', '', '']], commit: false }))).toEqual(['changed', 'new', [3, 'Pola jam "Sore" tidak ada.']])
  expect(states(await change('importRows', { kind: 'subjects', rows: [['Tematik', '', 'Guru kelas'], ['IPA', '', '']], commit: false }))).toEqual(['new', 'same'])
  expect(states(await change('importRows', { kind: 'rooms', rows: [['Lapangan', '', '2'], ['Lab', '', 'banyak'], ['Lapangan', '', '']], commit: false }))).toEqual(['new', [2, 'Kapasitas harus angka 1 sampai 20.'], [0, 'Data ini muncul dua kali.']])
})

test('TC-04 a record in use stays, and one that another term uses only goes out of use', async () => {
  const { change, state, mtk, agus, lab, a, bell } = await small()
  await change('share', {})
  await change('saveSubject', { id: mtk, name: 'Matematika', code: '', color: 1, teaching: 'teacher', rooms: [lab], fixed: null })
  await expect(change('deleteTeacher', { id: agus })).rejects.toThrow('Agus masih dipakai di 2 pelajaran.')
  await expect(change('deleteRoom', { id: lab })).rejects.toThrow('Lab masih dipakai di 2 pelajaran.')
  await expect(change('deleteBell', { id: bell })).rejects.toThrow('Pola jam ini masih dipakai 2 kelas.')

  const { result: { id: next } } = await change('addTerm', { name: 'Genap', copyFrom: null })
  await change('deleteTeacher', { id: agus }, next)
  await change('deleteClass', { id: a }, next)
  expect((await state(next)).teachers.map(({ name }) => name)).toEqual(['Budi', 'Citra'])
  const old = await state()
  expect([old.teachers.length, old.classes.length, teacherHours(old, agus)]).toEqual([3, 2, 10])
  // The same name again is the same teacher.
  await change('addTeachers', { rows: [{ name: 'agus', subjects: [] }] }, next)
  expect((await state(next)).teachers.map(({ id }) => id)).toContain(agus)
})

test('a subject or class goes with its lessons, but leaves a lesson of several classes', async () => {
  const { change, mtk, ipa, a, b } = await small()
  await change('saveLesson', { id: null, subject: ipa, classes: [a, b], teachers: [], rooms: [], blocks: [2], acrossBreak: false, allRooms: false, fixed: [], note: '', together: true })
  const { state: without } = await change('deleteSubject', { id: mtk })
  expect(without.lessons!.map(({ classes }) => classes)).toEqual([[a], [b], [a, b]])
  expect((await change('deleteClass', { id: a })).state.lessons!.map(({ classes }) => classes)).toEqual([[b], [b]])
})

test('TC-05 classes with different bell patterns cannot share a lesson', async () => {
  const { change, state, a, b, ipa, bell } = await small()
  await change('saveBell', { id: null, name: 'Sore', days: daysOf({ ...NEW_BELL, start: 780 }) })
  const late = (await state()).bells[1]!.id, lesson = { id: null, subject: ipa, classes: [a, b], teachers: [], rooms: [], blocks: [2], acrossBreak: false, allRooms: false, fixed: [], note: '', together: true }
  const message = 'Kelas gabungan harus memakai pola jam yang sama.'
  await change('saveClass', { id: b, name: 'VII-B', code: '', level: 'VII', bell: late, room: null, site: null })
  await expect(change('saveLesson', lesson)).rejects.toThrow(message)
  await change('setLevelBell', { level: 'VII', bell })
  await change('saveLesson', lesson)
  await expect(change('saveClass', { id: b, name: 'VII-B', code: '', level: 'VII', bell: late, room: null, site: null })).rejects.toThrow(message)
  await change('setLevelBell', { level: 'VII', bell: late })
  expect((await state()).classes.map(item => item.bell)).toEqual([late, late])
})

test('TC-29 another teacher takes over all lessons, or those of chosen classes', async () => {
  const { change, state, agus, citra, mtk, a, b } = await small()
  await change('share', {})
  await change('setClassTeacher', { id: a, teacher: agus })
  const before = (await state()).lessons
  const { result, state: some } = await change('replaceTeacher', { from: agus, to: citra, name: '', classes: [b] })
  expect(result.lessons).toBe(1)
  expect(some.classes?.find(({ id }) => id === a)?.teacher ?? agus).toBe(agus)
  await change('replaceTeacher', { from: agus, to: null, name: 'Dewi', classes: null })
  const after = await state(), dewi = after.teachers.find(({ name }) => name === 'Dewi')!
  expect(after.lessons).toEqual(before.map(lesson => (lesson.subject === mtk ? { ...lesson, teachers: [lesson.classes[0] === b ? citra : dewi.id] } : lesson)))
  expect([dewi.subjects, after.classes.find(({ id }) => id === a)!.teacher, after.teachers.some(({ id }) => id === agus)]).toEqual([[mtk], dewi.id, true])
  await expect(change('replaceTeacher', { from: agus, to: agus, name: '', classes: null })).rejects.toThrow('Pilih guru lain sebagai pengganti.')
})

test('TC-30 a wrong split changes nothing, a new one keeps teachers and fixed times', async () => {
  const { change, post, state, mtk, a, b } = await small(), fixed = { classes: [a], times: [{ day: 1, period: 1 }], together: false }
  await change('share', {})
  await change('saveSubject', { id: mtk, name: 'Matematika', code: 'MTK', color: 0, teaching: 'teacher', rooms: [], fixed })
  const before = await state()
  expect((await post('setHours', { subject: mtk, classes: [a, b], blocks: [6, 7] })).status).toBe(400)
  expect(await state()).toEqual(before)
  const { state: after } = await change('setHours', { subject: mtk, classes: [a, b], blocks: [6, 6, 6] })
  expect(after.lessons!.filter(lesson => lesson.subject === mtk)).toEqual(before.lessons.filter(lesson => lesson.subject === mtk).map(lesson => ({ ...lesson, blocks: [6, 6, 6] })))
  expect((await change('setHours', { subject: mtk, classes: [a], blocks: [] })).state.lessons!.filter(lesson => lesson.subject === mtk).map(({ classes }) => classes)).toEqual([[b]])
})

test('a ceremony for all classes together has a fixed time, and can lose it again', async () => {
  const { change, state, a, b } = await small()
  await change('addSubjects', { items: [{ name: 'Upacara', blocks: [] }] })
  const id = (await state()).subjects.at(-1)!.id, save = { id, name: 'Upacara', code: '', color: 2, teaching: 'none' as const, rooms: [] }
  await change('saveSubject', { ...save, fixed: { classes: [a, b], times: [{ day: 1, period: 1 }], together: true } })
  const own = async () => (await state()).lessons.filter(lesson => lesson.subject === id)
  expect(await own()).toMatchObject([{ classes: [a, b], blocks: [1], fixed: [{ day: 1, period: 1 }], teachers: [] }])
  expect(missing(await state()).some(lesson => lesson.subject === id)).toBe(false)
  await change('saveSubject', { ...save, fixed: null })
  expect((await own())[0]!.fixed).toHaveLength(1)
  await change('saveSubject', { ...save, fixed: { classes: [], times: [], together: false } })
  expect((await own())[0]!.fixed).toEqual([])
})

test('a class added to a level gets its hours, and a class teacher keeps their lessons with the class', async () => {
  const { change, state, bell, mtk, agus, citra, a } = await small()
  await change('addLevel', { level: 'vii', naming: 'letters', count: 1, bell })
  const { classes, lessons } = await state()
  expect(classes.at(-1)).toMatchObject({ name: 'VII-C', level: 'VII' })
  expect(lessons.filter(lesson => lesson.classes[0] === classes.at(-1)!.id).map(({ blocks }) => blocks)).toEqual([[2, 2, 1], [2, 2]])
  await change('setClassTeacher', { id: a, teacher: agus })
  await change('saveSubject', { id: mtk, name: 'Matematika', code: '', color: 0, teaching: 'class_teacher', rooms: [], fixed: null })
  await change('setClassTeacher', { id: a, teacher: citra })
  expect((await state()).lessons.filter(lesson => lesson.subject === mtk).map(({ teachers }) => teachers)).toEqual([[citra], [], []])
})

test('sites are off until asked for, and off again with the last but one', async () => {
  const { change, state } = await small()
  await change('useSites', {})
  const { sites: [one, two], classes, rooms } = await state()
  expect([...classes, ...rooms].every(({ site }) => site === one!.id)).toBe(true)
  await expect(change('deleteSite', { id: one!.id })).rejects.toThrow('Lokasi 1 masih dipakai 2 kelas dan 1 ruang.')
  await change('deleteSite', { id: two!.id })
  const after = await state()
  expect([after.sites, after.classes.map(({ site }) => site), after.rooms.map(({ site }) => site)]).toEqual([[], [null, null], [null]])
})

test('a term copies the lessons and unavailable times of another, and goes with its name typed', async () => {
  const { change, state, agus } = await small()
  await change('share', {})
  const marks = [{ day: 3, start: 0, end: 1440, mark: 'no' as const }]
  await change('setTimes', { kind: 'teacher', id: agus, marks })
  const first = await state(), { result: { id } } = await change('addTerm', { name: '2026/2027 Genap', copyFrom: first.term })
  const copy = await state(id)
  expect(copy.lessons.map(lesson => ({ ...lesson, id: 0 }))).toEqual(first.lessons.map(lesson => ({ ...lesson, id: 0 })))
  expect(copy.times).toEqual([{ kind: 'teacher', id: agus, marks }])
  await change('deleteLesson', { id: copy.lessons[0]!.id }, id)
  expect((await state()).lessons).toEqual(first.lessons)

  await expect(change('deleteTerm', { id: first.term!, name: '2026/2027 Ganjil' })).rejects.toThrow('Semester aktif tidak bisa dihapus.')
  await change('activateTerm', { id })
  expect((await state()).term).toBe(id)
  await expect(change('deleteTerm', { id: first.term!, name: 'Ganjil' })).rejects.toThrow('Nama yang ditulis tidak sama')
  expect((await change('deleteTerm', { id: first.term!, name: '2026/2027 ganjil' })).state.terms).toHaveLength(1)
})

test('at most 1,500 lessons in a term', async () => {
  const { change, state } = await open(), bell = (await state()).bells[0]!.id
  for (const level of ['A', 'B', 'C', 'D']) await change('addLevel', { level, naming: 'numbers', count: 25, bell })
  await expect(change('addLevel', { level: 'E', naming: 'none', count: 1, bell })).rejects.toThrow('Paling banyak 100 kelas.')
  await change('addSubjects', { items: Array.from({ length: 15 }, (_, i) => ({ name: `Mapel ${i + 1}`, blocks: [1] })) })
  await expect(change('addSubjects', { items: [{ name: 'Mapel 16', blocks: [1] }] })).rejects.toThrow('Paling banyak 1500 pelajaran.')
  const { subjects, lessons } = await state()
  expect([subjects.length, lessons.length]).toEqual([15, 1500])
}, 30_000)

test('TC-16 a generated timetable is a new draft, and the others stay as they were', async () => {
  const { state, change, cookie, post } = await open('yayasan'), school = await state(), model = compile(school)
  const read = async (id: number) => (await call(`/api/admin/jadwal/draft?id=${id}`, { cookie })).json<Draft>()
  const make = async (seed: number, base: Placement[] = [], classes: number[] | null = null) => {
    const solver = createSolver(model, { seed, weights: weightsOf(school), ...keep(model, base, classes) })
    solver.run(20_000)
    return change('addDraft', { placements: placementsOf(solver.result()) })
  }
  const first = await make(1), before = await read(first.result.id)
  expect(first).toMatchObject({ result: { left: 0 }, state: { drafts: [{ name: 'Draf 1', status: 'draft', revision: 1 }] } })
  expect(statusOf(school, openTimetable(model, before.placements))).toMatchObject({ clashes: 0, text: 'Jadwal lengkap' })

  // Only the first class again: the other classes and the first draft keep their places.
  const own = school.classes[0]!.id, second = await make(2, before.placements, [own]), after = await read(second.result.id)
  const others = ({ placements }: Draft) => placements.filter(({ lesson }) => !school.lessons.find(({ id }) => id === lesson)!.classes.every(id => id === own))
  expect(others(after)).toEqual(others(before))
  expect(after.placements).not.toEqual(before.placements)
  expect(await read(first.result.id)).toEqual(before)
  expect((await state()).drafts.map(({ name }) => name)).toEqual(['Draf 2', 'Draf 1'])

  // A lesson that is gone meanwhile is left out; what no page sends is refused.
  await change('deleteLesson', { id: before.placements[0]!.lesson })
  expect((await change('addDraft', { placements: before.placements })).result.left).toBeGreaterThan(0)
  expect((await post('addDraft', { placements: [{ ...before.placements[0], day: 9 }] })).status).toBe(400)
})

test('drafts are renamed, copied, and deleted; at most 30 in a term', async () => {
  const { state, change, post, cookie } = await open()
  const { result: { id } } = await change('addDraft', { placements: [] })
  await change('renameDraft', { id, name: 'Utama' })
  await change('copyDraft', { id })
  expect((await state()).drafts.map(({ name }) => name)).toEqual(['Salinan Utama', 'Utama'])
  expect(await (await post('renameDraft', { id, name: ' ' })).json()).toEqual({ error: 'Nama wajib diisi.' })
  await change('deleteDraft', { id })
  expect((await call(`/api/admin/jadwal/draft?id=${id}`, { cookie })).status).toBe(404)
  expect((await post('copyDraft', { id })).status).toBe(409)
  for (let n = 1; n < 30; n++) await change('addDraft', { placements: [] })
  expect(await (await post('addDraft', { placements: [] })).json()).toEqual({ error: 'Paling banyak 30 draf per semester. Hapus yang tidak dipakai.' })
  expect((await change('emptySchool', {})).state.drafts).toEqual([])
})

test('the priorities of the soft rules are settings', async () => {
  const { state, change } = await open()
  expect(weightsOf(await state())).toEqual(WEIGHTS)
  await change('setPriority', { rule: 'teacherGaps', value: 'ignore' })
  expect(weightsOf(await state())).toEqual({ ...WEIGHTS, teacherGaps: 0 })
})

test('TC-39 rules of the school are kept per term, and follow what is deleted', async () => {
  const { change, state, mtk, ipa, a, b, agus } = await small(), blank = { id: null, strict: true, subjects: [], classes: [], teachers: [], edge: 'first' as const, n: 0 }
  await expect(change('saveRule', { ...blank, kind: 'apart', subjects: [mtk] })).rejects.toThrow('Pilih paling sedikit dua mapel.')
  await expect(change('saveRule', { ...blank, kind: 'together', subjects: [mtk], classes: [a] })).rejects.toThrow('Pilih paling sedikit dua kelas.')
  await expect(change('saveRule', { ...blank, kind: 'only', subjects: [mtk] })).rejects.toThrow('Tulis paling sedikit 1 jam.')
  await expect(change('saveRule', { ...blank, kind: 'only', subjects: [9999], n: 2 })).rejects.toThrow('Data ini sudah dihapus.')
  // What a kind does not use is left out.
  await change('saveRule', { ...blank, kind: 'apart', subjects: [mtk, ipa], teachers: [agus], n: 5 })
  await expect(change('saveRule', { ...blank, kind: 'apart', subjects: [mtk, ipa] })).rejects.toThrow('Aturan ini sudah ada.')
  await change('saveRule', { ...blank, kind: 'only', subjects: [mtk, ipa], classes: [a], edge: 'last', n: 2 })
  await change('saveRule', { ...blank, kind: 'together', subjects: [mtk], classes: [a, b] })
  const { rules } = (await change('saveRule', { ...blank, kind: 'patterns', teachers: [agus], n: 0 })).state
  expect(rules!.map(({ kind, subjects, classes, teachers, n }) => [kind, subjects, classes, teachers, n])).toEqual([['apart', [mtk, ipa], [], [], 0], ['only', [mtk, ipa], [a], [], 2], ['together', [mtk], [a, b], [], 0], ['patterns', [], [], [agus], 0]])
  await change('saveRule', { ...rules![1]!, strict: false })

  // Another term gets its own copy; deleting there leaves this one alone, except for a record that no term uses any more: Agus has no lessons.
  const { result: { id: next } } = await change('addTerm', { name: 'Genap', copyFrom: (await state()).term })
  expect((await state(next)).rules.map(({ kind, strict }) => [kind, strict])).toEqual([['apart', true], ['only', false], ['together', true], ['patterns', true]])
  await change('deleteSubject', { id: mtk }, next)
  await change('deleteTeacher', { id: agus }, next)
  expect((await state(next)).rules.map(({ kind, subjects }) => [kind, subjects])).toEqual([['only', [ipa]]])
  await change('deleteClass', { id: a }, next)
  expect((await state(next)).rules).toEqual([])
  expect((await state()).rules.map(({ kind, subjects }) => [kind, subjects])).toEqual([['apart', [mtk, ipa]], ['only', [mtk, ipa]], ['together', [mtk]]])

  const [first] = (await state()).rules
  expect((await change('deleteRule', { id: first!.id })).state.rules).toHaveLength(2)
  await expect(change('saveRule', first!)).rejects.toThrow('Aturan ini sudah dihapus.')
  await change('emptySchool', {})
  expect((await state()).rules).toEqual([])
})

describe('saving a draft from the board', () => {
  async function drafted() {
    const app = await small(), { state, change, cookie } = app, school = await state(), solver = createSolver(compile(school), { seed: 1 })
    solver.run(5_000)
    const placements = placementsOf(solver.result()), { result: { id } } = await change('addDraft', { placements })
    return { ...app, id, placements, read: async () => (await call(`/api/admin/jadwal/draft?id=${id}`, { cookie })).json<Draft>() }
  }

  test('TC-17 a save with an old revision is refused and changes nothing', async () => {
    const { change, post, read, id, placements } = await drafted(), locked = placements.map(item => ({ ...item, locked: true }))
    const answer = await change('saveDraft', { id, revision: 1, placements: locked })
    expect(answer).toMatchObject({ result: { revision: 2, clashes: 0 }, state: { drafts: [{ id, revision: 2 }] } })
    const response = await post('saveDraft', { id, revision: 1, placements })
    expect([response.status, await response.json()]).toEqual([409, { error: 'Draf ini sudah diubah di tempat lain. Muat ulang untuk melanjutkan.' }])
    expect(await read()).toEqual({ id, revision: 2, placements: locked })
  })

  test('TC-18 a save with an unknown lesson, period, or room, or a block twice, is refused', async () => {
    const { post, read, id, placements } = await drafted(), before = await read(), [first, ...rest] = placements
    for (const wrong of [{ lesson: 9999 }, { block: 9 }, { day: 7 }, { period: 24 }, { room: 9999 }, { length: first!.length + 1 }]) {
      const response = await post('saveDraft', { id, revision: 1, placements: [{ ...first!, ...wrong }, ...rest] })
      expect([wrong, response.status]).toEqual([wrong, 409])
    }
    expect((await post('saveDraft', { id, revision: 1, placements: [first!, ...placements] })).status).toBe(409)
    expect(await read()).toEqual(before)
  })

  test('TC-19 a lesson whose blocks changed is not placed in the draft; TC-29 a new teacher keeps every place, and new clashes are found', async () => {
    const { state, change, read, id, placements } = await drafted(), before = await state(), [first] = placements, own = before.lessons.find(item => item.id === first!.lesson)!
    await change('saveLesson', { ...own, blocks: [first!.length + 1], fixed: [], together: false })
    const after = await state(), { placements: kept } = await read()
    expect(kept).toEqual(placements)
    const timetable = openTimetable(compile(after), kept)
    expect(placementsOf(timetable)).toEqual(placements.filter(({ lesson }) => lesson !== own.id))
    // The board saves what is left of it.
    expect((await change('saveDraft', { id, revision: 1, placements: placementsOf(timetable) })).result.clashes).toBe(0)

    await change('share', {})
    const { lessons, teachers } = await state(), at = (item: Placement) => item.day * 100 + item.period, { placements: now } = await read()
    // Two lessons of different classes at the same time, given to one teacher.
    const pair = now.flatMap(a => now.filter(b => b.lesson !== a.lesson && at(a) === at(b)).map(b => [a, b] as const))[0]!
    const teacher = teachers[0]!.id
    for (const { lesson } of pair) await change('setLessonTeacher', { id: lesson, teacher })
    expect(lessons.length).toBeGreaterThan(1)
    expect((await read()).placements).toEqual(now)
    expect((await change('saveDraft', { id, revision: 2, placements: now })).result.clashes).toBeGreaterThan(0)
  })
})
