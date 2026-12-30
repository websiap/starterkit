import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { QUESTION, answer, api, ask, community, db, expectCountsRight, person, refused, tablesWith } from './test-helpers'

const PHONE = '0812-7777-1234'
// A word of three letters is one entry of the search index, so its bytes show whether the index still has it.
const WORD = '漢字仮'
const SECRET = `Hubungi saya di ${PHONE} atau ${WORD} secepatnya.`
const age = (id: number) => db(sql => { sql.exec("UPDATE uj_posts SET updated_at = '2026-06-01T00:00:00.000Z' WHERE id = ?", id) })
const edit = async (who: { cookie: string } | string, id: number, change: Record<string, unknown>) => {
  const saved = await api(who, 'PUT', `posts/${id}`, { ...(await api(who, 'GET', `posts/${id}`)).body, ...change })
  expect(saved.status, JSON.stringify(saved.body)).toBe(200)
}
const open = async (path: string, who?: { cookie: string }) => (await call(path, { cookie: who?.cookie })).text()
const versions = (id: number) => db(sql => sql.exec<{ id: number }>('SELECT id FROM uj_revisions WHERE post_id = ? ORDER BY id', id).toArray().map(row => row.id))
const everywhere = (text: string) => db(sql => tablesWith(sql, text))

describe('removing an old version', () => {
  it('erases the text everywhere and keeps who removed it and when (TC-29)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari'), rina = await person(admin, 'rina')
    await call(`/api/admin/urunjawab/moderators/${rina.id}`, { method: 'PUT', cookie: admin, body: {} })
    const id = await ask(budi, { title: `Telepon ${PHONE} untuk zona waktu`, body: SECRET })
    // A visitor's copy of the page is in the Worker's cache, the sitemap in the Durable Object's.
    expect(await open(`/t/${id}/telepon-0812-7777-1234-untuk-zona-waktu`)).toContain(PHONE)
    await age(id)
    await edit(budi, id, { title: QUESTION.title, body: 'Nomornya sudah saya hapus dari sini.' })
    await edit(rina, id, { body: 'Dirapikan moderator sesudah itu.' })
    const [secret, middle] = await versions(id) as [number, number]
    const history = `/t/${id}/riwayat`
    expect(await open(history, sari)).toContain(PHONE)
    expect(await everywhere(PHONE)).toEqual(['uj_revisions'])

    for (const who of [budi, sari]) refused(await api(who, 'DELETE', `mod/revisions/${secret}`), 404, 'Versi tidak ditemukan.')
    refused(await api('', 'DELETE', `mod/revisions/${secret}`), 401)
    expect(await open(history, budi)).not.toContain('data-remove-version')
    expect(await open(history, rina)).toContain(`data-remove-version="${secret}"`)
    expect((await api(rina, 'DELETE', `mod/revisions/${secret}`)).body).toEqual({ removed: true })
    refused(await api(rina, 'DELETE', `mod/revisions/${secret}`), 404, 'Versi tidak ditemukan.')

    expect([await everywhere(PHONE), await everywhere(WORD)]).toEqual([[], []])
    for (const who of [undefined, budi, sari, rina, { cookie: admin }]) for (const path of [history, `/t/${id}/bagaimana-cara-mengatur-zona-waktu`, '/', '/cari?q=7777', '/sitemap.xml', '/u/budi-uji'])
      expect([path, (await open(path, who)).includes('7777-1234')]).toEqual([path, false])
    // The trace: the time for everyone, the name for moderators. The other versions keep their authors and text.
    const page = await open(history, sari)
    expect(page).toContain('Isi versi ini dihapus permanen oleh moderator')
    expect(page).toContain('Nomornya sudah saya hapus dari sini.')
    expect(page.match(/href="\/u\/[a-z-]+"/g)).toEqual(['href="/u/rina-uji"', 'href="/u/budi-uji"', 'href="/u/budi-uji"'])
    expect(await open(history, { cookie: admin })).toMatch(/dihapus permanen oleh <a[^>]+href="\/u\/rina-uji"/)
    expect(await db(sql => sql.exec('SELECT id, title, body, tags, removed_by FROM uj_revisions WHERE removed_at IS NOT NULL').toArray())).toEqual([{ id: secret, title: null, body: '', tags: null, removed_by: rina.id }])
    expect(await versions(id)).toEqual([secret, middle])
    await expectCountsRight()
  })

  it('works for an answer, by an admin', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi')
    const reply = await answer(budi, await ask(admin), SECRET)
    await age(reply)
    await edit(budi, reply, { body: 'Jawaban tanpa nomor telepon saya.' })
    const [secret] = await versions(reply)
    expect((await api(admin, 'DELETE', `mod/revisions/${secret}`)).status).toBe(200)
    expect([await everywhere(PHONE), await everywhere(WORD)]).toEqual([[], []])
    expect(await open(`/t/${reply}/riwayat`, { cookie: admin })).toMatch(/dihapus permanen oleh <a/)
  })

  it('tells the author how to ask a moderator, and takes that report (TC-29)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari')
    const id = await ask(budi, { body: SECRET })
    await age(id)
    await edit(budi, id, { body: 'Nomornya sudah saya hapus dari sini.' })
    const page = await open(`/t/${id}/riwayat`, budi)
    expect(page).toContain('Minta moderator menghapusnya')
    expect(page).toContain(`data-report-post="${id}"`)
    for (const who of [sari, { cookie: admin }]) expect(await open(`/t/${id}/riwayat`, who)).not.toContain('data-report-post')
    expect((await api(budi, 'POST', 'reports', { post_id: id, reason: 'other', note: 'Hapus versi pertama' })).status).toBe(201)
  })
})

describe('the search index', () => {
  it('keeps no words of a text that an edit or a deletion took out', async () => {
    const { admin } = await community()
    const edited = await ask(admin, { body: SECRET }), deleted = await ask(admin, { body: SECRET })
    expect(await everywhere(WORD)).toContain('uj_search_data')
    await edit(admin, edited, { body: 'Nomornya sudah saya hapus dari sini.' })
    await api(admin, 'DELETE', `posts/${deleted}`)
    expect((await everywhere(WORD)).filter(table => table.startsWith('uj_search'))).toEqual([])
  })
})
