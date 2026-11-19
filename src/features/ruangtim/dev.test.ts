// The development-only backdate route (dev.ts) used by `bun run seed:demo` for a month of history.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Board } from './contract-tasks'
import { backdate } from './dev'
import { api, company, room } from './test-kit'

const main = () => env.DB.get(env.DB.idFromName('main'))
const query = <T>(sql: string, ...params: unknown[]) => runInDurableObject(main(), (_, state) => state.storage.sql.exec(sql, ...params).toArray() as T[])
const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const DAY = 86_400_000

describe('dev backdate', () => {
  it('moves a card, its moves, ticks, comments, and their activity back; adds past check-in rounds', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Proyek A', [people.member])
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
    const [todo, doing, done] = board.lists
    const card = (await api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId: todo!.id, name: 'Gambar kerja', memberIds: [people.member.id] })).body.id
    const other = (await api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId: todo!.id, name: 'Tidak disentuh' })).body.id
    const checklist = (await api<{ id: number }>(people.manager, `/api/ruangtim/cards/${card}/checklists`, 'POST', { name: 'Langkah' })).body.id
    const item = (await api<{ id: number }>(people.manager, `/api/ruangtim/checklists/${checklist}/items`, 'POST', { name: 'Ukur' })).body.id
    await api(people.member, `/api/ruangtim/checklist-items/${item}`, 'PATCH', { completed: true })
    await api(people.member, `/api/ruangtim/cards/${card}/move`, 'POST', { listId: doing!.id, index: null })
    await api(people.member, `/api/ruangtim/cards/${card}/move`, 'POST', { listId: done!.id, index: null })
    const comment = (await api<{ id: number }>(people.member, `/api/ruangtim/cards/${card}/comments`, 'POST', { content: doc('Selesai') })).body.id
    const checkin = (await api<{ id: number }>(people.manager, '/api/ruangtim/checkins', 'POST', { roomId, question: 'Kerja apa hari ini?', days: [0, 1, 2, 3, 4], time: '09:00' })).body.id
    const before = await query<{ id: number }>('SELECT id FROM rt_activity WHERE target_id = ? AND target_type = ?', other, 'card')

    const now = Date.now()
    const times = [now - 20 * DAY, now - 15 * DAY, now - 12 * DAY]
    const result = await api(people.admin, '/api/admin/ruangtim/dev/backdate', 'POST', {
      cards: [{ id: card, at: times }],
      items: [{ id: item, completedAt: now - 18 * DAY }],
      comments: [{ id: comment, createdAt: now - 11 * DAY }],
      rounds: [{ checkinId: checkin, opensAt: now - 7 * DAY, answers: [{ userId: people.member.id, text: 'Gambar kerja dapur', createdAt: now - 7 * DAY + 3_600_000 }] }],
    })
    expect(result).toEqual({ status: 200, body: { cards: 1, items: 1, comments: 1, rounds: 1, answers: 1 } })

    expect(await query('SELECT created_at, moved_at, complete_type, complete_set_at FROM rt_cards WHERE id = ?', card))
      .toEqual([{ created_at: times[0], moved_at: times[2], complete_type: 'done', complete_set_at: times[2] }])
    expect((await query<{ at: number }>('SELECT at FROM rt_card_moves WHERE card_id = ? ORDER BY id', card)).map(row => row.at)).toEqual(times)
    expect((await query<{ action: string; created_at: number }>(`SELECT action, created_at FROM rt_activity WHERE target_type = 'card' AND target_id = ? ORDER BY created_at`, card))
      .map(row => [row.action, row.created_at])).toEqual([
      ['card.create', times[0]], ['checklist.complete', now - 18 * DAY], ['card.move', times[1]], ['card.move', times[2]], ['comment.create', now - 11 * DAY],
    ].sort((a, b) => (a[1] as number) - (b[1] as number)))
    expect(await query('SELECT completed_at FROM rt_checklist_items WHERE id = ?', item)).toEqual([{ completed_at: now - 18 * DAY }])
    expect(await query('SELECT created_at FROM rt_comments WHERE id = ?', comment)).toEqual([{ created_at: now - 11 * DAY }])
    expect(await query('SELECT opens_at FROM rt_checkin_rounds WHERE checkin_id = ?', checkin)).toEqual([{ opens_at: now - 7 * DAY }])
    expect(await query('SELECT user_id, body_text FROM rt_checkin_answers WHERE checkin_id = ?', checkin)).toEqual([{ user_id: people.member.id, body_text: 'Gambar kerja dapur' }])
    // Nothing else moved.
    expect((await query<{ created_at: number }>('SELECT created_at FROM rt_cards WHERE id = ?', other))[0]!.created_at).toBeGreaterThan(now - 60_000)
    expect(await query('SELECT id FROM rt_activity WHERE target_id = ? AND target_type = ?', other, 'card')).toEqual(before)
  })

  it('refuses non-admins, bad rows, future times, and old companies; is 404 outside development', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Proyek B')
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
    const card = (await api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Kartu' })).body.id
    const now = Date.now()

    expect((await api(people.manager, '/api/admin/ruangtim/dev/backdate', 'POST', { cards: [] })).status).toBe(403) // the starter guards /api/admin
    expect((await api(people.admin, '/api/admin/ruangtim/dev/backdate', 'POST', { cards: [{ id: card, at: [now - DAY, now - DAY] }] })).status).toBe(400) // one move row only
    expect((await api(people.admin, '/api/admin/ruangtim/dev/backdate', 'POST', { cards: [{ id: card, at: [now + DAY] }] })).status).toBe(400)
    expect((await api(people.admin, '/api/admin/ruangtim/dev/backdate', 'POST', { cards: 'x' })).status).toBe(400)

    const off = await runInDurableObject(main(), (_, state) => backdate(state.storage, people.admin.id, { cards: [{ id: card, at: [now - DAY] }] }, false))
    expect(off).toMatchObject({ status: 404 })
    await query('UPDATE rt_members SET joined_at = ? WHERE user_id = ?', now - 2 * DAY, people.owner.id)
    expect((await api(people.admin, '/api/admin/ruangtim/dev/backdate', 'POST', { cards: [{ id: card, at: [now - DAY] }] })).status).toBe(409)
    expect((await query<{ created_at: number }>('SELECT created_at FROM rt_cards WHERE id = ?', card))[0]!.created_at).toBeGreaterThan(now - 60_000)
  })
})
