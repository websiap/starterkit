import { describe, expect, it } from 'vitest'
import { MESSAGES } from './contract'
import { ANSWER, QUESTION, addTags, answer, api, ask, community, db, expectCountsRight, person, post, question, refused, tagCount } from './test-helpers'

describe('review of new accounts', () => {
  it('keeps a new member’s question from everyone but the author and moderators (TC-02)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi', { approved: false }), sari = await person(admin, 'sari')
    const id = await ask(budi)
    expect(await post(id)).toMatchObject({ status: 'pending' })
    expect(await question(id)).toMatchObject({ listed: 0 })
    expect(await tagCount('tanggal')).toBe(0)
    refused(await api(sari, 'GET', `posts/${id}`), 404, MESSAGES.missing)
    refused(await api(sari, 'POST', `questions/${id}/answers`, { body: ANSWER }), 404)
    refused(await api(sari, 'POST', 'reports', { post_id: id, reason: 'spam' }), 404)
    expect((await api(budi, 'GET', 'mine')).body.items).toMatchObject([{ id, status: 'pending', question: { title: QUESTION.title } }])
    expect((await api(admin, 'GET', 'mod/queue')).body.items).toMatchObject([{ id, author: { handle: 'budi-uji' } }])
    await expectCountsRight()
  })

  it('publishes on approval and approves the account, not its other waiting posts (TC-03)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi', { approved: false })
    const first = await ask(budi), second = await ask(budi, { title: 'Pertanyaan kedua yang menunggu' })
    expect((await api(admin, 'POST', `mod/posts/${first}/approve`)).body).toEqual({ status: 'published' })
    expect(await question(first)).toMatchObject({ listed: 1 })
    expect(await post(second)).toMatchObject({ status: 'pending' })
    const third = await ask(budi, { title: 'Pertanyaan ketiga langsung terbit' })
    expect(await post(third)).toMatchObject({ status: 'published' })
    expect(await tagCount('tanggal')).toBe(2)
    refused(await api(admin, 'POST', `mod/posts/${first}/approve`), 404)
    await expectCountsRight()
  })

  it('needs a reason to reject, and an edit returns the post to the queue (TC-04)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi', { approved: false })
    const id = await ask(budi)
    refused(await api(admin, 'POST', `mod/posts/${id}/reject`, { reason: ' x ' }), 400, 'Tulis alasan penolakan.')
    expect((await api(admin, 'POST', `mod/posts/${id}/reject`, { reason: 'Tulis pesan galatnya.' })).status).toBe(200)
    expect((await api(budi, 'GET', 'mine')).body.items).toMatchObject([{ status: 'rejected', reject_reason: 'Tulis pesan galatnya.' }])
    expect((await api(admin, 'GET', 'mod/queue')).body.items).toEqual([])

    const { body } = await api(budi, 'GET', `posts/${id}`)
    const saved = await api(budi, 'PUT', `posts/${id}`, { ...body, body: 'Galatnya: RangeError pada toLocaleString.' })
    expect(saved).toMatchObject({ status: 200, body: { status: 'pending' } })
    expect((await api(admin, 'GET', 'mod/queue')).body.items).toMatchObject([{ id, body: 'Galatnya: RangeError pada toLocaleString.' }])
    expect((await api(budi, 'GET', 'mine')).body.items).toMatchObject([{ status: 'pending', reject_reason: '' }])
  })

  it('restores a refused or waiting post as it was, never to the public (TC-30)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi', { approved: false }), sari = await person(admin, 'sari')
    const target = await ask(sari)
    const refusedOne = await ask(budi), waiting = await answer(budi, target)
    await api(admin, 'POST', `mod/posts/${refusedOne}/reject`, { reason: 'Tulis pesan galatnya.' })
    for (const id of [refusedOne, waiting]) expect((await api(budi, 'DELETE', `posts/${id}`)).status).toBe(200)
    await expectCountsRight()

    expect((await api(admin, 'POST', `mod/posts/${refusedOne}/restore`)).body).toEqual({ status: 'rejected' })
    expect((await api(admin, 'POST', `mod/posts/${waiting}/restore`)).body).toEqual({ status: 'pending' })
    refused(await api(sari, 'GET', `posts/${refusedOne}`), 404)
    expect([(await question(refusedOne)).listed, (await question(target)).answer_count]).toEqual([0, 0])
    expect((await api(budi, 'GET', 'mine')).body.items).toMatchObject([{ id: waiting, status: 'pending' }, { id: refusedOne, status: 'rejected', reject_reason: 'Tulis pesan galatnya.' }])
    expect((await api(admin, 'GET', 'mod/queue')).body.items).toMatchObject([{ id: waiting }])
    await expectCountsRight()
    // From there the usual review goes on.
    expect((await api(admin, 'POST', `mod/posts/${waiting}/approve`)).body).toEqual({ status: 'published' })
    await expectCountsRight()
  })

  it('refuses a new account’s fourth waiting post, its comments, and its votes (TC-05)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi', { approved: false }), sari = await person(admin, 'sari')
    const target = await ask(sari)
    await ask(budi); await ask(budi); await answer(budi, target)
    refused(await api(budi, 'POST', 'questions', QUESTION), 400, MESSAGES.waiting)
    refused(await api(budi, 'POST', `posts/${target}/comments`, { body: 'Halo' }), 403, MESSAGES.approval)
    refused(await api(budi, 'PUT', `posts/${target}/vote`, { value: 1 }), 403, MESSAGES.approval)
  })

  it('answers each limit with its message (TC-06)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi')
    await addTags('Tanggal')
    const asking = (input: Record<string, unknown>) => api(budi, 'POST', 'questions', { ...QUESTION, ...input })
    refused(await asking({ title: 'Empat belas hrf' .slice(0, 14) }), 400, MESSAGES.title)
    refused(await asking({ title: 'a'.repeat(151) }), 400, MESSAGES.title)
    refused(await asking({ body: ` ${'a'.repeat(19)} ` }), 400, MESSAGES.question)
    refused(await asking({ body: 'a'.repeat(20_001) }), 400, MESSAGES.question)
    refused(await asking({ tags: [] }), 400, MESSAGES.tags)
    refused(await asking({ tags: ['aa', 'bb', 'cc', 'dd', 'ee', 'ff'] }), 400, MESSAGES.tags)
    refused(await asking({ tags: ['x'] }), 400, MESSAGES.tagName)
    refused(await asking({ tags: ['Baru'] }), 400, 'Tag "Baru" belum ada. Pilih tag yang tersedia.')
    const id = await ask(budi, { title: 'a'.repeat(15), body: 'a'.repeat(20_000) })
    refused(await api(budi, 'POST', `questions/${id}/answers`, { body: 'pendek' }), 400, MESSAGES.answer)
    refused(await api(budi, 'POST', `posts/${id}/comments`, { body: 'x' }), 400, MESSAGES.comment)
    refused(await api(budi, 'POST', `posts/${id}/comments`, { body: 'a'.repeat(601) }), 400, MESSAGES.comment)
    // Nothing of a refused question stays behind.
    expect(await db(sql => sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM uj_posts').one().n)).toBe(1)
  })
})
