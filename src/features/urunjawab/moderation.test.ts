import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { ANSWER, QUESTION, addTags, answer, api, ask, community, db, expectCountsRight, person, pointsOf, post, question, refused, setting, tagCount } from './test-helpers'
import { roleLabel } from '@/app.config'
import { MESSAGES, signupTodo, type AdminSummary } from './contract'

const tagId = (slug: string) => db(sql => sql.exec<{ id: number }>('SELECT id FROM uj_tags WHERE slug = ?', slug).one().id)

describe('reports', () => {
  it('takes one open report per person, for moderators only to read (TC-19)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari'), tono = await person(admin, 'tono')
    const id = await ask(budi)
    const comment = (await api(budi, 'POST', `posts/${id}/comments`, { body: 'Beli di toko saya!' })).body.id
    const report = (who: { cookie: string }, body: Record<string, unknown>) => api(who, 'POST', 'reports', { reason: 'spam', ...body })
    expect((await report(sari, { post_id: id })).status).toBe(201)
    refused(await report(sari, { post_id: id }), 409, 'Kamu sudah melaporkan ini.')
    expect((await report(tono, { post_id: id })).status).toBe(201)
    expect((await report(sari, { comment_id: comment, note: 'Iklan' })).status).toBe(201)
    refused(await report(sari, { post_id: 9999 }), 404)
    refused(await api(sari, 'POST', 'reports', { post_id: id, reason: 'bosan' }), 400)

    for (const path of ['mod/queue', 'mod/reports', 'mod/deleted']) refused(await api(sari, 'GET', path), 404)
    const open = (await api(admin, 'GET', 'mod/reports')).body.items
    expect(open).toHaveLength(3)
    expect(open[2]).toMatchObject({ note: 'Iklan', comment: { id: comment, body: 'Beli di toko saya!' }, post: { id }, reporter: { handle: 'sari-uji' } })
    expect((await api(admin, 'GET', 'counts')).body).toEqual({ unread: 0, moderation: { waiting: 0, reports: 3 } })
    expect((await api(sari, 'GET', 'counts')).body).toEqual({ unread: 0, moderation: null })

    refused(await api(sari, 'POST', `mod/reports/${open[0].id}`), 404)
    // Dismissing settles both reports about the question.
    expect((await api(admin, 'POST', `mod/reports/${open[0].id}`)).status).toBe(200)
    expect((await api(admin, 'GET', 'mod/reports')).body.items).toHaveLength(1)
    expect((await report(sari, { post_id: id })).status).toBe(201)
    expect((await api(admin, 'DELETE', `mod/reports/${open[2].id}`)).status).toBe(200)
    expect(await db(sql => sql.exec('SELECT 1 FROM uj_comments WHERE deleted_at IS NOT NULL').toArray().length)).toBe(1)
    // Deleting the question by hand settles what was reported about it.
    await api(admin, 'DELETE', `posts/${id}`)
    expect((await api(admin, 'GET', 'mod/reports')).body.items).toEqual([])
  })
})

describe('tags', () => {
  it('merges without doubles and corrects the count (TC-21)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi')
    await addTags('Waktu')
    await ask(budi, { tags: ['Tanggal', 'Waktu'] }); await ask(budi, { tags: ['Waktu'] })
    const from = await tagId('waktu'), into = await tagId('tanggal')
    refused(await api(budi, 'POST', `mod/tags/${from}/merge`, { into }), 404)
    refused(await api(admin, 'POST', `mod/tags/${from}/merge`, { into: from }), 400, 'Pilih tag tujuan.')
    expect((await api(admin, 'POST', `mod/tags/${from}/merge`, { into })).status).toBe(200)
    expect([await tagCount('tanggal'), await tagCount('waktu')]).toEqual([2, undefined])
    await expectCountsRight()
  })

  it('renames, describes, and deletes only unused ones', async () => {
    const { admin } = await community()
    await addTags('Waktu', 'Kosong')
    await ask(admin)
    const used = await tagId('tanggal'), unused = await tagId('kosong')
    refused(await api(admin, 'PUT', `mod/tags/${used}`, { name: 'x' }), 400, MESSAGES.tagName)
    refused(await api(admin, 'PUT', `mod/tags/${used}`, { name: 'WAKTU' }), 409, 'Nama tag sudah dipakai. Gabungkan kalau maksudnya sama.')
    expect((await api(admin, 'PUT', `mod/tags/${used}`, { name: 'Kalender', description: 'Hari dan jam.' })).status).toBe(200)
    expect((await api(admin, 'GET', 'tags')).body.items[0]).toMatchObject({ slug: 'kalender', name: 'Kalender', description: 'Hari dan jam.', question_count: 1 })
    refused(await api(admin, 'DELETE', `mod/tags/${used}`), 409, 'Tag masih dipakai pertanyaan.')
    expect((await api(admin, 'DELETE', `mod/tags/${unused}`)).status).toBe(200)
  })
})

describe('approval and moderators', () => {
  it('keeps published posts but takes the rights back when approval is withdrawn (TC-22)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi', { points: 2000 }), sari = await person(admin, 'sari')
    const old = await ask(budi), other = await ask(sari)
    refused(await api(sari, 'POST', `mod/users/${budi.id}/withdraw`), 404)
    expect((await api(admin, 'POST', `mod/users/${budi.id}/withdraw`)).status).toBe(200)
    expect(await question(old)).toMatchObject({ listed: 1 })
    refused(await api(budi, 'GET', `posts/${old}`), 404)
    refused(await api(budi, 'POST', `posts/${other}/comments`, { body: 'Halo' }), 403, MESSAGES.approval)
    refused(await api(budi, 'PUT', `posts/${other}/vote`, { value: 1 }), 403, MESSAGES.approval)
    expect(await post(await ask(budi))).toMatchObject({ status: 'pending' })
  })

  it('lets an admin add and remove moderators', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi', { approved: false })
    const path = `/api/admin/urunjawab/moderators/${budi.id}`
    expect((await call(path, { method: 'PUT', cookie: budi.cookie, body: {} })).status).toBe(403)
    expect((await call(path, { method: 'PUT', cookie: admin, body: {} })).status).toBe(200)
    expect(await (await call('/api/admin/urunjawab/moderators', { cookie: admin })).json()).toEqual({ items: [{ user_id: budi.id, handle: 'budi-uji', name: 'Budi Uji' }] })
    expect((await api(budi, 'GET', 'mod/queue')).status).toBe(200)
    expect((await call(path, { method: 'DELETE', cookie: admin })).status).toBe(200)
    refused(await api(budi, 'GET', 'mod/queue'), 404)
    // The approval that came with the role stays.
    expect((await post(await ask(budi))).status).toBe('published')
    expect(await (await call('/api/admin/urunjawab/summary', { cookie: admin })).json()).toEqual({ members: 2, questions: 1, waiting: 0, reports: 0, turnstile: false, tags: true, login: { google: false, signup: false, googleOnly: false } })
  })
})

describe('the overview', () => {
  it('says what keeps members from signing up with Google, and only so', async () => {
    const { admin } = await community()
    const todo = async (google: boolean, signup: boolean, mode: string) => {
      await db(sql => { for (const [key, value] of Object.entries({ googleEnabled: google, publicSignup: signup, loginMode: mode })) sql.exec("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, '')", `auth.${key}`, JSON.stringify(value)) })
      return signupTodo((await (await call('/api/admin/urunjawab/summary', { cookie: admin })).json<AdminSummary>()).login)
    }
    expect(await todo(false, false, 'password')).toBe('Login Google belum aktif, jadi anggota belum bisa mendaftar.')
    expect(await todo(false, true, 'password')).toContain('orang bisa mendaftar dengan kata sandi')
    expect(await todo(true, false, 'google-only')).toContain('Pendaftaran publik belum dibuka')
    expect(await todo(true, true, 'password')).toContain('Ubah Mode login')
    expect(await todo(true, true, 'google-only')).toBeNull()
  })

  it('names the roles in Indonesian', () => {
    expect([roleLabel('admin'), roleLabel('member')]).toEqual(['Admin', 'Anggota'])
  })
})

describe('limits against spam', () => {
  it('answers 429 over a daily limit and opens again the next day (TC-25)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi')
    const id = await ask(budi)
    for (let n = 1; n < 10; n++) await ask(budi)
    refused(await api(budi, 'POST', 'questions', QUESTION), 429, MESSAGES.daily)
    // Other actions have their own count.
    expect((await api(budi, 'POST', `posts/${id}/comments`, { body: 'Halo' })).status).toBe(201)
    await db(sql => { sql.exec('UPDATE uj_rate SET reset_at = 1') })
    await ask(budi)
  })

  it('asks Turnstile of accounts that are not approved, when its keys are set (TC-25)', async () => {
    const { admin } = await community()
    const newcomer = await person(admin, 'baru', { approved: false }), budi = await person(admin, 'budi')
    const target = await ask(budi)
    const sending = (who: { cookie: string }, turnstile?: string) => api(who, 'POST', 'questions', { ...QUESTION, turnstile })
    expect((await setting(admin, 'turnstile', { turnstileSiteKey: '1x00000000000000000000AA', turnstileSecret: '1x0000000000000000000000000000000AA' })).status).toBe(200)
    refused(await sending(newcomer), 400, MESSAGES.turnstile)
    refused(await api(newcomer, 'POST', `questions/${target}/answers`, { body: ANSWER }), 400, MESSAGES.turnstile)
    expect((await sending(newcomer, 'token')).status).toBe(201)
    expect((await sending(budi)).status).toBe(201)
    await setting(admin, 'turnstile', { turnstileSecret: '2x0000000000000000000000000000000AA' })
    refused(await sending(newcomer, 'token'), 400, MESSAGES.turnstile)
  })
})

describe('deleted accounts', () => {
  it('keeps the posts without a name and other people’s numbers unchanged (TC-23)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari')
    const id = await ask(budi), reply = await answer(sari, id)
    await api(budi, 'PUT', `posts/${reply}/vote`, { value: 1 })
    await api(budi, 'POST', `posts/${reply}/accept`)
    await api(budi, 'POST', `posts/${reply}/comments`, { body: 'Terima kasih!' })
    expect((await call(`/api/admin/users/${budi.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await pointsOf(sari)).toBe(25)
    expect(await post(reply)).toMatchObject({ vote_count: 1 })
    const page = await db(async sql => (await import('./queries')).questionPage(sql, null, id, 1, null))
    expect(page).toMatchObject({ question: { author: null, accepted_answer_id: reply }, answers: [{ id: reply, comments: [{ author: null, body: 'Terima kasih!' }] }] })
    // Taking the answer away still takes exactly what it gave.
    await api(admin, 'DELETE', `posts/${reply}`)
    expect(await pointsOf(sari)).toBe(0)
    await expectCountsRight()
  })
})
