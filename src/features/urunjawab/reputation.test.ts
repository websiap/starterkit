import { describe, expect, it } from 'vitest'
import { heat } from './posts'
import { QUESTION, answer, api, ask, community, db, expectCountsRight, person, pointsOf, post, question, refused, setting } from './test-helpers'

const createdAt = (id: number) => db(sql => sql.exec<{ created_at: string }>('SELECT created_at FROM uj_questions WHERE post_id = ?', id).one().created_at)

describe('votes', () => {
  it('keeps the vote count, heat, and points right (TC-08)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari', { points: 50 })
    const id = await ask(budi)
    const vote = (value: number) => api(sari, 'PUT', `posts/${id}/vote`, { value })
    const at = await createdAt(id)
    for (const [value, points] of [[1, 5], [1, 5], [-1, -2], [0, 0], [-1, -2], [1, 5]] as const) {
      expect((await vote(value)).body).toEqual({ vote_count: value, my_vote: value })
      expect(await pointsOf(budi)).toBe(points)
      expect((await question(id)).hot).toBeCloseTo(heat(at, value, 0), 9)
    }
    const reply = await answer(sari, id)
    expect((await question(id)).hot).toBeCloseTo(heat(at, 1, 1), 9)
    await api(budi, 'PUT', `posts/${reply}/vote`, { value: 1 })
    expect(await pointsOf(sari)).toBe(60)
    refused(await api(budi, 'PUT', `posts/${id}/vote`, { value: 1 }), 400, 'Kamu tidak bisa memberi suara pada tulisanmu sendiri.')
    refused(await vote(2), 400)
  })
})

describe('accepted answers', () => {
  it('only the asker accepts, and the 15 points move with the choice (TC-09)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari'), tono = await person(admin, 'tono')
    const id = await ask(budi)
    const [a, b, own] = [await answer(sari, id), await answer(tono, id), await answer(budi, id)]
    for (const who of [sari, { cookie: admin }]) refused(await api(who, 'POST', `posts/${a}/accept`), 404)
    expect((await api(budi, 'POST', `posts/${a}/accept`)).body).toEqual({ accepted_answer_id: a })
    expect([await pointsOf(sari), await pointsOf(tono)]).toEqual([15, 0])
    await api(budi, 'POST', `posts/${b}/accept`)
    expect([await pointsOf(sari), await pointsOf(tono)]).toEqual([0, 15])
    await api(budi, 'POST', `posts/${own}/accept`)
    expect([await pointsOf(budi), await pointsOf(tono)]).toEqual([0, 0])
    expect((await api(budi, 'DELETE', `posts/${own}/accept`)).body).toEqual({ accepted_answer_id: null })
    refused(await api(budi, 'POST', `posts/${id}/accept`), 404)
    await expectCountsRight()
  })
})

describe('points and levels', () => {
  it('takes a deleted post’s points back and returns them when restored (TC-10)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari'), tono = await person(admin, 'tono')
    const id = await ask(budi), reply = await answer(sari, id)
    await api(tono, 'PUT', `posts/${reply}/vote`, { value: 1 })
    await api(budi, 'PUT', `posts/${reply}/vote`, { value: 1 })
    await api(budi, 'POST', `posts/${reply}/accept`)
    expect(await pointsOf(sari)).toBe(35)
    await api(admin, 'DELETE', `posts/${reply}`)
    expect(await pointsOf(sari)).toBe(0)
    await api(admin, 'POST', `mod/posts/${reply}/restore`)
    // The question lost its accepted answer, so those 15 points come back only with a new acceptance.
    expect(await pointsOf(sari)).toBe(20)
    await expectCountsRight()
  })

  it('refuses each right just below its threshold and gives it at the threshold (TC-11)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari')
    const id = await ask(budi)
    const set = (points: number) => db(sql => { sql.exec('UPDATE uj_profiles SET points = ? WHERE user_id = ?', points, sari.id) })
    const down = () => api(sari, 'PUT', `posts/${id}/vote`, { value: -1 })
    const newTag = (name: string) => api(sari, 'POST', 'questions', { ...QUESTION, tags: [name] })
    const edit = () => api(sari, 'GET', `posts/${id}`)
    const close = () => api(sari, 'POST', `questions/${id}/close`, { reason: 'unclear' })
    await set(49)
    refused(await down(), 403, 'Kamu perlu 50 poin untuk memberi suara turun.')
    refused(await newTag('Kubus'), 400)
    await set(50)
    expect([(await down()).status, (await newTag('Kubus')).status]).toEqual([200, 201])
    await set(249)
    refused(await edit(), 404)
    await set(250)
    expect((await edit()).status).toBe(200)
    await set(999)
    refused(await close(), 404)
    await set(1000)
    expect((await close()).status).toBe(200)

    expect((await setting(admin, 'reputation', { levels: '100, 100, 200' })).status).toBe(422)
    expect((await setting(admin, 'reputation', { levels: '300, 200, 500' })).body.errors).toEqual({ 'urunjawab.levels': 'Ambang tingkat harus berurutan naik.' })
    expect((await setting(admin, 'reputation', { levels: '1500, 2000, 3000' })).status).toBe(200)
    refused(await down(), 403, 'Kamu perlu 1.500 poin untuk memberi suara turun.')
  })

  it('opens or reserves rights when reputation is off, and keeps counting (TC-12)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari'), expert = await person(admin, 'ahli', { points: 5000 }), newcomer = await person(admin, 'baru', { approved: false })
    const id = await ask(budi)
    await setting(admin, 'reputation', { reputation: false })
    expect((await api(sari, 'PUT', `posts/${id}/vote`, { value: -1 })).status).toBe(200)
    expect((await api(sari, 'POST', 'questions', { ...QUESTION, tags: ['Kubus'] })).status).toBe(201)
    refused(await api(newcomer, 'POST', 'questions', { ...QUESTION, tags: ['Baru'] }), 400)
    refused(await api(expert, 'GET', `posts/${id}`), 404)
    refused(await api(expert, 'POST', `questions/${id}/close`, { reason: 'unclear' }), 404)
    expect((await api(admin, 'POST', `questions/${id}/close`, { reason: 'unclear' })).status).toBe(200)
    expect((await api(expert, 'GET', 'profile')).body).toMatchObject({ reputation: false, points: 0, level: 1, thresholds: [] })
    const page = await db(async sql => (await import('./queries')).questionPage(sql, null, id, 1, null))
    expect(page?.question.author).toEqual({ handle: 'budi-uji', name: 'Budi Uji', avatar: '', points: null })
    await setting(admin, 'reputation', { reputation: true })
    expect(await pointsOf(budi)).toBe(-2)
    // Never less than 0 on the screen.
    expect((await api(budi, 'GET', 'profile')).body).toMatchObject({ reputation: true, points: 0, level: 1 })
    expect((await post(id)).vote_count).toBe(-1)
  })
})
