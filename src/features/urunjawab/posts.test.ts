import { describe, expect, it } from 'vitest'
import { MESSAGES } from './contract'
import { ANSWER, QUESTION, answer, api, ask, community, db, expectCountsRight, person, post, question, refused, setting, tagCount } from './test-helpers'

const revisions = (id: number) => db(sql => sql.exec<{ body: string; title: string | null }>('SELECT body, title FROM uj_revisions WHERE post_id = ? ORDER BY id', id).toArray())
/** Makes a post look last changed `minutes` ago. */
const age = (id: number, minutes: number) => db(sql => { sql.exec('UPDATE uj_posts SET updated_at = ? WHERE id = ?', new Date(Date.now() - minutes * 60_000).toISOString(), id) })
const edit = async (who: { cookie: string } | string, id: number, change: Record<string, unknown>) => api(who, 'PUT', `posts/${id}`, { ...(await api(who, 'GET', `posts/${id}`)).body, ...change })

describe('answers', () => {
  it('takes one answer per person and none on a closed question (TC-07)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari')
    const id = await ask(budi)
    const mine = await answer(sari, id)
    refused(await api(sari, 'POST', `questions/${id}/answers`, { body: ANSWER }), 400, MESSAGES.answered)
    await api(sari, 'DELETE', `posts/${mine}`)
    await answer(sari, id)
    await api(admin, 'POST', `questions/${id}/close`, { reason: 'unclear' })
    refused(await api(budi, 'POST', `questions/${id}/answers`, { body: ANSWER }), 400, MESSAGES.closed)
    expect(await question(id)).toMatchObject({ answer_count: 1 })
    await expectCountsRight()
  })
})

describe('editing', () => {
  it('stores the replaced version, except for the author’s quick edits (TC-13)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari')
    const id = await ask(budi)
    expect((await edit(budi, id, { body: 'Perbaikan salah ketik oleh penulisnya.' })).status).toBe(200)
    expect(await revisions(id)).toEqual([])
    await age(id, 6)
    expect((await edit(budi, id, { title: 'Judul baru untuk zona waktu', body: 'Isi baru setelah enam menit berlalu.' })).body.slug).toBe('judul-baru-untuk-zona-waktu')
    expect(await revisions(id)).toEqual([{ title: QUESTION.title, body: 'Perbaikan salah ketik oleh penulisnya.' }])
    // A moderator's edit always keeps one.
    await edit(admin, id, { body: 'Disunting moderator, langsung sesudahnya.' })
    expect(await revisions(id)).toHaveLength(2)

    const history = await db(async (_, storage) => (await import('./queries')).history(storage.sql, sari.id, id))
    if ('error' in history) throw new Error(history.error)
    expect(history.revisions.map(version => [version.title, version.body, version.editor?.handle])).toEqual([
      ['Judul baru untuk zona waktu', 'Disunting moderator, langsung sesudahnya.', expect.stringMatching(/^anggota-/)],
      ['Judul baru untuk zona waktu', 'Isi baru setelah enam menit berlalu.', 'budi-uji'],
      [QUESTION.title, 'Perbaikan salah ketik oleh penulisnya.', 'budi-uji'],
    ])
  })

  it('refuses an edit of an old version (TC-13)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi')
    const id = await ask(budi)
    const loaded = (await api(budi, 'GET', `posts/${id}`)).body
    await edit(admin, id, { body: 'Sudah diubah lebih dulu oleh moderator.' })
    refused(await api(budi, 'PUT', `posts/${id}`, { ...loaded, body: 'Dari versi yang sudah lama sekali.' }), 409, MESSAGES.stale)
    expect((await post(id)).body).toBe('Sudah diubah lebih dulu oleh moderator.')
  })

  it('moves tag counts and refuses strangers', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi', { points: 50 }), sari = await person(admin, 'sari')
    const id = await ask(budi)
    refused(await api(sari, 'GET', `posts/${id}`), 404)
    refused(await api(sari, 'PUT', `posts/${id}`, { ...QUESTION, updated_at: (await post(id)).updated_at }), 404)
    refused(await api(sari, 'DELETE', `posts/${id}`), 404)
    expect((await edit(budi, id, { tags: ['C#', 'Node.js'] })).status).toBe(200)
    await db(sql => { sql.exec('UPDATE uj_profiles SET points = 0') })
    expect([await tagCount('tanggal'), await tagCount('csharp'), await tagCount('node-js')]).toEqual([0, 1, 1])
    await expectCountsRight()
  })
})

describe('deleting', () => {
  it('protects answered questions and accepted answers from their authors, not from moderators (TC-14)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari')
    const id = await ask(budi), reply = await answer(sari, id)
    refused(await api(budi, 'DELETE', `posts/${id}`), 400, 'Pertanyaan yang sudah dijawab tidak bisa dihapus.')
    await api(budi, 'POST', `posts/${reply}/accept`)
    refused(await api(sari, 'DELETE', `posts/${reply}`), 400, 'Jawaban yang diterima tidak bisa dihapus.')
    expect((await api(admin, 'DELETE', `posts/${reply}`)).status).toBe(200)
    expect(await question(id)).toMatchObject({ accepted_answer_id: null, answer_count: 0 })
    expect((await api(admin, 'DELETE', `posts/${id}`)).status).toBe(200)
    expect((await api(admin, 'GET', 'mod/deleted')).body.items.map((item: { id: number }) => item.id).sort()).toEqual([id, reply].sort())
    refused(await api(sari, 'GET', 'mod/deleted'), 404)
    refused(await api(budi, 'POST', `mod/posts/${id}/restore`), 404)
    await expectCountsRight()
    for (const post of [id, reply]) expect((await api(admin, 'POST', `mod/posts/${post}/restore`)).body).toEqual({ status: 'published' })
    expect(await question(id)).toMatchObject({ listed: 1, answer_count: 1, accepted_answer_id: null })
    await expectCountsRight()
  })
})

describe('closing', () => {
  it('needs a reason, and a duplicate needs another published question (TC-20)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi', { points: 999 }), newcomer = await person(admin, 'baru', { approved: false })
    const id = await ask(budi), other = await ask(budi, { title: 'Pertanyaan lain yang sama' }), waiting = await ask(newcomer)
    const close = (who: { cookie: string } | string, body: Record<string, unknown>) => api(who, 'POST', `questions/${id}/close`, body)
    refused(await close(budi, { reason: 'unclear' }), 404)
    refused(await close(admin, {}), 400, 'Pilih alasan menutup.')
    for (const duplicate_of of [undefined, id, waiting, 9999]) refused(await close(admin, { reason: 'duplicate', duplicate_of }), 400, 'Pilih pertanyaan lain yang sama.')
    expect((await close(admin, { reason: 'duplicate', duplicate_of: other })).status).toBe(200)
    expect(await question(id)).toMatchObject({ closed_reason: 'duplicate' })
    // Level 4 opens it again.
    await setting(admin, 'reputation', { levels: '10, 20, 900' })
    expect((await api(budi, 'DELETE', `questions/${id}/close`)).status).toBe(200)
    expect(await question(id)).toMatchObject({ closed_reason: null })
  })
})
