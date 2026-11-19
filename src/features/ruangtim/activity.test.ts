// Aktivitas: the sentences (contract-activity.ts) and the feed (activity.ts): who sees which lines, filters, pages,
// and the retention sweep.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { setClock } from './clock'
import { describeActivity, parseActivityQuery, type ActivityPage } from './contract-activity'
import type { Board } from './contract-tasks'
import { api, company, room } from './test-kit'

const main = () => env.DB.get(env.DB.idFromName('main'))
const query = <T>(sql: string, ...params: unknown[]) => runInDurableObject(main(), (_, state) => state.storage.sql.exec(sql, ...params).toArray() as T[])
const DAY = 86_400_000

describe('describeActivity', () => {
  const person = (id: number) => (id === 7 ? 'Budi' : 'mantan anggota')
  it('reads as a sentence with the item as its object', () => {
    expect(describeActivity('card.move', { name: 'Denah', from: 'Dikerjakan', to: 'Selesai' }, person)).toEqual({ verb: 'memindahkan', object: 'Denah', rest: 'dari Dikerjakan ke Selesai' })
    expect(describeActivity('card.rename', { name: 'Denah v2', from: 'Denah' }, person)).toEqual({ verb: 'mengganti nama tugas “Denah” menjadi', object: 'Denah v2', rest: '' })
    expect(describeActivity('card.due', { name: 'Denah', at: null }, person).verb).toBe('menghapus tenggat tugas')
    expect(describeActivity('checklist.complete', { name: 'Ukur', card: 'Survei' }, person)).toEqual({ verb: 'mencentang', object: 'Ukur', rest: 'di “Survei”' })
    expect(describeActivity('file.upload', { name: 'foto.png', card: 'Survei' }, person).rest).toBe('ke “Survei”')
    expect(describeActivity('room.member.add', { userId: 7 }, person)).toEqual({ verb: 'menambahkan Budi ke ruang ini', object: null, rest: '' })
    expect(describeActivity('room.member.role', { userId: 8, role: 'contributor' }, person).verb).toBe('mengubah peran mantan anggota di ruang ini menjadi Kontributor')
    expect(describeActivity('card.public', { name: 'Gaji' }, person)).toEqual({ verb: 'membuka tugas', object: 'Gaji', rest: 'untuk semua anggota ruang' })
    expect(describeActivity('something.new', { name: 'X' }, person)).toEqual({ verb: 'something.new', object: 'X', rest: '' })
  })
})

describe('parseActivityQuery', () => {
  const parse = (search: string) => parseActivityQuery(name => new URLSearchParams(search).get(name) ?? undefined)
  it('accepts filters and a cursor, refuses the rest', () => {
    expect(parse('from=2026-11-01&to=2026-11-07&feature=tasks&room=2&person=3&before=1790000000000-42'))
      .toEqual({ from: '2026-11-01', to: '2026-11-07', feature: 'tasks', roomId: 2, actorId: 3, before: { at: 1790000000000, id: 42 } })
    expect(parse('')).toEqual({ from: null, to: null, feature: null, roomId: null, actorId: null, before: null })
    for (const bad of ['from=2026-11-01', 'from=2026-11-07&to=2026-11-01', 'feature=chat', 'room=x', 'before=12']) expect(parse(bad), bad).toMatchObject({ status: 400 })
  })
})

describe('activity feed', () => {
  it('shows leaders the lines of rooms they see, only for items they may open, newest first', async () => {
    const people = await company()
    const shared = await room(people.manager, 'Proyek A', [people.member, people.contributor])
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${shared}/board`)).body
    const [todo, doing] = board.lists
    const card = (await api<{ id: number }>(people.member, '/api/ruangtim/cards', 'POST', { listId: todo!.id, name: 'Denah', memberIds: [people.member.id] })).body.id
    await api(people.member, `/api/ruangtim/cards/${card}/move`, 'POST', { listId: doing!.id, index: null })
    const secret = (await api<{ id: number }>(people.contributor, '/api/ruangtim/cards', 'POST', { listId: todo!.id, name: 'Gaji rahasia', memberIds: [people.contributor.id] })).body.id
    expect((await api(people.contributor, `/api/ruangtim/cards/${secret}`, 'PATCH', { secret: true })).status).toBe(200)
    const closed = await room(people.admin, 'Direksi', [people.contributor])

    const managerFeed = (await api<ActivityPage>(people.manager, '/api/ruangtim/activity')).body
    const texts = managerFeed.lines.map(line => `${line.actor?.name} ${line.verb} ${line.object ?? ''}`.trim())
    expect(texts[0]).toBe('Budi Anggota memindahkan Denah')
    expect(managerFeed.lines[0]).toMatchObject({ rest: `dari ${todo!.name} ke ${doing!.name}`, room: { id: shared, name: 'Proyek A' }, link: `/app/ruang/${shared}/tugas?kartu=${card}` })
    expect(texts).toContain('Budi Anggota membuat tugas Denah')
    expect(texts.some(text => text.includes('Gaji rahasia'))).toBe(false)
    expect(managerFeed.lines.some(line => line.room?.id === closed)).toBe(false)
    expect(managerFeed.next).toBeNull()

    // Pengelolaan sees everything; members have no feed.
    const adminFeed = (await api<ActivityPage>(people.admin, '/api/ruangtim/activity')).body
    expect(adminFeed.lines.filter(line => line.object === 'Gaji rahasia').map(line => line.verb)).toEqual(['merahasiakan tugas', 'membuat tugas'])
    expect(adminFeed.lines.some(line => line.room?.id === closed)).toBe(true)
    expect((await api(people.member, '/api/ruangtim/activity')).status).toBe(403)
    expect((await api(people.member, '/api/ruangtim/activity/options')).status).toBe(403)
    expect((await api(people.manager, `/api/ruangtim/activity?room=${closed}`)).status).toBe(404)
  })

  it('filters by feature, room, person, and period, and pages by time', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Proyek A', [people.member])
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
    for (let index = 0; index < 55; index++) await api(people.member, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: `Tugas ${index}` })
    await api(people.manager, '/api/ruangtim/posts', 'POST', { roomId, title: 'Rapat Senin', body: null })

    const posts = (await api<ActivityPage>(people.manager, '/api/ruangtim/activity?feature=posts')).body
    expect(posts.lines.map(line => [line.verb, line.object])).toEqual([['membuat pengumuman', 'Rapat Senin']])
    const byMember = (await api<ActivityPage>(people.manager, `/api/ruangtim/activity?person=${people.member.id}&room=${roomId}`)).body
    expect(byMember.lines).toHaveLength(50)
    expect(byMember.lines.every(line => line.actor?.id === people.member.id)).toBe(true)
    expect(byMember.lines[0]!.object).toBe('Tugas 54')
    const second = (await api<ActivityPage>(people.manager, `/api/ruangtim/activity?person=${people.member.id}&room=${roomId}&before=${byMember.next}`)).body
    expect(second.lines.map(line => line.object)).toEqual(['Tugas 4', 'Tugas 3', 'Tugas 2', 'Tugas 1', 'Tugas 0'])
    expect(second.next).toBeNull()

    // A period in the past holds nothing yet; move one line back and it shows there.
    const old = Date.now() - 10 * DAY
    await query("UPDATE rt_activity SET created_at = ? WHERE action = 'post.create'", old)
    const day = new Date(old + 7 * 3_600_000).toISOString().slice(0, 10)
    expect((await api<ActivityPage>(people.manager, `/api/ruangtim/activity?from=${day}&to=${day}`)).body.lines.map(line => line.object)).toEqual(['Rapat Senin'])
  })

  it('the daily sweep drops lines older than the setting', async () => {
    const people = await company()
    await room(people.manager, 'Proyek A', [people.member]) // room.create and room.member.add
    const now = Date.now()
    await query('UPDATE rt_activity SET created_at = ? WHERE id = (SELECT min(id) FROM rt_activity)', now - 400 * DAY)
    await query("UPDATE rt_activity SET created_at = ? WHERE id = (SELECT max(id) FROM rt_activity)", now - 300 * DAY)
    const before = (await query<{ n: number }>('SELECT count(*) AS n FROM rt_activity'))[0]!.n
    await query("UPDATE rt_jobs SET run_at = ? WHERE kind = 'retention_sweep'", now)
    await runInDurableObject(main(), async instance => {
      setClock(now + 60_000)
      try { await (instance as unknown as { alarm: () => Promise<void> }).alarm() } finally { setClock(null) }
    })
    expect((await query<{ n: number }>('SELECT count(*) AS n FROM rt_activity'))[0]!.n).toBe(before - 1)
    expect(await query('SELECT 1 FROM rt_activity WHERE created_at < ?', now - 365 * DAY)).toEqual([])
  })
})
