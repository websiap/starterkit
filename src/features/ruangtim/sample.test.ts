import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Me } from './contract'
import type { PersonReport } from './contract-reports'
import type { SearchPage } from './contract-search'
import { RESET_CLEARS, RESET_DERIVED, RESET_KEEPS } from './sample'
import { api, joinAs, type Session } from './test-kit'

const DAY = 86_400_000
const main = () => env.DB.get(env.DB.idFromName('main'))
const query = <T>(sql: string, ...params: unknown[]) => runInDurableObject(main(), (_, state) => state.storage.sql.exec(sql, ...params).toArray() as T[])
const rows = async (sql: string) => (await query<{ n: number }>(sql))[0]!.n

async function owner(): Promise<Session> {
  const { cookie, user } = await bootstrapAdmin('rina')
  return { cookie, id: user.id, name: 'Rina' }
}
const seed = (session: Session) => api<{ people: number; rooms: number; cards: number }>(session, '/api/admin/ruangtim/sample', 'POST', {})
const reset = (session: Session, confirm?: string) => api(session, '/api/admin/ruangtim/sample', 'DELETE', { confirm })
const lastDays = (days: number) => {
  const to = new Date().toISOString().slice(0, 10)
  return `from=${new Date(Date.parse(to) - (days - 1) * DAY).toISOString().slice(0, 10)}&to=${to}`
}

describe('sample data', () => {
  it('fills an empty workspace with a fictional company and a month of history, once', async () => {
    const rina = await owner()
    const before = await rows("SELECT count(*) AS n FROM rt_rooms")
    const made = await seed(rina)
    expect(made.status).toBe(201)
    expect(made.body).toMatchObject({ people: 10, rooms: 6 })
    expect(made.body.cards).toBeGreaterThan(50)

    const me = (await api<Me>(rina, '/api/ruangtim/me')).body
    expect(me.company.sample).toBe(true)
    expect(me.company.people).toBe(10)
    expect(me.fullName).toBe('Rina') // the owner keeps their own name
    expect(await rows('SELECT count(*) AS n FROM rt_members WHERE sample = 1')).toBe(9)
    expect(await rows("SELECT count(*) AS n FROM rt_rooms WHERE kind <> 'hq'")).toBe(5)
    expect(await rows('SELECT count(*) AS n FROM rt_messages')).toBeGreaterThan(15)
    expect(await rows('SELECT count(*) AS n FROM rt_checkin_answers')).toBeGreaterThan(20)
    // History: cards made up to a month ago, and their activity moved with them.
    expect(await rows(`SELECT count(*) AS n FROM rt_cards WHERE created_at < ${Date.now() - 20 * DAY}`)).toBeGreaterThan(5)
    expect(await rows(`SELECT count(*) AS n FROM rt_activity WHERE created_at < ${Date.now() - 20 * DAY}`)).toBeGreaterThan(5)
    // Rows it leaves (about 2,100 on 2026-12-12; writes are a few times more, counting indexes and updates): well
    // inside the free plan's daily 100,000 written rows, so the dialog needs no warning.
    const tables = (await query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'rt\\_%' ESCAPE '\\'")).map(row => row.name)
    const left = await rows(`SELECT ${tables.map(name => `(SELECT count(*) FROM "${name}")`).join(' + ')} AS n`) - before
    expect(left).toBeLessThan(10_000)

    // Laporan of a colleague has finished and late work in the last 30 days.
    const sinta = (await query<{ user_id: number }>("SELECT user_id FROM rt_members WHERE full_name = 'Sinta Maharani'"))[0]!.user_id
    const report = (await api<PersonReport>(rina, `/api/ruangtim/reports?${lastDays(30)}&person=${sinta}`)).body
    expect(report.counts.done).toBeGreaterThan(2)
    expect(report.counts.doneLate).toBeGreaterThan(0)
    // Search finds it.
    expect((await api<SearchPage>(rina, '/api/ruangtim/search?q=granit')).body.hits.length).toBeGreaterThan(0)

    expect((await seed(rina)).status).toBe(409)
  })

  it('is only for the Super User of an empty workspace', async () => {
    const rina = await owner()
    const ade = await joinAs(rina.cookie, 'ade@example.test', 'admin', 'Ade Admin')
    expect((await seed(ade)).status).toBe(403)
    expect((await seed(rina)).status).toBe(409) // someone joined already
  })

  it('makes people who cannot sign in, be invited around, or take over', async () => {
    const rina = await owner()
    await seed(rina)
    const [budi] = await query<{ id: number; email: string }>("SELECT u.id, u.email FROM users u JOIN rt_members m ON m.user_id = u.id WHERE m.full_name = 'Budi Santoso'")
    expect(budi!.email).toBe('budi@contoh.invalid')
    for (const password of ['', '!contoh', 'Demo-2026!']) {
      expect((await call('/api/auth/login', { method: 'POST', body: { username: budi!.email, password } })).status).not.toBe(200)
    }
    const invite = await api(rina, '/api/ruangtim/invitations', 'POST', { text: 'tamu@example.test', role: 'member' })
    expect(invite).toMatchObject({ status: 409, body: { error: 'Hapus data contoh dulu sebelum mengundang tim.' } })
    expect((await call(`/api/admin/ruangtim/members/${budi!.id}/password`, { method: 'POST', cookie: rina.cookie })).status).toBe(409)
    expect((await call('/api/admin/ruangtim/transfer', { method: 'POST', cookie: rina.cookie, body: { userId: budi!.id } })).status).toBe(409)
  })

  it('is removed with everything made meanwhile, after typing HAPUS; then the workspace can start again', async () => {
    const rina = await owner()
    // HQ as a new workspace has it: its board, lists, and chat.
    const hqShape = () => query("SELECT (SELECT count(*) FROM rt_boards b JOIN rt_rooms r ON r.id = b.room_id WHERE r.kind = 'hq') AS boards, (SELECT count(*) FROM rt_lists l JOIN rt_boards b ON b.id = l.board_id JOIN rt_rooms r ON r.id = b.room_id WHERE r.kind = 'hq') AS lists, (SELECT count(*) FROM rt_conversations c JOIN rt_rooms r ON r.id = c.room_id WHERE r.kind = 'hq') AS chats")
    const hq = await hqShape()
    expect((await reset(rina, 'HAPUS')).status).toBe(409) // nothing to remove
    await seed(rina)
    expect((await reset(rina)).status).toBe(400)
    expect((await reset(rina, 'hapus')).status).toBe(400)
    expect((await reset(rina, 'HAPUS')).status).toBe(200)

    const me = (await api<Me>(rina, '/api/ruangtim/me')).body
    expect(me.company).toMatchObject({ sample: false, people: 1 })
    expect(me.rooms.map(room => room.kind)).toEqual(['hq'])
    expect(me.prefs.favorites).toEqual([])
    expect(await rows('SELECT count(*) AS n FROM users')).toBe(1)
    for (const table of ['rt_cards', 'rt_messages', 'rt_activity', 'rt_notifications', 'rt_posts', 'rt_events', 'rt_checkins', 'rt_docs', 'rt_search']) {
      const left = await rows(`SELECT count(*) AS n FROM ${table} WHERE ${table === 'rt_search' ? "kind <> 'room'" : '1'}`)
      expect(left, table).toBe(0)
    }
    expect(await hqShape()).toEqual(hq)
    expect((await api(rina, `/api/ruangtim/rooms/${me.rooms[0]!.id}`)).body).toMatchObject({ conversationId: expect.any(Number) })
    // A clean start: sample data can be made again.
    expect((await seed(rina)).status).toBe(201)
  })

  it('accounts for every table of the plugin in a reset', async () => {
    const tables = (await query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'rt\\_%' ESCAPE '\\' AND name NOT LIKE 'rt\\_search\\_%' ESCAPE '\\'")).map(row => row.name).sort()
    expect(tables).toEqual([...RESET_CLEARS, ...Object.keys(RESET_KEEPS), ...RESET_DERIVED].sort())
  })
})
