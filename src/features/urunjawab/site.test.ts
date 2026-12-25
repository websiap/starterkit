import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { QUESTION, answer, api, ask, community, db, expectCountsRight, person, setting } from './test-helpers'
import { plainText, renderMarkdown } from './markdown'
import { forVisitors, forgetVisitors } from './site/session'

const PATH = '/t/1/bagaimana-cara-mengatur-zona-waktu'
async function open(path: string, who?: { cookie: string }) {
  const response = await call(path, { cookie: who?.cookie })
  return { status: response.status, location: response.headers.get('Location'), html: await response.text() }
}

describe('the public site', () => {
  it('lets a visitor read everything and write nothing (TC-01)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari')
    const id = await ask(budi), reply = await answer(sari, id)
    await api(budi, 'POST', `posts/${reply}/comments`, { body: 'Terima kasih @sari-uji!' })
    for (const [path, text] of [['/', QUESTION.title], [PATH, 'Simpan dalam UTC'], [PATH, 'href="/u/sari-uji"'], ['/tag', 'Tanggal'], ['/tag/tanggal', QUESTION.title], ['/u/budi-uji', QUESTION.title], ['/cari?q=UTC', QUESTION.title], ['/?urut=ramai', QUESTION.title]] as const) {
      const page = await open(path)
      expect([path, page.status]).toEqual([path, 200])
      expect(page.html).toContain(text)
      // Visitors get no script of ours, only links to login.
      expect(page.html).not.toContain('uj-data')
    }
    expect((await open('/tanya?judul=Halo')).location).toBe('/login?next=%2Ftanya%3Fjudul%3DHalo')
    for (const path of ['/t/999/x', '/tag/tidak-ada', '/u/tidak-ada', `/t/${id}/riwayat`]) expect([path, (await open(path)).status]).toEqual([path, 404])
    const writes: [string, string][] = [['POST', 'questions'], ['POST', `questions/${id}/answers`], ['POST', `questions/${id}/close`], ['PUT', `posts/${id}`], ['DELETE', `posts/${id}`], ['PUT', `posts/${id}/vote`],
      ['POST', `posts/${reply}/accept`], ['POST', `posts/${id}/comments`], ['DELETE', 'comments/1'], ['POST', 'reports'], ['PUT', 'profile'], ['PUT', 'notifications'], ['POST', `mod/posts/${id}/approve`]]
    for (const [method, path] of writes) expect([path, (await api('', method, path)).status]).toEqual([path, 401])
    for (const path of ['mine', 'notifications', 'counts', 'mod/queue', `posts/${id}`]) expect([path, (await api('', 'GET', path)).status]).toEqual([path, 401])
  })

  it('links admins to their panel and moderators to moderation', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), rina = await person(admin, 'rina')
    await call(`/api/admin/urunjawab/moderators/${rina.id}`, { method: 'PUT', cookie: admin, body: {} })
    const panels = async (who?: { cookie: string }) => (await open('/', who)).html.match(/href="\/(admin|app\/moderasi)"/g)
    expect(await panels({ cookie: admin })).toEqual(['href="/admin"'])
    expect(await panels(rina)).toEqual(['href="/app/moderasi"'])
    expect(await panels(budi)).toBeNull()
    expect(await panels()).toBeNull()
  })

  it('offers editing in place, with the edit page as the link, only to who may edit', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari')
    const id = await ask(budi), reply = await answer(sari, id)
    const edits = async (who?: { cookie: string }) => [...(await open(PATH, who)).html.matchAll(/href="\/tanya\?sunting=(\d+)" data-edit="(\d+)"/g)].map(([, page, sheet]) => [Number(page), Number(sheet)])
    expect(await edits(budi)).toEqual([[id, id]])
    // Under her answer, and in place of the answer form.
    expect(await edits(sari)).toEqual([[reply, reply], [reply, reply]])
    expect(await edits()).toEqual([])
  })

  it('shows a waiting question to its author and moderators only (TC-02)', async () => {
    const { admin } = await community()
    const newcomer = await person(admin, 'baru', { approved: false }), sari = await person(admin, 'sari')
    await ask(newcomer)
    expect((await open(PATH)).status).toBe(404)
    expect((await open(PATH, sari)).status).toBe(404)
    for (const who of [newcomer, { cookie: admin }]) expect((await open(PATH, who)).html).toContain('Menunggu ditinjau moderator.')
    for (const path of ['/', '/tag', '/tag/tanggal', '/cari?q=zona', '/sitemap.xml', '/u/baru-uji']) expect([path, (await open(path)).html.includes(PATH)]).toEqual([path, false])
  })

  it('never renders HTML, script links, or images from a body (TC-17)', async () => {
    const { admin } = await community()
    await ask(admin, { body: '<img src=x onerror=alert(1)> <script>alert(2)</script>\n\n[klik](javascript:alert(3)) ![foto](https://contoh.id/a.png)\n\n[aman](https://contoh.id) dan `</script>`' })
    const { html } = await open(PATH, { cookie: admin })
    expect(html).not.toMatch(/<img src=x|<script>alert|href="javascript:|src="https:\/\/contoh\.id/)
    expect(html).toContain('<a href="https://contoh.id" target="_blank" rel="ugc nofollow noopener">aman</a>')
    expect(renderMarkdown('```js\nconst a = "<b>"\n```')).toBe('<pre><code class="language-js">const a = &quot;&lt;b&gt;&quot;\n</code></pre>\n')
    expect(plainText('## Judul\n- **tebal** dan `SELECT * FROM a`\n```\nkode\n```')).toBe('Judul tebal dan SELECT * FROM a')
    // A comment is plain text.
    await api(admin, 'POST', 'posts/1/comments', { body: '<b>tebal</b> **bintang**' })
    expect((await open(PATH, { cookie: admin })).html).toContain('&lt;b&gt;tebal&lt;/b&gt; **bintang**')
  })

  it('never gives a member’s username or email away (TC-24)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi-gmail'), sari = await person(admin, 'sari')
    await db(sql => {
      sql.exec("UPDATE users SET profile_email = 'budi.gmail@contoh.test', display_name = '' WHERE id = ?", budi.id)
      sql.exec("UPDATE uj_profiles SET handle = ? WHERE user_id = ?", `anggota-${budi.id}`, budi.id)
    })
    const id = await ask(budi), reply = await answer(budi, id)
    await api(budi, 'POST', `posts/${reply}/comments`, { body: 'Catatan tambahan' })
    await api(sari, 'POST', 'reports', { post_id: id, reason: 'spam' })
    await api(admin, 'PUT', `posts/${id}`, { ...(await api(admin, 'GET', `posts/${id}`)).body, body: 'Disunting oleh moderator sekarang.' })
    for (const who of [undefined, sari, { cookie: admin }]) for (const path of ['/', PATH, `/u/anggota-${budi.id}`, '/cari?q=zona', '/tag/tanggal', '/sitemap.xml', `/t/${id}/riwayat`]) expect([path, (await open(path, who)).html.match(/budi.gmail/i)]).toEqual([path, null])
    for (const path of ['tags', 'similar?q=zona', 'notifications', 'mod/reports', 'mod/queue', 'mod/deleted']) expect([path, JSON.stringify((await api(admin, 'GET', path)).body).match(/budi.gmail/i)]).toEqual([path, null])
  })

  it('describes an answered question for search engines, and redirects an old address (TC-26)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari'), tono = await person(admin, 'tono')
    const id = await ask(budi, { body: 'Teks dengan </script> dan `kode` di dalamnya.' })
    expect((await open(PATH)).html).not.toContain('application/ld+json')
    const a = await answer(sari, id), b = await answer(tono, id, 'Jawaban kedua yang belum diterima.')
    await api(budi, 'POST', `posts/${a}/accept`)
    forgetVisitors()
    const { html } = await open(PATH)
    const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)![1]!)
    expect(data).toMatchObject({ '@type': 'QAPage', mainEntity: {
      '@type': 'Question', name: QUESTION.title, answerCount: 2, author: { name: 'Budi Uji', url: 'http://example.com/u/budi-uji' },
      acceptedAnswer: { '@type': 'Answer', url: `http://example.com${PATH}?jawaban=${a}#j-${a}` }, suggestedAnswer: [{ url: `http://example.com${PATH}?jawaban=${b}#j-${b}` }],
    } })
    expect(html).toContain(`<link rel="canonical" href="http://example.com${PATH}"/>`)
    expect(await open(`/t/${id}/judul-lama?jawaban=${a}`)).toMatchObject({ status: 301, location: `${PATH}?jawaban=${a}` })
    expect(await open(`/t/${id}`)).toMatchObject({ status: 301, location: PATH })
    expect((await open('/cari?q=zona')).html).toContain('<meta name="robots" content="noindex"/>')
    expect((await open('/u/tono-uji')).html).not.toContain('noindex')
    expect((await open('/sitemap.xml')).html).toContain(`<loc>http://example.com${PATH}</loc>`)
    expect((await open('/robots.txt')).html).toContain('Sitemap: http://example.com/sitemap.xml')
  })

  it('writes no rows when pages are viewed (TC-27)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi')
    await ask(budi)
    const written = () => db(sql => sql.exec<{ n: number }>('SELECT total_changes() AS n').one().n)
    const before = await written()
    for (const who of [undefined, budi]) for (const path of ['/', PATH, '/tag', '/tag/tanggal', '/u/budi-uji', '/cari?q=zona', '/sitemap.xml', '/entah']) await open(path, who)
    for (const path of ['mine', 'profile', 'notifications', 'counts', 'similar?q=zona']) await api(budi, 'GET', path)
    expect(await written()).toBe(before)
  })

  it('shows points only while reputation is on (TC-12)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi', { points: 4321 })
    await ask(budi)
    expect((await open('/u/budi-uji')).html).toContain('4.321')
    expect((await open(PATH)).html).toContain('4.321')
    await setting(admin, 'reputation', { reputation: false })
    forgetVisitors()
    for (const path of ['/', PATH, '/u/budi-uji']) expect((await open(path)).html).not.toMatch(/4\.321|Poin reputasi|poin, tingkat/)
  })

  it('pages answers and finds the page of a linked one', async () => {
    const { admin } = await community()
    const id = await ask(admin)
    const last = await db(sql => {
      for (let n = 1; n <= 25; n++) sql.exec("INSERT INTO uj_posts (kind, question_id, body, status, created_at, updated_at) VALUES ('answer', ?, ?, 'published', '2026-03-01', '2026-03-01')", id, `Jawaban ke-${n}, cukup panjang.`)
      sql.exec('UPDATE uj_questions SET answer_count = 25 WHERE post_id = ?', id)
      sql.exec("INSERT INTO uj_search (rowid, title, body) SELECT id, '', body FROM uj_posts WHERE kind = 'answer'")
      return sql.exec<{ id: number }>('SELECT MAX(id) AS id FROM uj_posts').one().id
    })
    expect((await open(PATH)).html).toContain('Halaman 1 dari 2')
    const second = (await open(`${PATH}?jawaban=${last}`)).html
    expect(second).toContain('Halaman 2 dari 2')
    expect(second).toContain(`id="j-${last}"`)
    expect(second).toContain(`<link rel="canonical" href="http://example.com${PATH}?halaman=2"/>`)
    await expectCountsRight()
  })
})

describe('the visitors’ cache', () => {
  it('keeps a result for 30 seconds, never for signed-in people, and no failure', async () => {
    forgetVisitors()
    let loads = 0
    const load = async () => ++loads
    const at = 1_000_000
    expect([await forVisitors(null, 'x', load, at), await forVisitors(null, 'x', load, at + 29_999), await forVisitors(null, 'x', load, at + 30_000)]).toEqual([1, 1, 2])
    expect(await forVisitors({} as never, 'x', load, at + 30_001)).toBe(3)
    await expect(forVisitors(null, 'y', () => Promise.reject(new Error('putus')), at)).rejects.toThrow('putus')
    expect(await forVisitors(null, 'y', load, at)).toBe(4)
  })
})
