// Jadwal (SPEC "Jadwal"): events in a room, once or repeating (daily, weekly on days, monthly; until a day or a
// count), with participants (the room's members by default), a meeting link or place, notes, cancelled occurrences,
// comments per occurrence, and reminders at the start and N minutes before. Occurrences are computed (recurrence.ts),
// never stored. Jadwal Saya lists my events across rooms; the private calendar feed (ICS) serves the same. Runs inside
// the Durable Object.
import { can } from './access'
import { recordCreate, replayCreate } from './task-creates'
import { addDays, dayKey, fromInputValue } from './app/format'
import { logActivity } from './activity'
import { clockNow } from './clock'
import type { Failure, Ok } from './contract'
import { REMINDER_LABELS, type EventChange, type EventDetail, type EventInput, type EventOccurrence } from './contract-schedule'
import { filesFor } from './files'
import type { IcsEvent } from './ics'
import { setJob } from './jobs'
import { timeZoneOf } from './members'
import { notify, readNotificationsOf } from './notifications'
import type { Person } from './person'
import { personOf } from './person'
import { changed } from './realtime'
import { eventOccurrences, isOccurrence, nextEventReminder, nextOccurrence, type EventRepeat, type EventTiming } from './recurrence'
import type { RichDoc } from './richtext'
import { asPerson, forbidden, isFailure, roomPeople, roomScope, writableRoom, type Storage } from './scope'
import { EVENT_COLUMNS, eventLink, eventScope, roomMembers, type EventRow } from './targets'

const HOUR = 3_600_000
const DAY = 24 * HOUR

const timingOf = (row: Pick<EventRow, 'starts_at' | 'ends_at' | 'all_day' | 'repeat'>): EventTiming => ({
  startsAt: row.starts_at, endsAt: row.ends_at, allDay: row.all_day === 1, repeat: JSON.parse(row.repeat) as EventRepeat,
})

const cancelledOf = (sql: SqlStorage, eventId: number) =>
  new Set(sql.exec<{ occurrence_at: number }>('SELECT occurrence_at FROM rt_event_exceptions WHERE event_id = ? AND cancelled = 1', eventId).toArray().map(row => row.occurrence_at))

/** SQL condition: event `e` is visible to `person` given they see its room (bind `person.id` as ?1). */
const visibleEventSql = (person: Person) => can(person.role, 'secret.seeAll')
  ? '?1 > 0'
  : '(e.secret = 0 OR e.created_by = ?1 OR EXISTS (SELECT 1 FROM rt_event_participants vp WHERE vp.event_id = e.id AND vp.user_id = ?1))'

type ListRow = EventRow & { room_name: string; location: string; mine: number }

function occurrencesOf(sql: SqlStorage, rows: ListRow[], from: number, to: number, timeZone: string): EventOccurrence[] {
  const result: EventOccurrence[] = []
  for (const row of rows) {
    const timing = timingOf(row)
    for (const occurrence of eventOccurrences(timing, from, to, timeZone, cancelledOf(sql, row.id), 400)) {
      result.push({
        eventId: row.id, roomId: row.room_id, roomName: row.room_name, title: row.title, start: occurrence.start, end: occurrence.end, allDay: row.all_day === 1,
        repeating: timing.repeat.freq !== 'none', secret: row.secret === 1, location: row.location, mine: row.mine === 1,
      })
    }
  }
  return result.sort((a, b) => a.start - b.start || a.eventId - b.eventId)
}

const LIST_SELECT = `SELECT e.${EVENT_COLUMNS.split(', ').join(', e.')}, e.location, r.name AS room_name,
    EXISTS (SELECT 1 FROM rt_event_participants p WHERE p.event_id = e.id AND p.user_id = ?1) AS mine
  FROM rt_events e JOIN rt_rooms r ON r.id = e.room_id`

/**
 * Occurrences in `[from, to)`: a room's (`roomId`), or mine across rooms (`roomId` null: events I take part in or
 * made, in rooms I still see).
 */
export function eventsInRange(storage: Storage, userId: number, roomId: number | null, from: number, to: number): EventOccurrence[] | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    if (roomId !== null) {
      const room = roomScope(sql, person, roomId)
      if (isFailure(room)) return room
    }
    return occurrencesOf(sql, myEventRows(sql, person, roomId), from, to, timeZoneOf(sql))
  })
}

/** The events (not archived) of a room `person` sees, or theirs across the rooms they see. */
function myEventRows(sql: SqlStorage, person: Person, roomId: number | null): ListRow[] {
  const admin = can(person.role, 'room.seeAll') ? 1 : 0
  return roomId !== null
    ? sql.exec<ListRow>(`${LIST_SELECT} WHERE e.room_id = ?2 AND e.archived_at IS NULL AND ${visibleEventSql(person)}`, person.id, roomId).toArray()
    : sql.exec<ListRow>(`${LIST_SELECT} WHERE e.archived_at IS NULL AND r.archived_at IS NULL
        AND (e.created_by = ?1 OR EXISTS (SELECT 1 FROM rt_event_participants p WHERE p.event_id = e.id AND p.user_id = ?1))
        AND (?2 = 1 OR EXISTS (SELECT 1 FROM rt_room_members rm WHERE rm.room_id = e.room_id AND rm.user_id = ?1))`, person.id, admin).toArray()
}

/** My occurrences today (company time zone) that have not ended: Beranda. */
export function todaysEvents(sql: SqlStorage, person: Person, now = Date.now()): EventOccurrence[] {
  const timeZone = timeZoneOf(sql)
  const today = dayKey(now, timeZone)
  const end = fromInputValue(`${addDays(today, 1)}T00:00`, timeZone)!
  return occurrencesOf(sql, myEventRows(sql, person, null), now, end, timeZone).slice(0, 10)
}

/** The next occurrence in a room (Ringkasan). */
export function nextRoomEvent(sql: SqlStorage, person: Person, roomId: number, now = Date.now()): EventOccurrence | null {
  return occurrencesOf(sql, myEventRows(sql, person, roomId), now, now + 120 * DAY, timeZoneOf(sql))[0] ?? null
}

/** The archived events of a room, newest first. */
export function archivedEvents(storage: Storage, userId: number, roomId: number): { id: number; title: string; startsAt: number; archivedAt: number }[] | Failure {
  return asPerson(storage, userId, person => {
    const room = roomScope(storage.sql, person, roomId)
    if (isFailure(room)) return room
    return storage.sql.exec<{ id: number; title: string; starts_at: number; archived_at: number }>(`SELECT e.id, e.title, e.starts_at, e.archived_at FROM rt_events e
      WHERE e.room_id = ?2 AND e.archived_at IS NOT NULL AND ${visibleEventSql(person)} ORDER BY e.archived_at DESC LIMIT 200`, person.id, roomId).toArray()
      .map(row => ({ id: row.id, title: row.title, startsAt: row.starts_at, archivedAt: row.archived_at }))
  })
}

/** One event, at occurrence `at` (or the next one, or the last one of an event that is over). */
export function eventDetail(storage: Storage, userId: number, eventId: number, at: number | null): EventDetail | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = eventScope(sql, person, eventId)
    if (isFailure(scope)) return scope
    const row = sql.exec<{ notes: string | null; location: string; author: string | null; room_name: string }>(`SELECT e.notes, e.location, m.full_name AS author, r.name AS room_name
      FROM rt_events e JOIN rt_rooms r ON r.id = e.room_id LEFT JOIN rt_members m ON m.user_id = e.created_by WHERE e.id = ?`, eventId).one()
    const timeZone = timeZoneOf(sql)
    const timing = timingOf(scope.event)
    const cancelled = cancelledOf(sql, eventId)
    const now = clockNow()
    const length = timing.endsAt - timing.startsAt
    let occurrence: EventDetail['occurrence'] = null
    if (at !== null && isOccurrence(timing, at, timeZone)) occurrence = { start: at, end: at + length, cancelled: cancelled.has(at) }
    else {
      const next = eventOccurrences(timing, now, now + 400 * DAY, timeZone, cancelled, 1)[0]
      const last = next ?? eventOccurrences(timing, timing.startsAt, now, timeZone, cancelled, 2000).pop()
      if (last) occurrence = { ...last, cancelled: false }
      else occurrence = { start: timing.startsAt, end: timing.endsAt, cancelled: cancelled.has(timing.startsAt) }
    }
    const participants = sql.exec<{ id: number; full_name: string }>(`SELECT p.user_id AS id, m.full_name FROM rt_event_participants p JOIN rt_members m ON m.user_id = p.user_id
      WHERE p.event_id = ? ORDER BY m.full_name COLLATE NOCASE`, eventId).toArray()
    return {
      id: eventId, roomId: scope.room!.id, roomName: row.room_name, title: scope.event.title, startsAt: timing.startsAt, endsAt: timing.endsAt, allDay: timing.allDay,
      repeat: timing.repeat, reminderMinutes: scope.event.reminder_minutes, notes: row.notes ? JSON.parse(row.notes) as RichDoc : null, location: row.location,
      secret: scope.event.secret === 1, archived: scope.event.archived_at !== null,
      author: scope.event.created_by === null ? null : { id: scope.event.created_by, fullName: row.author ?? 'Mantan anggota' },
      participants: participants.map(participant => ({ id: participant.id, fullName: participant.full_name })),
      occurrence,
      upcoming: timing.repeat.freq === 'none' ? [] : eventOccurrences(timing, now, now + 400 * DAY, timeZone, cancelled, 8),
      cancelled: [...cancelled].sort(),
      files: filesFor(sql, 'event', [eventId], person.id).get(eventId) ?? [],
      allowed: { edit: scope.canEdit, comment: scope.canReact },
    }
  })
}

/** "Senin, 23 Nov 10.00" (or the day of an all-day event): the next occurrence, for invitations. */
function whenText(timing: EventTiming, timeZone: string, now = Date.now()) {
  const start = timing.repeat.freq === 'none' ? timing.startsAt : nextOccurrence(timing, now - 1, timeZone)?.start ?? timing.startsAt
  const text = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'short', ...(timing.allDay ? {} : { hour: '2-digit', minute: '2-digit' }), timeZone }).format(start)
  return timing.repeat.freq === 'none' ? text : `berulang, berikutnya ${text}`
}

/** Participants among `ids` who belong to the room (or the room's members), plus the author. */
function participantsOf(sql: SqlStorage, roomId: number, ids: number[] | null, authorId: number): number[] {
  const people = new Set(ids === null ? roomMembers(sql, roomId) : roomPeople(sql, roomId, ids))
  if (roomPeople(sql, roomId, [authorId]).length) people.add(authorId)
  return [...people]
}

/** Points the event's reminder job at its next reminder (or removes it). Call after any change to its timing. */
export function scheduleEventReminder(sql: SqlStorage, eventId: number, after: number) {
  const row = sql.exec<EventRow & { room_archived: number | null }>(`SELECT e.${EVENT_COLUMNS.split(', ').join(', e.')}, r.archived_at AS room_archived
    FROM rt_events e JOIN rt_rooms r ON r.id = e.room_id WHERE e.id = ?`, eventId).toArray()[0]
  const next = row && row.archived_at === null && row.room_archived === null
    ? nextEventReminder(timingOf(row), row.reminder_minutes, after, timeZoneOf(sql), cancelledOf(sql, eventId))
    : null
  setJob(sql, 'event_reminder', eventId, next?.at ?? null)
}

export function createEvent(storage: Storage, userId: number, input: EventInput): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const room = writableRoom(sql, person, input.roomId)
    if (isFailure(room)) return room
    if (!can(room.role, 'item.create')) return forbidden
    const replay = replayCreate(sql, person.id, 'event.create', String(room.id), input.clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const scope = eventScope(sql, person, replay.id)
      return isFailure(scope) ? scope : { id: replay.id }
    }
    const participants = participantsOf(sql, room.id, input.participantIds, person.id)
    if (input.participantIds !== null && !roomPeople(sql, room.id, input.participantIds).length) return { error: 'Pilih paling sedikit satu peserta di ruang ini.', status: 400 }
    const at = Date.now()
    const id = sql.exec<{ id: number }>(`INSERT INTO rt_events (room_id, title, starts_at, ends_at, all_day, repeat, reminder_minutes, reminded_until, notes, notes_text, location, secret,
        created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    room.id, input.title, input.startsAt, input.endsAt, input.allDay ? 1 : 0, JSON.stringify(input.repeat), input.reminderMinutes, clockNow(),
    input.notes.doc ? JSON.stringify(input.notes.doc) : null, input.notes.text, input.location, input.secret ? 1 : 0, person.id, at, at).one().id
    recordCreate(sql, person.id, 'event.create', String(room.id), input.clientId, 'event', { id })
    for (const user of participants) sql.exec('INSERT INTO rt_event_participants (event_id, user_id) VALUES (?, ?)', id, user)
    scheduleEventReminder(sql, id, clockNow())
    logActivity(sql, { roomId: room.id, actorId: person.id, action: 'event.create', targetType: 'event', targetId: id, summary: { name: input.title } }, at)
    notify(sql, { kind: 'event', userIds: participants, actorId: person.id, targetType: 'event', targetId: id, roomId: room.id, link: eventLink(room.id, id),
      summary: { name: input.title, text: whenText(input, timeZoneOf(sql)) } }, at)
    return { id }
  })
}

/** Edits, archives, or restores an event; changes its participants; cancels or brings back one occurrence. */
export function changeEvent(storage: Storage, userId: number, eventId: number, change: EventChange): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = eventScope(sql, person, eventId)
    if (isFailure(scope)) return scope
    const room = scope.room!
    if (room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (!scope.canEdit) return forbidden
    const { event } = scope
    const timeZone = timeZoneOf(sql)
    // Checks first: a returned error does not roll back.
    const participants = change.participantIds ? participantsOf(sql, room.id, change.participantIds, event.created_by ?? person.id) : null
    if (participants && !participants.length) return { error: 'Pilih paling sedikit satu peserta di ruang ini.', status: 400 }
    const secret = change.secret ?? event.secret === 1
    const stillSees = can(person.role, 'secret.seeAll') || event.created_by === person.id || (participants ? participants.includes(person.id) : scope.participant)
    if (secret && !stillSees) return { error: 'Jadwal rahasia: kamu akan kehilangan akses jika keluar dari pesertanya.', status: 409 }
    if (change.cancel && !isOccurrence(timingOf(event), change.cancel.at, timeZone)) return { error: 'Kejadian ini tidak ada di jadwal.', status: 400 }

    const at = Date.now()
    const name = change.title ?? event.title
    const log = (action: string, extra: Record<string, string | number | null> = {}) =>
      logActivity(sql, { roomId: room.id, actorId: person.id, action, targetType: 'event', targetId: eventId, summary: { name, ...extra } }, at)
    let timingChanged = false
    if (change.title !== undefined) sql.exec('UPDATE rt_events SET title = ? WHERE id = ?', change.title, eventId)
    if (change.startsAt !== undefined) {
      sql.exec('UPDATE rt_events SET starts_at = ?, ends_at = ? WHERE id = ?', change.startsAt, change.endsAt!, eventId)
      timingChanged = true
    }
    if (change.allDay !== undefined) { sql.exec('UPDATE rt_events SET all_day = ? WHERE id = ?', change.allDay ? 1 : 0, eventId); timingChanged = true }
    if (change.repeat !== undefined) { sql.exec('UPDATE rt_events SET repeat = ? WHERE id = ?', JSON.stringify(change.repeat), eventId); timingChanged = true }
    if (change.reminderMinutes !== undefined) { sql.exec('UPDATE rt_events SET reminder_minutes = ? WHERE id = ?', change.reminderMinutes, eventId); timingChanged = true }
    if (change.notes !== undefined) sql.exec('UPDATE rt_events SET notes = ?, notes_text = ? WHERE id = ?', change.notes.doc ? JSON.stringify(change.notes.doc) : null, change.notes.text, eventId)
    if (change.location !== undefined) sql.exec('UPDATE rt_events SET location = ? WHERE id = ?', change.location, eventId)
    if (change.title !== undefined || change.notes !== undefined || change.location !== undefined || timingChanged) log('event.update')
    if (participants) {
      const before = new Set(sql.exec<{ user_id: number }>('SELECT user_id FROM rt_event_participants WHERE event_id = ?', eventId).toArray().map(row => row.user_id))
      sql.exec(`DELETE FROM rt_event_participants WHERE event_id = ? AND user_id NOT IN (${participants.map(() => '?').join(', ')})`, eventId, ...participants)
      for (const user of participants) sql.exec('INSERT OR IGNORE INTO rt_event_participants (event_id, user_id) VALUES (?, ?)', eventId, user)
      const timing = { ...timingOf(event), ...(change.startsAt !== undefined ? { startsAt: change.startsAt, endsAt: change.endsAt! } : {}),
        ...(change.allDay !== undefined ? { allDay: change.allDay } : {}), ...(change.repeat ? { repeat: change.repeat } : {}) }
      notify(sql, { kind: 'event', userIds: participants.filter(user => !before.has(user)), actorId: person.id, targetType: 'event', targetId: eventId, roomId: room.id,
        link: eventLink(room.id, eventId), summary: { name, text: whenText(timing, timeZone) } }, at)
      log('event.participants')
    }
    if (change.secret !== undefined && change.secret !== (event.secret === 1)) {
      sql.exec('UPDATE rt_events SET secret = ? WHERE id = ?', change.secret ? 1 : 0, eventId)
      log(change.secret ? 'event.secret' : 'event.public')
    }
    if (change.cancel) {
      if (change.cancel.cancelled) sql.exec('INSERT OR REPLACE INTO rt_event_exceptions (event_id, occurrence_at, cancelled) VALUES (?, ?, 1)', eventId, change.cancel.at)
      else sql.exec('DELETE FROM rt_event_exceptions WHERE event_id = ? AND occurrence_at = ?', eventId, change.cancel.at)
      log(change.cancel.cancelled ? 'event.cancel' : 'event.uncancel', { at: change.cancel.at })
      timingChanged = true
    }
    if (change.archived !== undefined && change.archived !== (event.archived_at !== null)) {
      sql.exec('UPDATE rt_events SET archived_at = ? WHERE id = ?', change.archived ? at : null, eventId)
      log(change.archived ? 'event.archive' : 'event.restore')
      timingChanged = true
    }
    sql.exec('UPDATE rt_events SET updated_at = ? WHERE id = ?', at, eventId)
    if (timingChanged) {
      // Reminders already due before this change are not sent again.
      sql.exec('UPDATE rt_events SET reminded_until = max(reminded_until, ?) WHERE id = ?', clockNow(), eventId)
      scheduleEventReminder(sql, eventId, clockNow())
    }
    changed(sql, { t: 'room', roomId: room.id, what: 'events', item: { type: 'event', id: eventId } })
    return { success: true }
  })
}

/** Opening an event answers my notifications about it. */
export function readEvent(storage: Storage, userId: number, eventId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const scope = eventScope(storage.sql, person, eventId)
    if (isFailure(scope)) return scope
    readNotificationsOf(storage.sql, person.id, [{ type: 'event', id: eventId }])
    return { success: true }
  })
}

// ---- The scheduler's part ----

/** Reminders skipped when the object was asleep for longer than this (a reminder an hour late is noise). */
const STALE = HOUR

/**
 * The `event_reminder` job: tells the participants about occurrences starting soon (`reminder_minutes` before) or now,
 * for reminder times since the last run. Answers the next run.
 */
export function runEventReminder(sql: SqlStorage, eventId: number, now: number): number | null {
  const row = sql.exec<EventRow & { room_archived: number | null; reminded_until: number }>(`SELECT e.${EVENT_COLUMNS.split(', ').join(', e.')}, e.reminded_until,
      r.archived_at AS room_archived FROM rt_events e JOIN rt_rooms r ON r.id = e.room_id WHERE e.id = ?`, eventId).toArray()[0]
  if (!row || row.archived_at !== null || row.room_archived !== null) return null
  const timeZone = timeZoneOf(sql)
  const timing = timingOf(row)
  const cancelled = cancelledOf(sql, eventId)
  const lead = (row.reminder_minutes ?? 0) * 60_000
  const since = Math.max(row.reminded_until, now - STALE)
  const participants = sql.exec<{ user_id: number }>('SELECT user_id FROM rt_event_participants WHERE event_id = ?', eventId).toArray().map(participant => participant.user_id)
  // Occurrences whose reminders fall in (since, now]: starting between `since` and `now + lead`.
  for (const occurrence of eventOccurrences(timing, since - (timing.endsAt - timing.startsAt) - 1, now + lead + 1, timeZone, cancelled, 50)) {
    if (occurrence.start <= since && occurrence.start - lead <= since) continue
    // Only the latest reminder of each occurrence: "starting now" replaces "in 30 minutes" when both are due.
    const due = [...(row.reminder_minutes ? [{ at: occurrence.start - lead, text: `dimulai ${REMINDER_LABELS[row.reminder_minutes]!.replace(' sebelumnya', ' lagi')}` }] : []),
      { at: occurrence.start, text: 'dimulai sekarang' }].filter(reminder => reminder.at > since && reminder.at <= now).pop()
    if (!due) continue
    notify(sql, {
      kind: 'event_reminder', userIds: participants, actorId: null, targetType: 'event', targetId: eventId, roomId: row.room_id,
      link: eventLink(row.room_id, eventId, timing.repeat.freq === 'none' ? null : occurrence.start), summary: { name: row.title, text: due.text },
    }, now)
  }
  sql.exec('UPDATE rt_events SET reminded_until = ? WHERE id = ?', now, eventId)
  return nextEventReminder(timing, row.reminder_minutes, now, timeZone, cancelled)?.at ?? null
}

// ---- Calendar feed (ICS) ----

/** Whether I have a calendar feed. */
export function calendarFeedStatus(storage: Storage, userId: number): { active: boolean; createdAt: number | null } | Failure {
  return asPerson(storage, userId, person => {
    const row = storage.sql.exec<{ created_at: number }>('SELECT created_at FROM rt_calendar_feeds WHERE user_id = ?', person.id).toArray()[0]
    return { active: !!row, createdAt: row?.created_at ?? null }
  })
}

/** Sets my feed's token (its hash; the route made the token), replacing the old one, or turns the feed off (null). */
export function setCalendarFeed(storage: Storage, userId: number, tokenHash: string | null): Ok | Failure {
  return asPerson(storage, userId, person => {
    if (tokenHash === null) storage.sql.exec('DELETE FROM rt_calendar_feeds WHERE user_id = ?', person.id)
    else storage.sql.exec('INSERT OR REPLACE INTO rt_calendar_feeds (user_id, token_hash, created_at) VALUES (?, ?, ?)', person.id, tokenHash, Date.now())
    return { success: true }
  })
}

/** The feed of the token's owner: their events from 30 days ago to 180 days ahead, or null for an unknown token. */
export function calendarFeed(storage: Storage, tokenHash: string, origin: string): { name: string; timeZone: string; events: IcsEvent[] } | null {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const owner = sql.exec<{ user_id: number }>('SELECT user_id FROM rt_calendar_feeds WHERE token_hash = ?', tokenHash).toArray()[0]
    if (!owner) return null
    const person = personOf(sql, owner.user_id)
    if (isFailure(person)) return null
    const now = Date.now()
    const timeZone = timeZoneOf(sql)
    const rows = myEventRows(sql, person, null)
    const details = new Map(rows.length ? sql.exec<{ id: number; notes_text: string; updated_at: number }>(`SELECT id, notes_text, updated_at FROM rt_events
      WHERE id IN (${rows.map(() => '?').join(', ')})`, ...rows.map(row => row.id)).toArray().map(row => [row.id, row]) : [])
    const events = occurrencesOf(sql, rows, now - 30 * DAY, now + 180 * DAY, timeZone).map(occurrence => ({
      uid: `ruangtim-event-${occurrence.eventId}-${occurrence.start}@${new URL(origin).host}`,
      start: occurrence.start, end: occurrence.end, allDay: occurrence.allDay, title: occurrence.title,
      description: [`Ruang: ${occurrence.roomName}`, details.get(occurrence.eventId)?.notes_text ?? ''].filter(Boolean).join('\n\n').slice(0, 2000),
      location: occurrence.location, url: origin + eventLink(occurrence.roomId, occurrence.eventId, occurrence.repeating ? occurrence.start : null),
      updatedAt: details.get(occurrence.eventId)?.updated_at ?? now,
    }))
    return { name: `Jadwal ${person.fullName}`, timeZone, events }
  })
}
