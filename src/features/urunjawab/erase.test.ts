import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { MESSAGES } from './contract'
import { addTags, answer, api, ask, community, db, expectCountsRight, person, pointsOf, post, question, refused, tablesWith, tagCount } from './test-helpers'

// One entry of the search index (three letters), written in every text that must go.
const WORD = '漢字仮'
const text = (what: string) => `${what} memuat ${WORD} di dalamnya.`
const everywhere = (word = WORD) => db(sql => tablesWith(sql, word))
const open = async (path: string, who?: { cookie: string }) => { const response = await call(path, { cookie: who?.cookie }); return { status: response.status, html: await response.text() } }
const edit = async (who: { cookie: string }, id: number, change: Record<string, unknown>) =>
  expect((await api(who, 'PUT', `posts/${id}`, { ...(await api(who, 'GET', `posts/${id}`)).body, ...change })).status).toBe(200)
const comment = async (who: { cookie: string }, id: number, body: string): Promise<number> => (await api(who, 'POST', `posts/${id}/comments`, { body })).body.id
const counts = async (who: { cookie: string }) => (await api(who, 'GET', 'counts')).body.unread

async function people() {
  const { admin } = await community()
  const [budi, sari, tono, rina] = [await person(admin, 'budi'), await person(admin, 'sari'), await person(admin, 'tono'), await person(admin, 'rina')]
  await call(`/api/admin/urunjawab/moderators/${rina.id}`, { method: 'PUT', cookie: admin, body: {} })
  return { admin: { cookie: admin }, budi, sari, tono, rina }
}

describe('erasing what is deleted (TC-32)', () => {
  it('erases a question with its versions, comments, report notes, and own tags, and keeps other people’s answers', async () => {
    const { admin, budi, sari, tono, rina } = await people()
    await addTags('Umum', WORD)
    const id = await ask(budi, { title: text('Judul pertanyaan'), body: text('Isi pertanyaan'), tags: ['Tanggal', 'Umum'] })
    const other = await ask(tono, { title: 'Pertanyaan lain yang memakai tag umum', tags: ['Umum'] })
    const reply = await answer(sari, id)
    await api(budi, 'PUT', `posts/${reply}/vote`, { value: 1 })
    await api(sari, 'PUT', `posts/${id}/vote`, { value: 1 })
    await api(budi, 'POST', `posts/${reply}/accept`)
    await comment(tono, id, text('Komentar'))
    const kept = await comment(budi, reply, 'Terima kasih atas jawabannya!')
    await api(tono, 'POST', 'reports', { post_id: id, reason: 'other', note: text('Laporan') })
    await edit(rina, id, { body: text('Isi kedua') })
    // A tag that holds the text too: only this question has it.
    await db(sql => { sql.exec("INSERT INTO uj_question_tags (question_id, tag_id) SELECT ?, id FROM uj_tags WHERE name = ?", id, WORD); sql.exec('UPDATE uj_tags SET question_count = 1 WHERE name = ?', WORD) })
    expect((await open(`/t/${id}/x`)).status).toBe(301)
    expect(await everywhere()).toEqual(['uj_comments', 'uj_posts', 'uj_questions', 'uj_reports', 'uj_revisions', 'uj_search', 'uj_search_content', 'uj_search_data', 'uj_tags'])

    // Only what is deleted already.
    refused(await api(rina, 'DELETE', `mod/posts/${id}`), 404, MESSAGES.missing)
    await api(rina, 'DELETE', `posts/${id}`)
    const listed = (await api(rina, 'GET', 'mod/deleted')).body.items
    expect(listed).toMatchObject([{ id, comment: null, erased: null, comments: 1, answers: 1 }])
    const points = [await pointsOf(budi), await pointsOf(sari)]
    for (const who of [budi, sari]) refused(await api(who, 'DELETE', `mod/posts/${id}`), 404, MESSAGES.missing)
    refused(await api('', 'DELETE', `mod/posts/${id}`), 401)
    expect((await api(rina, 'DELETE', `mod/posts/${id}`)).body).toEqual({ erased: true })

    expect(await everywhere()).toEqual([])
    expect([await tagCount('umum'), await tagCount('tanggal')]).toEqual([1, undefined])
    expect([await pointsOf(budi), await pointsOf(sari)]).toEqual(points)
    expect(await question(id)).toMatchObject({ listed: 0, answer_count: 1, accepted_answer_id: reply })
    expect((await question(other)).listed).toBe(1)
    for (const who of [budi, sari, tono]) expect(await counts(who)).toBe(0)
    await expectCountsRight()

    // It does not come back, and nobody can work on it.
    refused(await api(rina, 'DELETE', `mod/posts/${id}`), 404, MESSAGES.missing)
    refused(await api(rina, 'POST', `mod/posts/${id}/restore`), 404, MESSAGES.missing)
    refused(await api(rina, 'GET', `posts/${id}`), 404, MESSAGES.missing)
    expect((await open(`/t/${id}/riwayat`, rina)).status).toBe(404)

    // The answer is whole, but public nowhere.
    expect(await post(reply)).toMatchObject({ status: 'published', vote_count: 1 })
    for (const who of [undefined, budi, sari, tono]) {
      expect((await open(`/t/${id}/dihapus?jawaban=${reply}`, who)).status).toBe(404)
      for (const path of ['/', '/cari?q=UTC', '/u/sari-uji', '/sitemap.xml']) expect([path, (await open(path, who)).html.includes('Simpan dalam UTC')]).toEqual([path, false])
    }
    // Moderators can still look after it, and see the trace.
    const page = await open(`/t/${id}/dihapus`, admin)
    expect(page.html).toContain('Simpan dalam UTC')
    expect(page.html).toMatch(/Dihapus permanen oleh <a[^>]+href="\/u\/rina-uji"/)
    expect(page.html).not.toContain(`data-restore="${id}"`)
    expect((await api(admin, 'GET', 'mod/deleted')).body.items).toMatchObject([{ id, erased: { by: { handle: 'rina-uji' }, at: expect.any(String) }, comments: 0, answers: 1 }])
    expect(await db(sql => sql.exec<{ body: string }>('SELECT body FROM uj_comments WHERE id = ?', kept).one().body)).toBe('Terima kasih atas jawabannya!')
    expect((await api(admin, 'DELETE', `posts/${reply}`)).status).toBe(200)
    expect((await api(admin, 'DELETE', `mod/posts/${reply}`)).status).toBe(200)
    expect(await pointsOf(sari)).toBe(0)
    await expectCountsRight()
  })

  it('erases a refused answer with its reason, by an admin, and leaves its question alone', async () => {
    const { admin, budi, tono } = await people()
    const newcomer = await person(admin.cookie, 'baru', { approved: false })
    const id = await ask(budi), refusedOne = await answer(newcomer, id, text('Jawaban')), open = await answer(tono, id)
    await api(admin, 'POST', `mod/posts/${refusedOne}/reject`, { reason: text('Alasan') })
    await api(newcomer, 'DELETE', `posts/${refusedOne}`)
    refused(await api(newcomer, 'DELETE', `mod/posts/${refusedOne}`), 404, MESSAGES.missing)
    expect((await api(admin, 'DELETE', `mod/posts/${refusedOne}`)).status).toBe(200)
    expect(await everywhere()).toEqual([])
    expect(await question(id)).toMatchObject({ listed: 1, answer_count: 1 })
    expect((await post(open)).status).toBe('published')
    await expectCountsRight()
  })

  it('finds deleted comments for moderators, and erases them', async () => {
    const { admin, budi, sari, rina } = await people()
    const id = await ask(budi)
    const said = await comment(sari, id, text('Komentar @budi-uji'))
    await api(budi, 'POST', 'reports', { comment_id: said, reason: 'other', note: text('Laporan') })
    refused(await api(rina, 'DELETE', `mod/comments/${said}`), 404, MESSAGES.commentMissing)
    await api(sari, 'DELETE', `comments/${said}`)
    expect((await api(rina, 'GET', 'mod/deleted')).body.items).toMatchObject([{ id: said, comment: { body: text('Komentar @budi-uji'), author: { handle: 'sari-uji' } }, post: { id }, erased: null }])
    for (const who of [sari, budi]) {
      refused(await api(who, 'GET', 'mod/deleted'), 404)
      refused(await api(who, 'DELETE', `mod/comments/${said}`), 404, MESSAGES.commentMissing)
    }
    refused(await api('', 'DELETE', `mod/comments/${said}`), 401)
    expect((await api(rina, 'DELETE', `mod/comments/${said}`)).body).toEqual({ erased: true })
    refused(await api(rina, 'DELETE', `mod/comments/${said}`), 404, MESSAGES.commentMissing)
    expect(await everywhere()).toEqual([])
    expect(await counts(budi)).toBe(0)
    expect((await api(admin, 'GET', 'mod/deleted')).body.items).toMatchObject([{ id: said, erased: { by: { handle: 'rina-uji' } } }])
    expect((await open(`/t/${id}/bagaimana-cara-mengatur-zona-waktu`, budi)).status).toBe(200)
    await expectCountsRight()
  })

  it('pages the deleted things, with the erased ones last', async () => {
    const { admin, budi } = await people()
    const id = await ask(budi)
    await db(sql => {
      for (let n = 1; n <= 55; n++) sql.exec('INSERT INTO uj_comments (post_id, author_id, body, created_at, deleted_at) VALUES (?, ?, ?, ?, ?)', id, budi.id, `Komentar ${n}`, '2026-06-01', `2026-06-01T00:00:${String(n).padStart(2, '0')}.000Z`)
    })
    const page = async (n: number) => (await api(admin, 'GET', `mod/deleted?halaman=${n}`)).body
    const first = await page(1)
    expect([first.items.length, first.next, first.items[0].comment.body]).toEqual([50, true, 'Komentar 55'])
    await api(admin, 'DELETE', `mod/comments/${first.items[0].id}`)
    const second = await page(2)
    expect([second.items.length, second.next, second.items.at(-1).id]).toEqual([5, false, first.items[0].id])
  })
})
