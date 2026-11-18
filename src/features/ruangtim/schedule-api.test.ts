// Phase 3 through the API and the alarm, with a fake clock (clock.ts): check-in rounds, recurring cards, events and
// their reminders, the calendar feed, due-date reminders, auto-closing announcements, the job table's rebuild, and jobs
// waiting for a backup.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { lockOf } from '@/server/db'
import { addDays, dayKey, weekday } from './app/format'
import { setClock } from './clock'
import type { CheckinDetail, EventDetail, EventOccurrence } from './contract-schedule'
import type { HomeFeed, NotificationPage } from './contract-comm'
import type { Board, CardDetail, Comment } from './contract-tasks'
import { atLocal } from './recurrence'
import { api, company, room, type Session } from './test-kit'
import { call } from '../../../tests/helpers'

const TZ = 'Asia/Jakarta'
const HOUR = 3_600_000
const main = () => env.DB.get(env.DB.idFromName('main'))

/** A Monday at least two weeks ahead, so every fake time is later than the real one. */
const BASE_MONDAY = (() => {
  let key = addDays(dayKey(Date.now(), TZ), 14)
  while (weekday(key) !== 0) key = addDays(key, 1)
  return key
})()
const day = (offset: number) => addDays(BASE_MONDAY, offset)
const at = (offset: number, time: string) => atLocal(day(offset), time, TZ)

/** Runs the alarm as if it were `time`. */
const runJobsAt = (time: number) => runInDurableObject(main(), async instance => {
  setClock(time)
  try { await (instance as unknown as { alarm: () => Promise<void> }).alarm() } finally { setClock(null) }
})

const query = <T>(sql: string, ...params: unknown[]) => runInDurableObject(main(), (_, state) => state.storage.sql.exec(sql, ...params).toArray() as T[])

const notificationsOf = async (session: Session) => (await api<NotificationPage>(session, '/api/ruangtim/notifications')).body.items

async function firstList(session: Session, roomId: number) {
  return (await api<Board>(session, `/api/ruangtim/rooms/${roomId}/board`)).body.lists[0]!.id
}

describe('check-ins', () => {
  it('opens rounds Monday to Friday only, tells the recipients, and catches up a missed week with one round', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Desain', [people.member, people.contributor])
    const created = await api<{ id: number }>(people.manager, '/api/ruangtim/checkins', 'POST', { roomId, question: 'Apa yang kamu kerjakan hari ini?', days: [0, 1, 2, 3, 4], time: '09:00' })
    expect(created.status).toBe(201)
    const id = created.body.id

    for (let offset = 0; offset < 7; offset++) await runJobsAt(at(offset, '09:05'))
    let detail = (await api<CheckinDetail>(people.member, `/api/ruangtim/checkins/${id}`)).body
    expect(detail.rounds.map(round => dayKey(round.opensAt, TZ))).toEqual([day(4), day(3), day(2), day(1), day(0)])
    expect(detail.recipients).toBe(3)
    expect(detail.pending).toBe(true)
    expect(detail.allowed.answer).toBe(true)

    // The member was told; only the latest round's notice stays unread. Beranda shows the waiting round.
    const notices = (await notificationsOf(people.member)).filter(notice => notice.kind === 'checkin')
    expect(notices).toHaveLength(5)
    expect(notices.filter(notice => !notice.read)).toHaveLength(1)
    let home = (await api<HomeFeed>(people.member, '/api/ruangtim/home')).body
    expect(home.rounds.map(round => round.roundId)).toEqual([detail.rounds[0]!.id])

    // Answering removes it from Beranda; the answer shows with comments and cheers.
    const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Revisi denah lantai 2' }] }] }
    const answered = await api<{ id: number }>(people.member, `/api/ruangtim/checkin-rounds/${detail.rounds[0]!.id}/answers`, 'POST', { body })
    expect(answered.status).toBe(201)
    home = (await api<HomeFeed>(people.member, '/api/ruangtim/home')).body
    expect(home.rounds).toEqual([])
    expect((await api(people.manager, `/api/ruangtim/checkin-answers/${answered.body.id}/comments`, 'POST', { content: body })).status).toBe(201)
    expect((await api(people.manager, '/api/ruangtim/cheers', 'POST', { targetType: 'checkin_answer', targetId: answered.body.id, content: '👍' })).status).toBe(200)
    detail = (await api<CheckinDetail>(people.manager, `/api/ruangtim/checkins/${id}`)).body
    expect(detail.rounds[0]!.answers).toMatchObject([{ id: answered.body.id, comments: 1, cheers: [{ content: '👍', count: 1 }] }])
    expect(detail.rounds[0]!.missing.map(person => person.id).sort()).toEqual([people.manager.id, people.contributor.id].sort())
    // Someone else cannot answer for the member or edit their answer; the manager is a recipient too.
    expect((await api(people.admin, `/api/ruangtim/checkin-rounds/${detail.rounds[0]!.id}/answers`, 'POST', { body })).status).toBe(403)

    // A missed week: one round, for the latest day.
    await runJobsAt(at(11, '20:00'))
    detail = (await api<CheckinDetail>(people.member, `/api/ruangtim/checkins/${id}`)).body
    expect(detail.rounds).toHaveLength(6)
    expect(dayKey(detail.rounds[0]!.opensAt, TZ)).toBe(day(11))

    // Paused: no rounds; resumed: from the next time on.
    expect((await api(people.manager, `/api/ruangtim/checkins/${id}`, 'PATCH', { paused: true })).status).toBe(200)
    expect(await query('SELECT 1 FROM rt_jobs WHERE kind = ? AND ref_id = ?', 'checkin_round', id)).toEqual([])
    await runJobsAt(at(14, '09:05'))
    expect((await api<CheckinDetail>(people.member, `/api/ruangtim/checkins/${id}`)).body.rounds).toHaveLength(6)
    expect((await api(people.manager, `/api/ruangtim/checkins/${id}`, 'PATCH', { paused: false })).status).toBe(200)
  })

  it('keeps secret check-ins to their recipients and lets only room people in', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Keuangan', [people.member, people.contributor])
    const secret = await api<{ id: number }>(people.manager, '/api/ruangtim/checkins', 'POST', { roomId, question: 'Berapa kas hari ini?', days: [4], time: '16:00', recipientIds: [people.contributor.id], secret: true })
    expect(secret.status).toBe(201)
    expect((await api(people.member, `/api/ruangtim/checkins/${secret.body.id}`)).status).toBe(404)
    expect((await api(people.contributor, `/api/ruangtim/checkins/${secret.body.id}`)).status).toBe(200)
    expect((await api(people.owner, `/api/ruangtim/checkins/${secret.body.id}`)).status).toBe(200)
    expect((await api<unknown[]>(people.member, `/api/ruangtim/rooms/${roomId}/checkins`)).body).toEqual([])
    // Not in the room: 404 for everything.
    const other = await room(people.owner, 'Direksi')
    expect((await api(people.member, '/api/ruangtim/checkins', 'POST', { roomId: other, question: 'Q?', days: [0], time: '09:00' })).status).toBe(404)
    // The member may not change the manager's check-in.
    const open = await api<{ id: number }>(people.manager, '/api/ruangtim/checkins', 'POST', { roomId, question: 'Kendala?', days: [0], time: '09:00' })
    expect((await api(people.member, `/api/ruangtim/checkins/${open.body.id}`, 'PATCH', { paused: true })).status).toBe(403)
  })
})

describe('recurring cards', () => {
  it('makes one card per day with a dated name and the copied parts, and one card for a missed week', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Admin kantor', [people.member])
    const listId = await firstList(people.manager, roomId)
    const label = await api<{ id: number }>(people.manager, `/api/ruangtim/rooms/${roomId}/labels`, 'POST', { name: 'Rutin', color: 'blue' })
    const card = await api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId, name: 'Cek kas kecil', memberIds: [people.member.id], labelIds: [label.body.id] })
    const checklist = await api<{ id: number }>(people.manager, `/api/ruangtim/cards/${card.body.id}/checklists`, 'POST', { name: 'Langkah' })
    await api(people.manager, `/api/ruangtim/checklists/${checklist.body.id}/items`, 'POST', { name: 'Hitung uang' })

    const rule = { frequency: 'daily', time: '08:00', start: day(0), end: null, suffix: 'date', copy: { labels: true, members: true, checklists: true, items: true, itemMembers: false, attachments: false } }
    // The member is on the card, so they may edit it; Ulangi needs edit rights.
    expect((await api(people.contributor, `/api/ruangtim/cards/${card.body.id}/recurrence`, 'PUT', { listId, rule })).status).toBe(404)
    const set = await api<{ nextRunAt: number }>(people.manager, `/api/ruangtim/cards/${card.body.id}/recurrence`, 'PUT', { listId, rule })
    expect(set.status).toBe(200)
    expect(set.body.nextRunAt).toBe(at(0, '08:00'))

    for (let offset = 0; offset < 3; offset++) await runJobsAt(at(offset, '08:01'))
    type Row = { id: number; name: string; due_at: number }
    let made = await query<Row>('SELECT id, name, due_at FROM rt_cards WHERE recurrence_id IS NOT NULL ORDER BY id')
    expect(made).toHaveLength(3)
    const dated = (offset: number) => `Cek kas kecil · ${new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }).format(at(offset, '08:00'))}`
    expect(made.map(row => row.name)).toEqual([dated(0), dated(1), dated(2)])
    expect(made.map(row => row.due_at)).toEqual([at(1, '08:00'), at(2, '08:00'), at(3, '08:00')])
    const copy = (await api<CardDetail>(people.member, `/api/ruangtim/cards/${made[0]!.id}`)).body
    expect(copy.members).toEqual([people.member.id])
    expect(copy.labels).toEqual([label.body.id])
    expect(copy.checklists.map(list => [list.name, list.items.map(item => item.name)])).toEqual([['Langkah', ['Hitung uang']]])
    expect(copy.repeatOf).toEqual({ id: card.body.id, name: 'Cek kas kecil' })
    expect((await notificationsOf(people.member)).filter(notice => notice.kind === 'assigned')).toHaveLength(4)

    // The same time again makes nothing; a missed week makes one card, for its last day.
    await runJobsAt(at(2, '08:30'))
    await runJobsAt(at(9, '12:00'))
    made = await query<Row>('SELECT id, name, due_at FROM rt_cards WHERE recurrence_id IS NOT NULL ORDER BY id')
    expect(made.map(row => row.name)).toEqual([dated(0), dated(1), dated(2), dated(9)])

    // Stopping keeps the cards and removes the job.
    expect((await api(people.manager, `/api/ruangtim/cards/${card.body.id}/recurrence`, 'DELETE')).status).toBe(200)
    await runJobsAt(at(10, '09:00'))
    expect(await query('SELECT id FROM rt_cards WHERE recurrence_id IS NOT NULL')).toHaveLength(4)
    expect((await api<CardDetail>(people.manager, `/api/ruangtim/cards/${card.body.id}`)).body.recurrence).toBeNull()
  })
})

describe('events', () => {
  it('repeats, takes comments per occurrence, cancels one, and reminds participants', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Proyek Bu Sari', [people.member])
    const created = await api<{ id: number }>(people.manager, '/api/ruangtim/events', 'POST', {
      roomId, title: 'Rapat mingguan', startsAt: at(0, '10:00'), endsAt: at(0, '11:00'), repeat: { freq: 'weekly', days: [0, 3], until: null, count: null },
      reminderMinutes: 30, location: 'https://meet.example/abc',
    })
    expect(created.status).toBe(201)
    const id = created.body.id
    // The member was invited; Beranda lists the invitation.
    expect((await notificationsOf(people.member)).map(notice => notice.kind)).toContain('event')
    expect((await api<HomeFeed>(people.member, '/api/ruangtim/home')).body.invites).toHaveLength(1)

    const range = `from=${at(0, '00:00')}&to=${at(14, '00:00')}`
    let list = (await api<EventOccurrence[]>(people.member, `/api/ruangtim/rooms/${roomId}/events?${range}`)).body
    expect(list.map(item => dayKey(item.start, TZ))).toEqual([day(0), day(3), day(7), day(10)])
    expect((await api<EventOccurrence[]>(people.member, `/api/ruangtim/events?${range}`)).body).toHaveLength(4)

    // Comments belong to one occurrence.
    const comment = { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Notulen: desain disetujui' }] }] } }
    expect((await api(people.member, `/api/ruangtim/events/${id}/comments`, 'POST', comment)).status).toBe(400)
    expect((await api(people.member, `/api/ruangtim/events/${id}/comments?at=${at(0, '10:00') + 1}`, 'POST', comment)).status).toBe(400)
    expect((await api(people.member, `/api/ruangtim/events/${id}/comments?at=${at(0, '10:00')}`, 'POST', comment)).status).toBe(201)
    expect((await api<Comment[]>(people.member, `/api/ruangtim/events/${id}/comments?at=${at(0, '10:00')}`)).body).toHaveLength(1)
    expect((await api<Comment[]>(people.member, `/api/ruangtim/events/${id}/comments?at=${at(3, '10:00')}`)).body).toHaveLength(0)

    // Cancel Thursday: gone from the calendar, and no reminder for it.
    expect((await api(people.member, `/api/ruangtim/events/${id}`, 'PATCH', { cancel: { at: at(3, '10:00'), cancelled: true } })).status).toBe(403)
    expect((await api(people.manager, `/api/ruangtim/events/${id}`, 'PATCH', { cancel: { at: at(3, '10:00'), cancelled: true } })).status).toBe(200)
    list = (await api<EventOccurrence[]>(people.member, `/api/ruangtim/rooms/${roomId}/events?${range}`)).body
    expect(list.map(item => dayKey(item.start, TZ))).toEqual([day(0), day(7), day(10)])
    const detail = (await api<EventDetail>(people.member, `/api/ruangtim/events/${id}?at=${at(7, '10:00')}`)).body
    expect(detail.occurrence).toEqual({ start: at(7, '10:00'), end: at(7, '11:00'), cancelled: false })
    expect(detail.cancelled).toEqual([at(3, '10:00')])

    for (const time of [at(0, '09:31'), at(0, '10:00'), at(3, '09:45'), at(3, '10:01'), at(7, '09:30')]) await runJobsAt(time)
    const reminders = (await notificationsOf(people.member)).filter(notice => notice.kind === 'event_reminder').map(notice => notice.text).reverse()
    expect(reminders).toEqual(['“Rapat mingguan” dimulai 30 menit lagi', '“Rapat mingguan” dimulai sekarang', '“Rapat mingguan” dimulai 30 menit lagi'])
    // The author is reminded too (the scheduler is nobody).
    expect((await notificationsOf(people.manager)).filter(notice => notice.kind === 'event_reminder')).toHaveLength(3)
  })

  it('hides secret events from people who are not on them', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'HRD', [people.member, people.contributor])
    const created = await api<{ id: number }>(people.manager, '/api/ruangtim/events', 'POST', {
      roomId, title: 'Evaluasi kinerja', startsAt: at(1, '13:00'), endsAt: at(1, '14:00'), participantIds: [people.contributor.id], secret: true,
    })
    expect((await api(people.member, `/api/ruangtim/events/${created.body.id}`)).status).toBe(404)
    expect((await api(people.contributor, `/api/ruangtim/events/${created.body.id}`)).status).toBe(200)
    expect((await api<EventOccurrence[]>(people.member, `/api/ruangtim/rooms/${roomId}/events?from=${at(0, '00:00')}&to=${at(7, '00:00')}`)).body).toEqual([])
    expect((await api<EventDetail>(people.owner, `/api/ruangtim/events/${created.body.id}`)).body.participants.map(person => person.id).sort()).toEqual([people.manager.id, people.contributor.id].sort())
  })

  it('serves a private calendar feed whose link can be replaced', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Lapangan', [people.member])
    await api(people.manager, '/api/ruangtim/events', 'POST', { roomId, title: 'Survei lokasi', startsAt: Date.now() + 2 * 24 * HOUR, endsAt: Date.now() + 2 * 24 * HOUR + HOUR })
    const first = await api<{ url: string }>(people.member, '/api/ruangtim/calendar-feed', 'POST')
    const path = new URL(first.body.url).pathname
    const feed = await call(path)
    expect(feed.status).toBe(200)
    expect(feed.headers.get('content-type')).toContain('text/calendar')
    const text = await feed.text()
    expect(text).toContain('SUMMARY:Survei lokasi')
    expect(text).toContain('X-WR-CALNAME:Jadwal Budi Anggota')
    await api(people.member, '/api/ruangtim/calendar-feed', 'POST')
    expect((await call(path)).status).toBe(404)
    expect((await call('/cal/not-a-token.ics')).status).toBe(404)
    expect((await api<{ active: boolean }>(people.member, '/api/ruangtim/calendar-feed')).body.active).toBe(true)
  })
})

describe('reminders and housekeeping', () => {
  it('reminds card members a day and an hour before the due time, then once when overdue', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Pengadaan', [people.member])
    const listId = await firstList(people.manager, roomId)
    const due = at(2, '17:00')
    await api(people.manager, '/api/ruangtim/cards', 'POST', { listId, name: 'Kirim RAB', dueAt: due, memberIds: [people.member.id] })
    for (const time of [due - 25 * HOUR, due - 24 * HOUR + 60_000, due - 23 * HOUR, due - HOUR + 60_000, due + 60_000, due + 2 * HOUR]) await runJobsAt(time)
    const texts = (await notificationsOf(people.member)).filter(notice => notice.kind === 'due').map(notice => notice.text).reverse()
    expect(texts).toEqual(['“Kirim RAB” tenggatnya besok', '“Kirim RAB” tenggatnya 1 jam lagi', '“Kirim RAB” sudah lewat tenggat'])
    // The manager is not on the card.
    expect((await notificationsOf(people.manager)).filter(notice => notice.kind === 'due')).toEqual([])
  })

  it('closes announcements at their time, purges deleted files after a week, and rebuilds a lost job table', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Umum', [people.member])
    const closesAt = Date.now() + HOUR
    const post = await api<{ id: number }>(people.manager, '/api/ruangtim/posts', 'POST', { roomId, title: 'Libur', close: { kind: 'date', at: closesAt } })
    await runJobsAt(closesAt + 60_000)
    expect(await query('SELECT closed_at FROM rt_posts WHERE id = ?', post.body.id)).toEqual([{ closed_at: closesAt }])

    await env.FILES.put('rooms/1/old/a.txt', 'x')
    await query(`INSERT INTO rt_files (room_id, key, name, kind, mime_type, size, created_at, updated_at, deleted_at) VALUES (?, 'rooms/1/old/a.txt', 'a.txt', 'other', 'text/plain', 1, 1, 1, ?)`,
      roomId, Date.now())
    await runJobsAt(Date.now() + 8 * 24 * HOUR)
    expect(await query("SELECT 1 FROM rt_files WHERE key = 'rooms/1/old/a.txt'")).toEqual([])
    expect(await env.FILES.get('rooms/1/old/a.txt')).toBeNull()

    // A restored database has no job rows: the next write rebuilds them.
    await api(people.manager, '/api/ruangtim/checkins', 'POST', { roomId, question: 'Siap?', days: [0], time: '09:00' })
    await query('DELETE FROM rt_jobs')
    await api(people.member, '/api/ruangtim/me/prefs', 'PATCH', { textSize: 'large' })
    const kinds = (await query<{ kind: string }>('SELECT kind FROM rt_jobs ORDER BY kind')).map(row => row.kind)
    expect(kinds).toEqual(expect.arrayContaining(['checkin_round', 'file_purge', 'retention_sweep']))
  })

  it('makes jobs wait for a backup, then runs them', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Gudang', [people.member])
    const created = await api<{ id: number }>(people.manager, '/api/ruangtim/checkins', 'POST', { roomId, question: 'Stok aman?', days: [0, 1, 2, 3, 4, 5, 6], time: '07:00' })
    const held = await runInDurableObject(main(), instance => lockOf(instance).acquire())
    if ('error' in held) throw new Error(held.error)
    let done = false
    const run = runJobsAt(at(0, '07:30')).then(() => { done = true })
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(done).toBe(false)
    expect(await query('SELECT id FROM rt_checkin_rounds WHERE checkin_id = ?', created.body.id)).toEqual([])
    await runInDurableObject(main(), () => held.release())
    await run
    expect(await query('SELECT id FROM rt_checkin_rounds WHERE checkin_id = ?', created.body.id)).toHaveLength(1)
  })
})
