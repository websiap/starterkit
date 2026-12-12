// Laporan Kinerja: the pure rules (reports.ts) and the API (report-data.ts): who sees whose report, and the numbers.
import { describe, expect, it } from 'vitest'
import { dayStart } from './app/format'
import type { PersonReport, ReportOptions, TeamReport } from './contract-reports'
import type { Board } from './contract-tasks'
import {
  adviceOf, blockersOf, chartOf, countsOf, periodOf, rate, ratingOf, scoreOf, statusOf, type Counts, type ReportCard,
} from './reports'
import { toCsv } from './app/reports/csv'
import { presetRange } from './app/reports/periods'
import { api, company, room, type Session } from './test-kit'

const TZ = 'Asia/Jakarta'
const DAY = 86_400_000
// A finished week: Monday 2 to Sunday 8 November 2026, judged a month later.
const WEEK = periodOf('2026-11-02', '2026-11-08', TZ, Date.UTC(2026, 11, 10))
const on = (day: number, hour = 12) => dayStart(`2026-11-${String(day).padStart(2, '0')}`, TZ) + hour * 3_600_000

let nextId = 1
const card = (fields: Partial<ReportCard>): ReportCard => ({
  id: nextId++, name: `Kartu ${nextId}`, roomId: 1, roomName: 'Ruang', listName: 'Antrean', completeType: 'todo', completeSetAt: null,
  dueAt: null, createdAt: on(1), firstMoveAt: null, ...fields,
})
const counts = (fields: Partial<Counts>): Counts => {
  const base = { done: 0, late: 0, doing: 0, todo: 0, blocked: 0, doneLate: 0, lateLong: 0, ...fields }
  return { ...base, total: base.done + base.late + base.doing + base.todo }
}

describe('periodOf', () => {
  it('covers whole days in the company time zone, judged now while the period runs', () => {
    expect(WEEK.start).toBe(Date.UTC(2026, 10, 1, 17)) // Monday 00:00 WIB
    expect(WEEK.end).toBe(Date.UTC(2026, 10, 8, 17))
    expect(WEEK.cutoff).toBe(WEEK.end)
    const running = periodOf('2026-11-02', '2026-11-08', TZ, on(4))
    expect(running.cutoff).toBe(on(4))
  })
})

describe('presetRange', () => {
  it('gives whole weeks from Monday, calendar months, and the last 30 days', () => {
    const today = '2026-11-19' // a Thursday
    expect(presetRange('minggu-ini', today)).toEqual({ from: '2026-11-16', to: '2026-11-22' })
    expect(presetRange('minggu-lalu', today)).toEqual({ from: '2026-11-09', to: '2026-11-15' })
    expect(presetRange('bulan-ini', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(presetRange('bulan-lalu', today)).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(presetRange('bulan-lalu', '2026-03-05')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(presetRange('30-hari', today)).toEqual({ from: '2026-10-21', to: '2026-11-19' })
    expect(presetRange('minggu-ini', '2026-11-22')).toEqual({ from: '2026-11-16', to: '2026-11-22' }) // Sunday
  })
})

describe('toCsv', () => {
  it('quotes fields with commas, quotes, semicolons, or line breaks', () => {
    expect(toCsv([['Tugas', 'Status'], ['Pesan granit, top table', 'Selesai'], ['Kata "rahasia"', null], ['a;b', 'baris\nbaru']]))
      .toBe('Tugas,Status\r\n"Pesan granit, top table",Selesai\r\n"Kata ""rahasia""",\r\n"a;b","baris\nbaru"')
  })
})

describe('statusOf', () => {
  it('follows SPEC: done in the period, late, in progress, not started, cancelled', () => {
    expect(statusOf(card({ completeType: 'done', completeSetAt: on(3) }), WEEK)).toBe('done')
    expect(statusOf(card({ dueAt: on(5) }), WEEK)).toBe('late')
    expect(statusOf(card({ dueAt: on(20) }), WEEK)).toBe('doing')
    expect(statusOf(card({}), WEEK)).toBe('todo')
    expect(statusOf(card({ completeType: 'blocked', completeSetAt: on(3) }), WEEK)).toBe('blocked')
  })

  it('judges at the cut-off: finished later counts as open, made later or finished earlier does not count', () => {
    expect(statusOf(card({ completeType: 'done', completeSetAt: on(10), dueAt: on(6) }), WEEK)).toBe('late')
    expect(statusOf(card({ completeType: 'done', completeSetAt: on(10), dueAt: on(12) }), WEEK)).toBe('doing')
    expect(statusOf(card({ createdAt: on(9) }), WEEK)).toBeNull()
    expect(statusOf(card({ createdAt: on(1, 0) - DAY, completeType: 'done', completeSetAt: on(1) }), WEEK)).toBeNull()
    // While the week runs, a card due later this week is still in progress.
    expect(statusOf(card({ dueAt: on(6) }), periodOf('2026-11-02', '2026-11-08', TZ, on(4)))).toBe('doing')
  })
})

describe('counts, score, rating, advice', () => {
  it('counts late finishes and long-late cards, and leaves Batal out of the total', () => {
    const rated = rate([
      card({ completeType: 'done', completeSetAt: on(4), dueAt: on(3) }),
      card({ completeType: 'done', completeSetAt: on(4), dueAt: on(5) }),
      card({ dueAt: on(2) }), // 6 days late at the cut-off
      card({ dueAt: on(7) }),
      card({ completeType: 'blocked' }),
    ], WEEK)
    expect(countsOf(rated, WEEK)).toEqual({ done: 2, late: 2, doing: 0, todo: 0, blocked: 1, doneLate: 1, lateLong: 1, total: 4 })
  })

  it('scores (3S + D − 2T) / N with the thresholds of SPEC', () => {
    expect(scoreOf(counts({ done: 5, late: 2, doing: 3, todo: 2 }))).toBeCloseTo((15 + 3 - 4) / 12)
    expect(ratingOf(counts({ done: 5, late: 2, doing: 3, todo: 2 }))).toBe('fair')
    expect(ratingOf(counts({ done: 3 }))).toBe('good')
    expect(ratingOf(counts({ done: 1, doing: 1, todo: 1 }))).toBe('fair') // (3 + 1) / 3 = 1.33
    expect(ratingOf(counts({ done: 1, late: 1, todo: 1 }))).toBe('poor') // (3 − 2) / 3 = 0.33
    expect(ratingOf(counts({ done: 2 }))).toBe('none')
    expect(scoreOf(counts({}))).toBe(0)
    // Exactly on a threshold rates up.
    expect(ratingOf(counts({ done: 1, doing: 3, todo: 0, late: 0 }))).toBe('good') // 6 / 4 = 1.5
    expect(ratingOf(counts({ doing: 1, todo: 1 }))).toBe('none')
  })

  it('says what to look at', () => {
    expect(adviceOf(counts({ done: 6, late: 2, lateLong: 2, doing: 2, todo: 1 }))).toBe('Penyelesaian baik, tetapi 2 tugas lewat tenggat lebih dari 3 hari.')
    expect(adviceOf(counts({ done: 2, late: 3, lateLong: 1, doing: 3 }))).toBe('Penyelesaian cukup, tetapi 3 tugas lewat tenggat, 1 di antaranya lebih dari 3 hari.')
    expect(adviceOf(counts({ done: 0, late: 1, doing: 3 }))).toBe('Penyelesaian masih sedikit dan 1 tugas lewat tenggat.')
    expect(adviceOf(counts({ done: 1, todo: 3 }))).toBe('Penyelesaian cukup, tetapi banyak tugas belum punya tenggat; beri tenggat agar mudah dipantau.')
    expect(adviceOf(counts({ done: 3, doing: 1 }))).toBe('Penyelesaian baik, dan tidak ada yang terlambat.')
    expect(adviceOf(counts({ doing: 4 }))).toBe('Penyelesaian masih sedikit, meski tidak ada yang terlambat.')
    expect(adviceOf(counts({ done: 1 }))).toBe('Belum cukup tugas di periode ini untuk dinilai.')
  })
})

describe('blockersOf', () => {
  it('names the oldest open card never moved and the oldest moved, at least 7 days old', () => {
    const stuck = card({ name: 'RAB renovasi', createdAt: on(1) - 2 * DAY }) // 9½ days at the cut-off (Monday 9th, 00:00)
    const younger = card({ createdAt: on(5) })
    const working = card({ name: 'Denah', createdAt: on(1) - 10 * DAY, firstMoveAt: on(1, 0) - 4 * DAY, dueAt: on(20) })
    const finished = card({ createdAt: on(1) - 30 * DAY, completeType: 'done', completeSetAt: on(3) })
    expect(blockersOf(rate([younger, stuck, working, finished], WEEK), WEEK)).toEqual([
      { kind: 'notStarted', cardId: stuck.id, roomId: 1, name: 'RAB renovasi', days: 9 },
      { kind: 'inProgress', cardId: working.id, roomId: 1, name: 'Denah', days: 12 },
    ])
    expect(blockersOf(rate([younger], WEEK), WEEK)).toEqual([])
  })
})

describe('chartOf', () => {
  it('counts finished cards and cards that became late per day or per week', () => {
    const rated = rate([
      card({ completeType: 'done', completeSetAt: on(3), dueAt: on(4) }),
      card({ completeType: 'done', completeSetAt: on(5), dueAt: on(3) }), // late on the 3rd, finished on the 5th
      card({ dueAt: on(6) }),
      card({ dueAt: on(20) }),
    ], WEEK)
    const days = chartOf(rated, WEEK, 'day', TZ)
    expect(days.map(bar => bar.key)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'])
    expect(days.map(bar => [bar.done, bar.late])).toEqual([[0, 0], [1, 1], [0, 0], [1, 0], [0, 1], [0, 0], [0, 0]])
    const month = periodOf('2026-11-01', '2026-11-30', TZ, Date.UTC(2026, 11, 10))
    const weeks = chartOf(rate([card({ completeType: 'done', completeSetAt: on(3) }), card({ completeType: 'done', completeSetAt: on(1) })], month), month, 'week', TZ)
    expect(weeks.map(bar => [bar.key, bar.done])).toEqual([['2026-11-01', 1], ['2026-11-02', 1], ['2026-11-09', 0], ['2026-11-16', 0], ['2026-11-23', 0], ['2026-11-30', 0]])
  })

  it('stops at the cut-off of a running period', () => {
    const running = periodOf('2026-11-02', '2026-11-08', TZ, on(4))
    expect(chartOf([], running, 'day', TZ).map(bar => bar.key)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04'])
  })
})

// ---- API ----

const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)
const lastDays = (days: number) => {
  const to = today()
  const from = new Date(Date.parse(to) - (days - 1) * DAY).toISOString().slice(0, 10)
  return `from=${from}&to=${to}`
}
const report = (session: Session, extra = '') => api<PersonReport>(session, `/api/ruangtim/reports?${lastDays(30)}${extra}`)

async function boardOf(session: Session, roomId: number) {
  const board = (await api<Board>(session, `/api/ruangtim/rooms/${roomId}/board`)).body
  return Object.fromEntries(board.lists.map(list => [list.name, list.id]))
}
async function newCard(session: Session, listId: number, name: string, memberIds: number[], dueAt?: number) {
  const id = (await api<{ id: number }>(session, '/api/ruangtim/cards', 'POST', { listId, name, memberIds })).body.id
  if (dueAt !== undefined) await api(session, `/api/ruangtim/cards/${id}`, 'PATCH', { dueAt })
  return id
}

describe('report API', () => {
  it('counts a person\'s cards with the statuses of SPEC', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Proyek A', [people.member])
    const lists = await boardOf(people.manager, roomId)
    const now = Date.now()
    const m = people.member
    const finished = await newCard(people.manager, lists['Antrean']!, 'Selesai terlambat', [m.id], now - 3 * DAY)
    await api(m, `/api/ruangtim/cards/${finished}/move`, 'POST', { listId: lists['Selesai'], index: null })
    await newCard(people.manager, lists['Antrean']!, 'Terlambat', [m.id], now - 5 * DAY)
    await newCard(people.manager, lists['Antrean']!, 'Dikerjakan', [m.id], now + 3 * DAY)
    await newCard(people.manager, lists['Antrean']!, 'Belum', [m.id])
    const cancelled = await newCard(people.manager, lists['Antrean']!, 'Batal', [m.id])
    await api(m, `/api/ruangtim/cards/${cancelled}/move`, 'POST', { listId: lists['Batal'], index: null })
    await newCard(m, lists['Antrean']!, 'Tanpa anggota, milik pembuat', [])
    await newCard(people.manager, lists['Antrean']!, 'Milik orang lain', [people.manager.id])

    const mine = await report(m)
    expect(mine.status).toBe(200)
    expect(mine.body.counts).toEqual({ done: 1, late: 1, doing: 1, todo: 2, blocked: 1, doneLate: 1, lateLong: 1, total: 5 })
    expect(mine.body.score).toBeCloseTo(0.4) // (3 + 1 − 2) / 5
    expect(mine.body.rating).toBe('poor')
    expect(mine.body.cards.map(row => row.name).sort()).toEqual(['Batal', 'Belum', 'Dikerjakan', 'Selesai terlambat', 'Tanpa anggota, milik pembuat', 'Terlambat'])
    expect(mine.body.cards.find(row => row.name === 'Selesai terlambat')).toMatchObject({ status: 'done', link: `/app/ruang/${roomId}/tugas?kartu=${finished}` })
    expect(mine.body.chart).toHaveLength(30)
    expect(mine.body.person).toEqual({ id: m.id, fullName: m.name, role: 'member' })
    // Room filter.
    const other = await room(people.manager, 'Proyek B', [people.member])
    expect((await report(m, `&room=${other}`)).body.counts.total).toBe(0)
  })

  it('shows reports only to whom SPEC allows, and only cards the viewer may open', async () => {
    const people = await company()
    const shared = await room(people.manager, 'Proyek A', [people.member])
    const lists = await boardOf(people.manager, shared)
    const elsewhere = await room(people.admin, 'Direksi', [people.contributor])
    const elsewhereLists = await boardOf(people.admin, elsewhere)
    await newCard(people.manager, lists['Antrean']!, 'Di ruang bersama', [people.member.id])
    const secret = await newCard(people.member, lists['Antrean']!, 'Rahasia', [people.member.id])
    expect((await api(people.member, `/api/ruangtim/cards/${secret}`, 'PATCH', { secret: true })).status).toBe(200)
    await newCard(people.admin, elsewhereLists['Antrean']!, 'Di ruang direksi', [people.contributor.id])

    // Members: only themselves.
    expect((await report(people.member, `&person=${people.manager.id}`)).status).toBe(404)
    expect((await api(people.member, `/api/ruangtim/reports/team?${lastDays(7)}`)).status).toBe(403)
    expect((await api<ReportOptions>(people.member, '/api/ruangtim/reports/options')).body).toMatchObject({ team: false, people: [{ id: people.member.id }] })
    expect((await report(people.member)).body.counts.total).toBe(2) // the secret card is theirs

    // A Manager: people in their rooms (not via HQ), cards they may open.
    const options = (await api<ReportOptions>(people.manager, '/api/ruangtim/reports/options')).body
    expect(options.team).toBe(true)
    expect(options.people.map(person => person.id).sort()).toEqual([people.manager.id, people.member.id].sort())
    expect((await report(people.manager, `&person=${people.contributor.id}`)).status).toBe(404)
    expect((await report(people.manager, `&person=${people.member.id}`)).body.cards.map(row => row.name)).toEqual(['Di ruang bersama'])
    expect((await report(people.manager, `&room=${elsewhere}`)).status).toBe(404)

    // Pengelolaan: everyone and every card.
    const team = (await api<TeamReport>(people.admin, `/api/ruangtim/reports/team?${lastDays(30)}`)).body
    expect(team.rows).toHaveLength(5)
    expect(team.rows.find(row => row.person.id === people.member.id)!.counts.total).toBe(2)
    expect(team.rows.find(row => row.person.id === people.contributor.id)!.counts.total).toBe(1)
  })

  it('rejects bad periods', async () => {
    const people = await company()
    for (const query of ['', 'from=2026-11-10&to=2026-11-01', 'from=2026-02-30&to=2026-03-01', 'from=2025-01-01&to=2026-11-01', `${lastDays(7)}&chart=month`, `${lastDays(7)}&room=x`]) {
      expect((await api(people.member, `/api/ruangtim/reports?${query}`)).status, query).toBe(400)
    }
  })
})
