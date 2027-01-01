import { describe, expect, it } from 'vitest'
import { notify } from './notifications'
import { answer, api, ask, community, db, person, type Member } from './test-helpers'

const inbox = async (who: Member) => ((await api(who, 'GET', 'notifications')).body.items as { id: number; kind: string; actor: { handle: string } | null; unread: boolean }[])
const kinds = async (who: Member) => (await inbox(who)).map(item => `${item.kind}:${item.actor?.handle ?? '-'}`)

describe('notifications', () => {
  it('reach the right person and never the one who acted (TC-18)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari', { points: 250 }), tono = await person(admin, 'tono'), newcomer = await person(admin, 'baru', { approved: false })
    const id = await ask(budi)
    const reply = await answer(sari, id)
    await api(budi, 'POST', `posts/${reply}/comments`, { body: 'Halo @tono-uji, @sari-uji, @budi-uji, @tidak-ada, dan email@tono-uji' })
    await api(budi, 'POST', `posts/${reply}/accept`)
    const loaded = (await api(sari, 'GET', `posts/${id}`)).body
    await api(sari, 'PUT', `posts/${id}`, { ...loaded, body: 'Disunting oleh Sari agar lebih jelas.' })
    expect(await kinds(budi)).toEqual(['edited:sari-uji', 'answer:sari-uji'])
    expect(await kinds(sari)).toEqual(['accepted:budi-uji', 'comment:budi-uji'])
    expect(await kinds(tono)).toEqual(['mention:budi-uji'])

    // A waiting answer tells nobody; its approval tells the author and the asker.
    const waiting = await answer(newcomer, id)
    expect(await kinds(budi)).toHaveLength(2)
    await api(admin, 'POST', `mod/posts/${waiting}/approve`)
    expect(await kinds(newcomer)).toEqual(['approved:-'])
    expect((await kinds(budi))[0]).toBe('answer:baru-uji')
    const late = await person(admin, 'lama', { approved: false })
    await api(admin, 'POST', `mod/posts/${await ask(late)}/reject`, { reason: 'Kurang jelas.' })
    expect(await kinds(late)).toEqual(['rejected:-'])
  })

  it('are read and marked only by their owner', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari')
    const id = await ask(budi)
    await answer(sari, id)
    const [first] = await inbox(budi)
    expect((await api(budi, 'GET', 'counts')).body.unread).toBe(1)
    await api(sari, 'PUT', 'notifications', { last_id: first!.id })
    expect((await api(budi, 'GET', 'counts')).body.unread).toBe(1)
    await api(sari, 'POST', `posts/${id}/comments`, { body: 'Satu lagi' })
    await api(budi, 'PUT', 'notifications', { last_id: first!.id })
    expect((await inbox(budi)).map(item => item.unread)).toEqual([true, false])
  })

  it('keeps the newest 100, and mentions at most 5 people', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari')
    const id = await ask(budi)
    await db(sql => { for (let n = 0; n < 105; n++) notify(sql, { userId: sari.id, kind: 'mention', postId: id, actorId: budi.id, at: '2026-01-01' }) })
    expect(await inbox(sari)).toHaveLength(100)
    await db(sql => {
      for (let n = 1; n <= 6; n++) {
        const user = sql.exec<{ id: number }>("INSERT INTO users (username, password_hash, role) VALUES (?, 'x', 'member') RETURNING id", `orang${n}`).one().id
        sql.exec("INSERT INTO uj_profiles (user_id, handle, created_at) VALUES (?, ?, '2026')", user, `orang-${n}`)
      }
    })
    await api(sari, 'POST', `posts/${id}/comments`, { body: '@orang-1 @orang-1 @orang-2 @orang-3 @orang-4 @orang-5 @orang-6' })
    expect(await db(sql => sql.exec("SELECT 1 FROM uj_notifications n JOIN uj_profiles p USING (user_id) WHERE p.handle LIKE 'orang-%'").toArray().length)).toBe(5)
  })

  it('keeps the unread count equal to what the list shows across delete, hide, restore, and markRead', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari'), tono = await person(admin, 'tono')
    const unread = async (who: Member) => (await api(who, 'GET', 'counts')).body.unread as number

    // Deleted answer: hidden from the list, not counted, and restored with both back.
    const q1 = await ask(budi)
    const a1 = await answer(sari, q1)
    expect([await unread(budi), (await inbox(budi)).length]).toEqual([1, 1])
    await api(admin, 'DELETE', `posts/${a1}`)
    expect([await unread(budi), (await inbox(budi)).length]).toEqual([0, 0])
    await api(admin, 'POST', `mod/posts/${a1}/restore`)
    expect([await unread(budi), (await inbox(budi)).length]).toEqual([1, 1])

    // Hidden unread notification below a newer visible one stays unread when reading what is listed,
    // so restoring the post brings it back unread and counted again.
    await api(admin, 'DELETE', `posts/${a1}`)
    const q2 = await ask(budi, { title: 'Pertanyaan kedua untuk uji notifikasi' })
    await answer(tono, q2)
    expect([await unread(budi), (await inbox(budi)).length]).toEqual([1, 1])
    const [visible] = await inbox(budi)
    await api(budi, 'PUT', 'notifications', { last_id: visible!.id })
    expect([await unread(budi), (await inbox(budi)).every(item => !item.unread)]).toEqual([0, true])
    await api(admin, 'POST', `mod/posts/${a1}/restore`)
    expect([await unread(budi), (await inbox(budi)).map(item => item.unread)]).toEqual([1, [false, true]])

    // Deleted comment: hidden from the list and not counted.
    const c1 = (await api(sari, 'POST', `posts/${q2}/comments`, { body: 'Komentar sementara.' })).body.id as number
    expect([await unread(budi), (await inbox(budi)).length]).toEqual([2, 3])
    await api(sari, 'DELETE', `comments/${c1}`)
    expect([await unread(budi), (await inbox(budi)).length]).toEqual([1, 2])

    // Unlisted question: its answer notification is hidden from the asker and not counted.
    await api(admin, 'DELETE', `posts/${q2}`)
    expect([await unread(budi), (await inbox(budi)).length]).toEqual([1, 1])
    await api(admin, 'POST', `mod/posts/${q2}/restore`)
    expect([await unread(budi), (await inbox(budi)).length]).toEqual([1, 2])

    // A notification read before deletion stays read after restore.
    const [restored] = (await inbox(budi)).filter(item => item.unread)
    await api(budi, 'PUT', 'notifications', { last_id: restored!.id })
    expect(await unread(budi)).toBe(0)
    await api(admin, 'DELETE', `posts/${a1}`)
    await api(admin, 'POST', `mod/posts/${a1}/restore`)
    expect([await unread(budi), (await inbox(budi)).every(item => !item.unread)]).toEqual([0, true])
  })
})
