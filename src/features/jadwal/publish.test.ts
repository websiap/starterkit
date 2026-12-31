import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, test } from 'vitest'
import { accountSession, call } from '../../../tests/helpers'
import { differences, type Side } from './compare'
import type { Draft, Published } from './contract'
import { missing } from './data'
import { compile, open, placementsOf, type Placement } from './rules'
import { createSolver } from './solver'
import { freeze, publicOf } from './publish'
import { start } from './testing/app'
import { lesson, school, teacher } from './testing/state'

/** The sample school with a complete timetable as a draft. */
async function drafted() {
  const app = await start('yayasan'), { state, change, post, cookie } = app
  const solver = createSolver(compile(await state()), { seed: 1 })
  solver.run(20_000)
  const placements = placementsOf(solver.result()), { result: { id } } = await change('addDraft', { placements })
  const read = async (draft: number) => (await call(`/api/admin/jadwal/draft?id=${draft}`, { cookie })).json<Draft>()
  /** Publishes, agreeing to whatever is missing. */
  const publish = async (draft: number, name = 'Jadwal') => {
    const now = await state(), { placements, revision } = await read(draft), timetable = open(compile(now), placements)
    return post('publishDraft', { id: draft, revision, name, left: timetable.at.filter(s => s < 0).length, noTeacher: missing(now).length })
  }
  return { ...app, id, placements, read, publish }
}
/** The timetable in the public page; a status when there is no page. */
async function visit(code: string): Promise<Published | null | number> {
  const response = await call(`/j/${code}`)
  if (response.status !== 200) return response.status
  return JSON.parse(/<script id="jadwal-data"[^>]*>(.*?)<\/script>/s.exec(await response.text())![1]!)
}

test('TC-20 publishing is refused with a conflict; else it archives the timetable before it in the same write', async () => {
  const { id, placements, state, change, post, publish, read } = await drafted()
  // Two lessons of one class at the same time.
  const { lessons } = await state(), own = (item: Placement) => lessons.find(({ id }) => id === item.lesson)!.classes[0]
  const [first] = placements, other = placements.find(item => item.lesson !== first!.lesson && item.length === first!.length && own(item) === own(first!))!
  const clash = placements.map(item => (item === other ? { ...item, day: first!.day, period: first!.period } : item))
  const { result: { id: bad } } = await change('addDraft', { placements: clash })
  const refused = await publish(bad)
  expect([refused.status, (await refused.json<{ error: string }>()).error]).toEqual([409, expect.stringMatching(/^Masih ada \d+ bentrok\. Selesaikan dulu di papan\.$/)])
  expect((await state()).drafts.every(({ status }) => status === 'draft')).toBe(true)

  // It gets its name in the same write.
  const nameless = await publish(id, ' ')
  expect([nameless.status, (await nameless.json<{ error: string }>()).error]).toEqual([409, 'Tulis nama jadwalnya.'])
  expect((await publish(id, 'Jadwal Ganjil')).status).toBe(200)
  await change('copyDraft', { id })
  const second = (await state()).drafts[0]!
  expect((await publish(second.id, 'Jadwal Ramadan')).status).toBe(200)
  expect((await state()).drafts.filter(({ status }) => status !== 'draft').map(({ name }) => name)).toEqual(['Jadwal Ramadan', 'Jadwal Ganjil'])
  expect((await state()).drafts.filter(({ status }) => status !== 'draft').map(({ id, status }) => [id, status])).toEqual([[second.id, 'published'], [id, 'archived']])

  // It is frozen: no changes, no second time, no deleting while it is in effect.
  const { revision } = await read(second.id)
  for (const [name, input] of [['saveDraft', { id: second.id, revision, placements: [] }], ['publishDraft', { id: second.id, revision, name: 'Jadwal', left: 0, noTeacher: 0 }], ['deleteDraft', { id: second.id }]] as const) expect((await post(name, input)).status, name).toBe(409)
  await change('deleteDraft', { id })
  expect((await state()).drafts.find(item => item.id === id)).toBeUndefined()
})

test('publishing something else than what the person agreed to is refused', async () => {
  const { id, placements, change, post } = await drafted()
  const { result } = await change('addDraft', { placements: placements.slice(3) })
  expect(await (await post('publishDraft', { id: result.id, revision: 1, name: 'Jadwal', left: 0, noTeacher: 0 })).json()).toEqual({ error: 'Data sekolah sudah diubah di tempat lain. Muat ulang untuk melanjutkan.' })
  expect((await post('publishDraft', { id, revision: 2, name: 'Jadwal', left: 0, noTeacher: 0 })).status).toBe(409)
  expect((await post('publishDraft', { id: result.id, revision: 1, name: 'Jadwal', left: 3, noTeacher: 0 })).status).toBe(200)
})

test('TC-19 a published timetable does not change with the data, and a subject or class it has cannot be deleted', async () => {
  const { id, placements, state, change, post, publish, read } = await drafted()
  await publish(id)
  const link = (await state()).link!, before = await read(id), page = await visit(link.code)
  const { lessons, subjects, classes, teachers } = await state(), own = lessons.find(item => item.id === placements[0]!.lesson)!
  await change('saveLesson', { ...own, blocks: [placements[0]!.length + 1], fixed: [], together: false })
  const { id: teacherId, name, code, load, maxPerDay, subjects: taught } = teachers[0]!
  await change('saveTeacher', { id: teacherId, name: `${name} Baru`, code, load, maxPerDay, subjects: taught })
  expect(await read(id)).toEqual(before)
  expect(await visit(link.code)).toEqual(page)

  for (const [change, item] of [['deleteSubject', subjects.find(item => item.id === own.subject)!], ['deleteClass', classes[0]!]] as const) {
    expect(await (await post(change, { id: item.id })).json()).toEqual({ error: `${item.name} masih ada di jadwal yang terbit. Kosongkan jamnya dan terbitkan jadwal baru dulu, baru ${item.name} bisa dihapus.` })
  }
  await change('addSubjects', { items: [{ name: 'Catur', blocks: [1] }] })
  await change('deleteSubject', { id: (await state()).subjects.find(({ name }) => name === 'Catur')!.id })

  // As a draft it follows the data again, without what is gone.
  const { result } = await change('copyDraft', { id }), copy = await read(result.id), gone = placements.filter(({ lesson }) => lesson === own.id).length
  expect(result.left).toBe(gone)
  expect(copy.snapshot).toBeUndefined()
  expect(copy.placements).toHaveLength(placements.length - gone)
})

test('TC-01, TC-21 a member and the public link get the published timetable, and only names and times', async () => {
  const { cookie, id, state, change, publish, placements } = await drafted(), member = await accountSession(cookie, 'guru', 'member')
  const published = async (cookie: string) => (await call('/api/jadwal', { cookie })).json<Published | null>()
  expect((await call('/api/jadwal')).status).toBe(401)
  expect(await published(member)).toBeNull()
  expect((await state()).link).toBeNull()

  const { teachers, lessons } = await state()
  await change('setTimes', { kind: 'teacher', id: teachers[0]!.id, marks: [{ day: 7, start: 0, end: 60, mark: 'no' }] })
  await change('saveLesson', { ...lessons[0]!, note: 'RAHASIA', together: false })
  expect((await publish(id)).status).toBe(200)
  const { code } = (await state()).link!, page = await visit(code) as Published
  expect(code).toMatch(/^[a-z2-9]{16}$/)
  expect(await published(member)).toEqual(page)
  expect(page).toMatchObject({ school: 'Sekolah Contoh', term: '2026/2027 Ganjil' })
  expect(page.cards).toHaveLength(placements.length)
  expect(Object.keys(page).sort()).toEqual(['breaks', 'cards', 'city', 'classes', 'days', 'publishedAt', 'rooms', 'school', 'subjects', 'teachers', 'term'])
  const keys = (list: object[]) => [...new Set(list.flatMap(item => Object.keys(item)))].sort()
  expect([page.teachers, page.rooms, page.classes, page.subjects, page.cards].map(keys)).toEqual([['id', 'name'], ['id', 'name'], ['bell', 'id', 'name'], ['color', 'id', 'name'], ['classes', 'day', 'end', 'length', 'period', 'rooms', 'start', 'subject', 'teachers']])
  expect(JSON.stringify(page)).not.toContain('RAHASIA')
  const response = await call(`/j/${code}`)
  expect([response.headers.get('X-Robots-Tag'), response.headers.get('Cache-Control')]).toEqual(['noindex, nofollow', 'no-store'])

  // A member still sees nothing of the administration.
  for (const path of ['/api/admin/jadwal', `/api/admin/jadwal/draft?id=${id}`]) expect((await call(path, { cookie: member })).status).toBe(403)

  // Off, on, renewed.
  await change('setLink', { enabled: false })
  expect(await visit(code)).toBe(404)
  expect(await published(member)).toEqual(page)
  await change('setLink', { enabled: true })
  expect(await visit(code)).toEqual(page)
  const { code: next } = (await change('renewLink', {})).state.link!
  expect([await visit(code), await visit(next)]).toEqual([404, page])
  expect(await visit('x'.repeat(16))).toBe(404)

  // The link shows the active term, also one without a timetable.
  const { result: { id: term } } = await change('addTerm', { name: 'Genap', copyFrom: null })
  await change('activateTerm', { id: term })
  expect(await visit(next)).toBeNull()
  expect(await published(member)).toBeNull()
})

test('TC-22 a visit after the first reads no rows', async () => {
  const { id, state, publish } = await drafted()
  await publish(id)
  const { code } = (await state()).link!, first = await visit(code)
  await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (_, { storage: { sql } }) => {
    const exec = sql.exec.bind(sql), asked: string[] = []
    Object.defineProperty(sql, 'exec', { configurable: true, value: (query: string, ...params: SqlStorageValue[]) => { asked.push(query); return exec(query, ...params) } })
    try {
      expect(await visit(code)).toEqual(first)
      expect(asked).toEqual([])
      await state()
      expect(asked.length).toBeGreaterThan(0) // the spy works
    } finally { Reflect.deleteProperty(sql, 'exec') }
  })
})

test('names in the page cannot close its data', async () => {
  const { state, change, id, publish } = await drafted(), { id: room, code, capacity, site } = (await state()).rooms[0]!, name = '</script><b>x'
  await change('saveRoom', { id: room, name, code, capacity, site })
  await publish(id)
  expect((await visit((await state()).link!.code) as Published).rooms.map(({ name }) => name)).toContain(name)
})

const at = (lesson: number, day: number, period: number, more: Partial<Placement> = {}): Placement => ({ lesson, block: 0, length: 1, day, period, room: null, locked: false, ...more })

test('the public timetable has breaks, home rooms, and only the names that it uses', () => {
  const state = school({ rooms: [{ id: 5, name: 'Ruang 1', code: 'R1', capacity: 1, site: null }, { id: 6, name: 'Lab', code: 'L', capacity: 1, site: null }], teachers: [teacher(1), teacher(2)], lessons: [lesson(1, [2], { teachers: [2] }), lesson(2, [1])] })
  state.classes[0]!.room = 5
  const page = publicOf(freeze(state), [at(1, 1, 3, { length: 2 })], 'now')
  expect(page.cards).toMatchObject([{ day: 1, period: 3, length: 2, subject: 1, classes: [1], teachers: [2], rooms: [5] }])
  expect([page.teachers, page.rooms, page.classes, page.subjects].map(list => list.map(({ id }) => id))).toEqual([[2], [5], [1], [1]])
  expect(page.breaks.length).toBeGreaterThan(0)
})

test('comparing names the lessons that differ, and how', () => {
  const rooms = [{ id: 5, name: 'Lab 1', code: 'A', capacity: 1, site: null }, { id: 6, name: 'Lab 2', code: 'B', capacity: 1, site: null }], own = { rooms: [5, 6] }
  const state = school({ rooms, teachers: [teacher(1), teacher(2)], lessons: [lesson(1, [1, 1]), lesson(2, [2], { classes: [2] }), lesson(3, [1], { ...own, classes: [3] }), lesson(4, [1], { classes: [2], teachers: [1] }), lesson(5, [1], { classes: [3] })] })
  const later = { ...state, lessons: [...state.lessons.slice(0, 3), { ...state.lessons[3]!, teachers: [2] }, lesson(6, [1], { subject: 2 })] }
  const side = (state: Side['state'], placements: Placement[]): Side => ({ state, timetable: open(compile(state), placements) })
  const a = side(state, [at(1, 1, 1), at(1, 2, 1, { block: 1 }), at(2, 1, 1, { length: 2 }), at(3, 1, 1, { room: 5 }), at(4, 3, 1), at(5, 4, 1)])
  // The two blocks of lesson 1 changed places, which changes nothing.
  const b = side(later, [at(1, 2, 1), at(1, 1, 1, { block: 1 }), at(3, 1, 1, { room: 6 }), at(4, 3, 1), at(6, 5, 2)])
  expect(differences(a, b).map(({ name, a, b }) => [name, a, b])).toEqual([
    ['Matematika VII-2', 'Senin jam 1–2', '1 pertemuan belum mendapat tempat'], ['Matematika VII-3', 'Senin jam 1 (Lab 1)', 'Senin jam 1 (Lab 2)'], ['Matematika VII-2', 'Guru 1', 'Guru 2'],
    ['Matematika VII-3', 'Kamis jam 1', 'tidak ada'], ['IPA VII-1', 'tidak ada', 'Jumat jam 2'],
  ])
  expect(differences(a, a)).toEqual([])
})
