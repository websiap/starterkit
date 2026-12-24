import { describe, expect, it } from 'vitest'
import { answer, api, ask, community, db, person } from './test-helpers'
import * as queries from './queries'

const search = (query: string, page = 1) => db(sql => queries.search(sql, query, page))
const ids = async (query: string) => (await search(query)).items.map(item => item.id)

describe('search', () => {
  it('finds words in titles and answers, one result per question, only published (TC-15)', async () => {
    const { admin } = await community()
    const budi = await person(admin, 'budi'), sari = await person(admin, 'sari'), newcomer = await person(admin, 'baru', { approved: false })
    const id = await ask(budi, { title: 'Kompilasi gagal di komputer lama' })
    const other = await ask(budi, { title: 'Memilih basis data untuk toko', body: 'Butuh saran karena kompilasi laporan lambat.' })
    await answer(sari, id, 'Naikkan memori saat kompilasi, atau pakai swapfile.')
    const waiting = await ask(newcomer, { title: 'Kompilasi yang belum ditinjau' })
    expect(await ids('kompilasi')).toEqual([id, other])
    expect(await ids('SWAPFILE')).toEqual([id])
    // Every word must be there; short ones are looked for in titles.
    expect(await ids('kompilasi di')).toEqual([id])
    expect(await ids('di')).toEqual([id])
    for (const query of ['"', 'title:', 'a OR b"', 'NOT (kompilasi', '*', '%', '--', '']) expect(Array.isArray(await ids(query))).toBe(true)
    await api(admin, 'POST', `mod/posts/${waiting}/approve`)
    expect((await ids('kompilasi')).includes(waiting)).toBe(true)
    await api(admin, 'DELETE', `posts/${id}`)
    expect(await ids('swapfile')).toEqual([])
    expect(await ids('kompilasi')).not.toContain(id)
  })

  it('follows edits and pages its results', async () => {
    const { admin } = await community()
    const id = await ask(admin)
    await api(admin, 'PUT', `posts/${id}`, { ...(await api(admin, 'GET', `posts/${id}`)).body, title: 'Judul tentang penjadwalan ulang' })
    expect([await ids('penjadwalan'), await ids('mengatur')]).toEqual([[id], []])
    await db(sql => {
      for (let n = 1; n <= 25; n++) {
        const post = sql.exec<{ id: number }>("INSERT INTO uj_posts (kind, body, status, created_at, updated_at) VALUES ('question', ?, 'published', '2026-02-01', '2026-02-01') RETURNING id", `Isi pertanyaan nomor ${n} yang panjang`).one().id
        sql.exec("INSERT INTO uj_questions (post_id, title, slug, listed, created_at) VALUES (?, ?, 'x', 1, '2026-02-01')", post, `Pertanyaan bernomor ${n} untuk paging`)
        sql.exec('INSERT INTO uj_search (rowid, title, body) VALUES (?, ?, ?)', post, `Pertanyaan bernomor ${n} untuk paging`, 'isi')
      }
    })
    const first = await search('bernomor'), second = await search('bernomor', 2)
    expect([first.items.length, first.next, second.items.length, second.next]).toEqual([20, '2', 5, null])
    expect(new Set([...first.items, ...second.items].map(item => item.id)).size).toBe(25)
  })

  it('suggests at most 5 questions that share words with a title (TC-16)', async () => {
    const { admin } = await community()
    for (let n = 1; n <= 6; n++) await ask(admin, { title: `Mengatur zona waktu server nomor ${n}` })
    await ask(admin, { title: 'Resep rendang untuk pemula' })
    const similar = async (title: string) => (await api(admin, 'GET', `similar?q=${encodeURIComponent(title)}`)).body.items as { title: string }[]
    const found = await similar('Bagaimana cara memilih zona untuk server?')
    expect(found).toHaveLength(5)
    expect(found.every(item => item.title.includes('zona'))).toBe(true)
    expect(await similar('Bagaimana cara yang untuk')).toEqual([])
  })
})

describe('lists', () => {
  it('sorts and pages with a cursor, for everything and for a small or a large tag', async () => {
    const { admin } = await community()
    await ask(admin)
    const made = await db(sql => {
      const tag = sql.exec<{ id: number }>("SELECT id FROM uj_tags WHERE slug = 'tanggal'").one().id
      for (let n = 0; n < 44; n++) {
        const at = new Date(Date.UTC(2026, 1, 1 + (n % 22))).toISOString()
        const post = sql.exec<{ id: number }>("INSERT INTO uj_posts (kind, body, status, created_at, updated_at) VALUES ('question', 'Isi pertanyaan yang panjang', 'published', ?, ?) RETURNING id", at, at).one().id
        sql.exec("INSERT INTO uj_questions (post_id, title, slug, listed, hot, answer_count, created_at) VALUES (?, 'Pertanyaan untuk daftar', 'x', 1, ?, ?, ?)", post, (n * 7) % 45, n % 2, at)
        sql.exec('INSERT INTO uj_question_tags (question_id, tag_id) VALUES (?, ?)', post, tag)
      }
      return tag
    })
    const all = (sort: 'terbaru' | 'ramai' | 'belum', count: number | null) => db(sql => {
      const tag = count === null ? null : { id: made, slug: 'tanggal', name: 'Tanggal', description: `${count}`, question_count: count }
      const seen: number[] = []
      for (let cursor: string | null = null, page = 0; page < 5; page++) {
        const list = queries.listQuestions(sql, sort, tag && { ...tag, id: made }, cursor)
        seen.push(...list.items.map(item => item.id))
        if (!(cursor = list.next)) break
      }
      return seen
    })
    for (const sort of ['terbaru', 'ramai', 'belum'] as const) {
      const column = sort === 'ramai' ? 'hot' : 'created_at'
      const expected = await db(sql => sql.exec<{ id: number }>(`SELECT post_id AS id FROM uj_questions WHERE listed = 1 ${sort === 'belum' ? 'AND answer_count = 0' : ''} ORDER BY ${column} DESC, post_id DESC`).toArray().map(row => row.id))
      expect(await all(sort, null)).toEqual(expected)
      await db(sql => { queries.listTags(sql) })
      expect(await all(sort, 45)).toEqual(expected)
      await api(admin, 'PUT', 'profile', { bio: sort })
      // A large tag's newest follow the order in which they were asked.
      expect(await all(sort, 5000)).toEqual(sort === 'terbaru' ? [...expected].sort((a, b) => b - a) : expected)
      await api(admin, 'PUT', 'profile', { bio: '' })
    }
    expect((await db(sql => queries.listQuestions(sql, 'terbaru', null, 'bukan-kursor'))).items).toHaveLength(20)
  })
})
