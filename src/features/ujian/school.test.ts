// Participants, exams, and sessions as a school's staff manage them (SPEC 5 and 7).
import { describe, expect, it } from 'vitest'
import { accountSession } from '../../../tests/helpers'
import type { ExamPage, ImportedRow, LoginCard, ParticipantRow, SessionNotes, SessionRow } from './contract'
import { Browser, at, bootstrapAdmin, call, db, inDb, json, makeExam, makeSession, ok, setup } from './testing'

const api = (cookie: string) => ({
  get: (path: string) => call(`/api/ujian/${path}`, { cookie }),
  send: (method: string, path: string, body?: unknown) => call(`/api/ujian/${path}`, { method, body: method === 'GET' || method === 'DELETE' ? undefined : body ?? {}, cookie }),
})
const idOf = (name: string) => inDb(({ storage }) => storage.sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', name).one().id)
const error = async (response: Response | Promise<Response>) => { const done = await response; return [done.status, (await done.json<{ error?: string }>()).error] }
const add = async (admin: number, number: string, more: Record<string, unknown> = {}) => ok(await db().ujianParticipantCreate(admin, { number, name: `Siswa ${number}`, ...more }))
const page = async (cookie: string, exam: number) => json<ExamPage>(api(cookie).get(`exams/${exam}`))
const end = (id: number) => inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_sessions SET ends_at = ? WHERE id = ?', at(-1), id) })

describe('participants', () => {
  it('shows PINs to admins only, and lets only admins change anything (TC-04)', async () => {
    const { cookie, user } = await bootstrapAdmin(), teacher = await accountSession(cookie, 'guru', 'member')
    const { id, pin } = await add(user.id, 'A-1')
    expect((await json<{ items: ParticipantRow[] }>(api(cookie).get('participants'))).items[0]).toMatchObject({ id, pin, active: true })
    const seen = await (await api(teacher).get('participants')).text()
    expect(seen).toContain('Siswa A-1')
    expect(seen).not.toContain('pin')
    expect(seen).not.toContain(pin)
    for (const [method, path, body] of [['POST', 'participants', { number: '2', name: 'B' }], ['PUT', `participants/${id}`, { name: 'B' }], ['POST', `participants/${id}/pin`, {}], ['DELETE', `participants/${id}`, undefined], ['PATCH', 'participants', { ids: [id], active: false }], ['POST', 'participants/import', { rows: [{ number: '3', name: 'C' }] }], ['POST', 'groups', { name: 'X' }]] as const)
      expect((await api(teacher).send(method, path, body)).status, `${method} ${path}`).toBe(403)
  })

  it('gives login cards to admins only, of one group or some people, without the inactive (TC-04)', async () => {
    const { cookie, user } = await bootstrapAdmin(), teacher = await accountSession(cookie, 'guru', 'member'), group = ok(await db().ujianGroupSave(user.id, { name: 'X IPA 1' })).id
    const a = await add(user.id, '1', { name: 'Zaki' }), b = await add(user.id, '2', { name: 'Ani', group_id: group }), c = await add(user.id, '3', { name: 'Budi', group_id: group }), off = await add(user.id, '4', { group_id: group })
    await db().ujianParticipantUpdate(user.id, off.id, { active: false })
    const refused = await api(teacher).get('participants/cards'), text = await refused.text()
    expect(refused.status).toBe(403)
    for (const { pin } of [a, b, c]) expect(text).not.toContain(pin)
    const cards = async (query = '') => (await json<{ cards: LoginCard[] }>(api(cookie).get(`participants/cards${query}`))).cards
    expect(await cards()).toEqual([{ id: a.id, number: '1', name: 'Zaki', group: '', pin: a.pin }, { id: b.id, number: '2', name: 'Ani', group: 'X IPA 1', pin: b.pin }, { id: c.id, number: '3', name: 'Budi', group: 'X IPA 1', pin: c.pin }])
    expect((await cards(`?kelas=${group}`)).map(card => card.name)).toEqual(['Ani', 'Budi'])
    expect((await cards(`?pilih=${c.id},${off.id},x`)).map(card => card.name)).toEqual(['Budi'])
    expect(await cards('?pilih=')).toEqual([])
  })

  it('searches, filters, moves, and renews', async () => {
    const { cookie, user } = await bootstrapAdmin(), staff = api(cookie), group = ok(await db().ujianGroupSave(user.id, { name: 'X IPA 1' })).id
    const a = await add(user.id, '1'), b = await add(user.id, '2', { name: 'Zaki', group_id: group })
    const list = async (query: string) => (await json<{ items: ParticipantRow[] }>(staff.get(`participants?${query}`))).items.map(row => row.number)
    expect(await list('q=zak')).toEqual(['2'])
    expect(await list(`group=${group}`)).toEqual(['2'])
    expect(await list('group=none')).toEqual(['1'])
    expect(await json(staff.send('PATCH', 'participants', { ids: [a.id, b.id], group_id: group }))).toEqual({ changed: 2 })
    expect(await json(staff.get('groups'))).toEqual({ groups: [{ id: group, name: 'X IPA 1', participants: 2 }] })
    const { pin } = await json<{ pin: string }>(staff.send('POST', `participants/${a.id}/pin`))
    expect((await new Browser().login('1', a.pin)).status).toBe(pin === a.pin ? 200 : 403)
    expect((await new Browser().login('1', pin)).status).toBe(200)
    expect(await error(staff.send('PUT', `participants/${a.id}`, { number: '2' }))).toEqual([409, 'Nomor sudah dipakai.'])
    expect((await staff.send('DELETE', `groups/${group}`)).status).toBe(200)
    expect(await list('group=none')).toEqual(['1', '2'])
  })

  it('imports: new groups, known numbers without a new PIN, doubled numbers (TC-06)', async () => {
    const { cookie, user } = await bootstrapAdmin(), staff = api(cookie)
    const { pin } = await add(user.id, 'a1')
    const rows = [{ number: 'A1', name: 'Ani Baru', group: 'XI-1' }, { number: 'A2', name: 'Beni', group: 'xi-1' }, { number: 'A2', name: 'Citra' }, { number: 'A 3', name: 'Dedi' }, { number: 'A4', name: '' }]
    const preview = await json<{ rows: ImportedRow[]; groups: string[] }>(staff.send('POST', 'participants/import', { rows }))
    expect(preview.rows).toEqual([{ state: 'changed' }, { state: 'new' }, { state: 'wrong', field: 'number', message: 'Nomor ini muncul dua kali di berkas.' },
      { state: 'wrong', field: 'number', message: 'Nomor hanya boleh berisi huruf, angka, tanda hubung, titik, dan garis miring.' }, { state: 'wrong', field: 'name', message: 'Nama wajib diisi.' }])
    expect(preview.groups).toEqual(['XI-1'])
    expect((await json<{ total: number }>(staff.get('participants'))).total).toBe(1)
    expect((await staff.send('POST', 'participants/import', { rows, commit: true })).status).toBe(400)
    expect((await staff.send('POST', 'participants/import', { rows: rows.slice(0, 2), commit: true })).status).toBe(200)
    const { items } = await json<{ items: ParticipantRow[] }>(staff.get('participants?sort=number'))
    expect(items.map(({ number, name, group_name }) => [number, name, group_name])).toEqual([['a1', 'Ani Baru', 'XI-1'], ['A2', 'Beni', 'XI-1']])
    expect(items[0]!.pin).toBe(pin)
    expect(items[1]!.pin).toMatch(/^\d{6}$/)
    expect((await json<{ rows: ImportedRow[] }>(staff.send('POST', 'participants/import', { rows: [{ number: 'A1', name: 'Ani Baru' }] }))).rows).toEqual([{ state: 'same' }])
  })

  it('keeps somebody with attempts, and refuses the login of an inactive one (TC-07)', async () => {
    const { admin, exam } = await setup(), staff = api(admin.cookie), { id, pin } = await add(admin.id, '1'), free = await add(admin.id, '2')
    const session = await makeSession(admin.id, exam, { name: 'S', entry: 'registered', participants: [id] }), browser = new Browser()
    await browser.login('1', pin)
    await browser.begin(session.code, {})
    expect(await error(staff.send('DELETE', `participants/${id}`))).toEqual([409, 'Siswa ini punya hasil ujian. Nonaktifkan saja.'])
    expect((await staff.send('DELETE', `participants/${free.id}`)).status).toBe(200)
    expect((await staff.send('PUT', `participants/${id}`, { active: false })).status).toBe(200)
    expect(await error(new Browser().login('1', pin))).toEqual([403, 'Akun peserta ini tidak aktif. Hubungi panitia.'])
    expect((await browser.call('me')).status).toBe(401)
  })
})

describe('exams', () => {
  it('keeps a published exam as it was, takes result settings, and refuses the others (TC-11, TC-46)', async () => {
    const { admin, exam, questions, bank } = await setup(), staff = api(admin.cookie), before = (await page(admin.cookie, exam)).items
    ok(await db().ujianQuestionSave(admin.id, bank, { type: 'essay', body: 'Diubah', points: 9, content: { rubric: '' } }, questions[8]))
    ok(await db().ujianQuestionDelete(admin.id, bank, questions[0]!))
    ok(await db().ujianBankDelete(admin.id, bank))
    expect((await page(admin.cookie, exam)).items).toEqual(before)
    expect((await staff.send('PUT', `exams/${exam}`, { settings: { release: 'submit', pass: 75 } })).status).toBe(200)
    expect(await error(staff.send('PUT', `exams/${exam}`, { settings: { minutes: 30 } }))).toEqual([409, 'Setelah terbit, hanya pengaturan hasil yang bisa diubah.'])
    expect((await page(admin.cookie, exam)).exam.settings).toMatchObject({ release: 'submit', pass: 75, minutes: 90 })
  })

  it('arranges a draft, goes back to one, and is hidden from other teachers', async () => {
    const { admin, exam, questions, session } = await setup(), staff = api(admin.cookie), draft = ok(await db().ujianExamCreate(admin.id, { title: 'Draf' })).id
    ok(await db().ujianExamAdd(admin.id, draft, questions.slice(0, 3)))
    expect((await staff.send('PUT', `exams/${draft}/questions`, { ids: [questions[2], questions[0], 999] })).status).toBe(200)
    expect((await page(admin.cookie, draft)).items.map(item => item.id)).toEqual([questions[2], questions[0]])
    expect(await error(staff.send('POST', `exams/${exam}/unpublish`))).toEqual([409, 'Ujian ini punya 1 sesi. Hapus sesinya dulu.'])
    expect((await staff.send('DELETE', `sessions/${session.id}`)).status).toBe(200)
    expect((await staff.send('POST', `exams/${exam}/unpublish`)).status).toBe(200)
    expect((await page(admin.cookie, exam))).toMatchObject({ exam: { status: 'draft' }, items: { length: 9 } })
    expect((await staff.send('POST', `exams/${exam}/publish`)).status).toBe(200)

    const teacher = api(await accountSession(admin.cookie, 'guru', 'member')), other = await makeSession(admin.id, exam)
    expect(await json(teacher.get('exams'))).toEqual({ exams: [] })
    for (const [method, path, body] of [['GET', `exams/${exam}`], ['PUT', `exams/${exam}/questions`, { ids: [] }], ['POST', `exams/${exam}/unpublish`, {}], ['POST', `exams/${exam}/archive`, {}], ['POST', `exams/${exam}/delete`, {}], ['POST', `exams/${exam}/sessions/notes`, {}],
      ['PUT', `sessions/${other.id}`, {}], ['DELETE', `sessions/${other.id}`], ['POST', `sessions/${other.id}/close`, {}], ['POST', `sessions/${other.id}/makeup`, {}], ['GET', `sessions/${other.id}/why?number=1`]] as const)
      expect((await teacher.send(method, path, body)).status, `${method} ${path}`).toBe(404)
  })

  it('archives, and deletes an exam with results only for an admin who types its title', async () => {
    const { admin, questions } = await setup(), teacher = await accountSession(admin.cookie, 'guru', 'member'), mine = api(teacher), me = await idOf('guru')
    const bank = (await json<{ id: number }>(mine.send('POST', 'banks', { name: 'B', subject: '' }))).id
    const own = ok(await db().ujianQuestionSave(me, bank, { type: 'essay', body: 'Soal', points: 1, content: { rubric: '' } })).id
    const exam = await makeExam(me, [own]), session = await makeSession(me, exam)
    expect(questions).toHaveLength(9)
    await new Browser().begin(session.code)
    expect(await error(mine.send('POST', `exams/${exam}/unpublish`))).toEqual([409, 'Ujian ini sudah dikerjakan, jadi soalnya tidak bisa diubah.'])
    expect(await error(mine.send('POST', `exams/${exam}/archive`, { on: true }))).toEqual([409, 'Masih ada sesi yang berjalan atau akan datang. Tutup atau hapus dulu.'])
    expect(await error(mine.send('DELETE', `sessions/${session.id}`))).toEqual([409, 'Sesi ini sudah dikerjakan, jadi tidak bisa dihapus.'])
    expect(await json(mine.send('POST', `sessions/${session.id}/close`))).toEqual({ submitted: 1 })
    expect((await mine.send('POST', `exams/${exam}/archive`, { on: true })).status).toBe(200)
    expect((await mine.send('POST', `exams/${exam}/delete`)).status).toBe(403)
    expect((await api(admin.cookie).send('POST', `exams/${exam}/delete`, { title: 'Ujian' })).status).toBe(400)
    expect((await api(admin.cookie).send('POST', `exams/${exam}/delete`, { title: 'Ujian IPA' })).status).toBe(200)
    expect(await inDb(({ storage }) => storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM ujian_attempts').one().n)).toBe(0)
  })
})

describe('sessions', () => {
  const people = async (admin: number) => {
    const group = ok(await db().ujianGroupSave(admin, { name: 'XI-1' })).id
    return { group, a: await add(admin, '1', { name: 'Ani', group_id: group }), b: await add(admin, '2', { name: 'Beni', group_id: group }), c: await add(admin, '3', { name: 'Citra' }) }
  }

  it('refuses a second open session of an exam for the same participant, by name (TC-13)', async () => {
    const { admin, exam } = await setup(), { group, a, c } = await people(admin.id), staff = api(admin.cookie)
    const first = await makeSession(admin.id, exam, { entry: 'registered', groups: [group] }), body = { name: 'Dua', entry: 'registered', starts_at: at(60), ends_at: at(240) }
    expect(await error(staff.send('POST', `exams/${exam}/sessions`, { ...body, participants: [a.id, c.id] }))).toEqual([409, '1 siswa sudah ada di sesi lain ujian ini: Ani.'])
    expect(await json<SessionNotes>(staff.send('POST', `exams/${exam}/sessions/notes`, { ...body, participants: [a.id, c.id] }))).toMatchObject({ expected: 2, taken: ['Ani'] })
    const second = await json<{ id: number }>(staff.send('POST', `exams/${exam}/sessions`, { ...body, participants: [c.id] }))
    expect((await staff.send('PUT', `sessions/${second.id}`, { ...body, participants: [a.id] })).status).toBe(409)
    await end(first.id)
    expect((await staff.send('PUT', `sessions/${second.id}`, { ...body, participants: [a.id] })).status).toBe(200)
  })

  it('makes a makeup session with exactly those who never started (TC-14)', async () => {
    const { admin, exam } = await setup(), { group, a, b, c } = await people(admin.id), staff = api(admin.cookie)
    const gone = await add(admin.id, '4', { name: 'Dodi', group_id: group })
    const session = await makeSession(admin.id, exam, { entry: 'registered', groups: [group], participants: [c.id] }), browser = new Browser()
    await browser.login('1', a.pin)
    await browser.begin(session.code, {})
    ok(await db().ujianParticipantUpdate(admin.id, gone.id, { active: false }))
    const when = { name: 'Susulan', starts_at: at(60), ends_at: at(240) }
    expect(await error(staff.send('POST', `sessions/${session.id}/makeup`, when))).toEqual([409, 'Sesi ini belum berakhir.'])
    expect((await staff.send('POST', `sessions/${session.id}/close`)).status).toBe(200)
    expect((await page(admin.cookie, exam)).sessions.find(row => row.id === session.id)).toMatchObject({ phase: 'done', absent: ['Beni', 'Citra'], started: 1, submitted: 1 })
    const made = await json<{ id: number }>(staff.send('POST', `sessions/${session.id}/makeup`, when)), rows = (await page(admin.cookie, exam)).sessions
    expect(rows.find(row => row.id === made.id)!.participants.map(person => person.id)).toEqual([b.id, c.id])
    expect(rows.find(row => row.id === session.id)!.absent).toEqual([])
  })

  it('says why somebody does not get a session (TC-15)', async () => {
    const { admin, exam, session: open } = await setup(), { group, a } = await people(admin.id), staff = api(admin.cookie)
    const session = await makeSession(admin.id, exam, { entry: 'registered', groups: [group] })
    const why = async (number: string, id = session.id) => json<{ ok: boolean; reason: string }>(staff.get(`sessions/${id}/why?number=${number}`))
    expect(await why('1')).toMatchObject({ ok: true, name: 'Ani' })
    expect((await staff.get(`sessions/${session.id}/why?number=99`)).status).toBe(404)
    expect((await why('3')).reason).toBe('Belum punya kelas, dan tidak termasuk sesi ini.')
    expect((await why('1', open.id)).reason).toContain('dibuka lewat tautan')
    const browser = new Browser()
    await browser.login('1', a.pin)
    const attempt = await browser.begin(session.code, {})
    expect((await why('1')).reason).toBe('Sedang mengerjakan sesi ini.')
    await browser.submit(attempt, 1, {})
    expect(await why('1')).toMatchObject({ ok: false, reason: 'Kesempatannya sudah habis: 1 dari 1 terpakai.' })
    await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_sessions SET starts_at = ? WHERE id = ?', at(10), session.id) })
    expect((await why('2')).reason).toContain('belum dibuka')
    await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_sessions SET starts_at = ? WHERE id = ?', at(-10), session.id) })
    await end(session.id)
    expect((await why('2')).reason).toBe('Sesi ini sudah berakhir.')
    ok(await db().ujianParticipantsChange(admin.id, { ids: [a.id], active: false }))
    expect((await why('1')).reason).toContain('nonaktif')
  })

  it('lists what would go wrong, and counts the day', async () => {
    const { admin, exam, questions } = await setup(), { group, a } = await people(admin.id), staff = api(admin.cookie), other = await makeExam(admin.id, questions)
    const noon = new Date(Math.floor(Date.now() / 86400_000 + 3) * 86400_000 + 5 * 3600_000), hours = (n: number) => new Date(+noon + n * 3600_000).toISOString()
    const empty = await makeSession(admin.id, exam, { name: 'Kosong', entry: 'registered', starts_at: hours(0), ends_at: hours(2) })
    const full = await makeSession(admin.id, exam, { name: 'Penuh', entry: 'registered', groups: [group], proctors: [admin.id], starts_at: hours(0), ends_at: hours(2) })
    await makeSession(admin.id, other, { entry: 'registered', participants: [a.id], proctors: [admin.id], starts_at: hours(1), ends_at: hours(3) })
    const row = (await page(admin.cookie, exam)).sessions, of = (id: number) => row.find(session => session.id === id) as SessionRow
    expect(of(empty.id).problems).toEqual(['Belum ada siswa.', 'Belum ada pengawas.'])
    expect(of(full.id).problems).toEqual(['1 siswa punya sesi lain di waktu yang sama: Ani.'])
    expect(await json(staff.send('POST', `exams/${exam}/sessions/notes`, { entry: 'open', max_open: 600, starts_at: hours(4) }))).toEqual({ expected: 600, taken: [], day: 603 })
    expect(await json(staff.send('POST', `exams/${exam}/sessions/notes`, { session: full.id, entry: 'registered', groups: [group], starts_at: hours(0) }))).toEqual({ expected: 2, taken: [], day: 3 })
  })

  it('keeps the start and the people of a running session', async () => {
    const { admin, exam } = await setup(), { group, a } = await people(admin.id), staff = api(admin.cookie), times = { starts_at: at(-10), ends_at: at(100) }
    const session = await makeSession(admin.id, exam, { ...times, entry: 'registered', groups: [group], needsToken: true }), browser = new Browser(), body = { name: 'S', ...times, entry: 'registered', groups: [group], needsToken: true }
    await browser.login('1', a.pin)
    await browser.begin(session.code, { token: session.token })
    expect((await staff.send('PUT', `sessions/${session.id}`, { ...body, starts_at: at(-5) })).status).toBe(409)
    expect((await staff.send('PUT', `sessions/${session.id}`, { ...body, entry: 'open' })).status).toBe(409)
    expect((await staff.send('PUT', `sessions/${session.id}`, { ...body, ends_at: at(-1) })).status).toBe(400)
    expect(await error(staff.send('PUT', `sessions/${session.id}`, { ...body, groups: [] }))).toEqual([409, '1 siswa sedang mengerjakan, jadi tidak bisa dikeluarkan: Ani.'])
    expect((await staff.send('PUT', `sessions/${session.id}`, { ...body, ends_at: at(30), room: 'Lab' })).status).toBe(200)
    expect((await page(admin.cookie, exam)).sessions.find(row => row.id === session.id)).toMatchObject({ room: 'Lab', token: session.token })
  })
})
