// A leader's week (SPEC "A leader's week"): when Beranda shows the plan and the review, the plan's contents, and the
// team's overdue cards.
import { describe, expect, it } from 'vitest'
import { dayStart } from './app/format'
import { rhythmOf } from './app/rhythm'
import type { HomeFeed, WeekPlan } from './contract-comm'
import type { Board } from './contract-tasks'
import { api, company, room, type Session } from './test-kit'

const TZ = 'Asia/Jakarta'
const at = (key: string, hour: number) => dayStart(key, TZ) + hour * 3_600_000
const DAY = 86_400_000

describe('rhythmOf', () => {
  it('plans on Monday and reviews from Friday noon, in the company time zone', () => {
    expect(rhythmOf(at('2026-11-16', 8), TZ)).toBe('plan') // Monday
    expect(rhythmOf(at('2026-11-16', 0) + 60_000, TZ)).toBe('plan')
    expect(rhythmOf(at('2026-11-17', 9), TZ)).toBeNull()
    expect(rhythmOf(at('2026-11-20', 11), TZ)).toBeNull() // Friday morning
    expect(rhythmOf(at('2026-11-20', 13), TZ)).toBe('review')
    expect(rhythmOf(at('2026-11-21', 13), TZ)).toBeNull() // Saturday
    expect(rhythmOf(at('2026-11-16', 6), 'UTC')).toBeNull() // Monday 06.00 in Jakarta is still Sunday in UTC
  })
})

async function setup() {
  const people = await company()
  const roomId = await room(people.manager, 'Proyek A', [people.member, people.contributor])
  const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
  const card = async (by: Session, name: string, memberIds: number[], dueAt?: number) => {
    const id = (await api<{ id: number }>(by, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name, memberIds })).body.id
    if (dueAt !== undefined) await api(by, `/api/ruangtim/cards/${id}`, 'PATCH', { dueAt })
    return id
  }
  return { people, roomId, board, card }
}

describe('Rencana minggu ini', () => {
  it('lists every other member of the rooms I lead with their cards due this week', async () => {
    const { people, roomId, card } = await setup()
    const plan0 = (await api<WeekPlan>(people.manager, '/api/ruangtim/home/week')).body
    const weekEnd = dayStart(plan0.to, TZ) + DAY
    const weekStart = dayStart(plan0.from, TZ)
    await card(people.manager, 'Minggu ini', [people.member.id], Math.min(weekEnd - 3_600_000, Date.now() + 3_600_000))
    await card(people.manager, 'Minggu depan', [people.member.id], weekEnd + DAY)
    await card(people.manager, 'Telat lama', [people.member.id], weekStart - 2 * DAY)
    await card(people.contributor, 'Tanpa anggota', [], Date.now() + 60_000)

    const plan = (await api<WeekPlan>(people.manager, '/api/ruangtim/home/week')).body
    expect(plan.rooms.map(entry => entry.name)).toEqual(['Proyek A']) // not HQ
    const roomPlan = plan.rooms[0]!
    expect(roomPlan.id).toBe(roomId)
    expect(roomPlan.people.map(person => person.id).sort()).toEqual([people.member.id, people.contributor.id].sort()) // not myself
    expect(roomPlan.people.find(person => person.id === people.member.id)).toMatchObject({ week: [{ name: 'Minggu ini' }], overdue: 1 })
    expect(roomPlan.people.find(person => person.id === people.contributor.id)!.week.map(entry => entry.name)).toEqual(['Tanpa anggota'])

    expect((await api(people.member, '/api/ruangtim/home/week')).status).toBe(403)
    expect((await api(people.contributor, '/api/ruangtim/home/week')).status).toBe(403) // a company leader's view
  })
})

describe('team overdue on Beranda', () => {
  it('shows a leader the late cards of others in their rooms, not their own, and nothing to members', async () => {
    const { people, card } = await setup()
    const past = Date.now() - DAY
    await card(people.manager, 'Telat Budi', [people.member.id], past)
    await card(people.manager, 'Telat saya', [people.manager.id], past)
    await card(people.manager, 'Belum telat', [people.member.id], Date.now() + DAY)
    const secret = await card(people.contributor, 'Telat rahasia', [people.contributor.id], past)
    expect((await api(people.contributor, `/api/ruangtim/cards/${secret}`, 'PATCH', { secret: true })).status).toBe(200)

    const feed = (await api<HomeFeed>(people.manager, '/api/ruangtim/home')).body
    expect(feed.teamOverdue.map(entry => [entry.name, entry.owners])).toEqual([['Telat Budi', ['Budi Anggota']]])
    expect((await api<HomeFeed>(people.member, '/api/ruangtim/home')).body.teamOverdue).toEqual([])
    // Pengelolaan lead every room, even ones they are not in, and see secret cards.
    const admin = (await api<HomeFeed>(people.admin, '/api/ruangtim/home')).body
    expect(admin.teamOverdue.map(entry => entry.name).sort()).toEqual(['Telat Budi', 'Telat rahasia', 'Telat saya'])
    expect((await api<WeekPlan>(people.admin, '/api/ruangtim/home/week')).body.rooms.map(entry => entry.name)).toEqual(['Proyek A'])
  })
})
