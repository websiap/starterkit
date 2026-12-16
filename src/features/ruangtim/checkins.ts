// Pertanyaan (SPEC "Pertanyaan (check-ins)"): a question asked on days of the week at a time, to recipients (the
// room's members by default). At each time the scheduler opens a round and tells the recipients; they answer in rich
// text (with attachments), others comment and cheer on answers. Pause and resume, archive. A missed week opens one
// round, not five. Runs inside the Durable Object.
import { can } from './access'
import { recordCreate, replayCreate } from './task-creates'
import { logActivity } from './activity'
import { cheersFor } from './cheers'
import { clockNow } from './clock'
import type { Failure, Ok } from './contract'
import { SCHEDULE_LIMITS, type CheckinAnswer, type CheckinChange, type CheckinDetail, type CheckinInput, type CheckinRound, type CheckinSummary } from './contract-schedule'
import { filesFor } from './files'
import { setJob } from './jobs'
import { timeZoneOf } from './members'
import { notify, readNotificationsOf } from './notifications'
import type { Person } from './person'
import { changed } from './realtime'
import { lastCheckinAt, nextCheckinAt, type Weekday } from './recurrence'
import type { RichDoc, RichText } from './richtext'
import { asPerson, forbidden, isFailure, roomPeople, roomScope, writableRoom, type Storage } from './scope'
import { answerScope, CHECKIN_COLUMNS, checkinLink, checkinScope, roomMembers, type CheckinRow } from './targets'

/** SQL condition: check-in `k` is visible to `person` given they see its room (bind `person.id` as ?1). */
export const visibleCheckinSql = (person: Person) => can(person.role, 'secret.seeAll')
  ? '?1 > 0'
  : '(k.secret = 0 OR k.created_by = ?1 OR EXISTS (SELECT 1 FROM rt_checkin_recipients vr WHERE vr.checkin_id = k.id AND vr.user_id = ?1))'

type SummaryRow = CheckinRow & { recipients: number; round_id: number | null; opens_at: number | null; answered: number; recipient: number; mine_answered: number }

const SUMMARY_SELECT = `SELECT k.${CHECKIN_COLUMNS.split(', ').join(', k.')},
    (SELECT count(*) FROM rt_checkin_recipients WHERE checkin_id = k.id) AS recipients,
    lr.id AS round_id, lr.opens_at,
    (SELECT count(*) FROM rt_checkin_answers WHERE round_id = lr.id) AS answered,
    EXISTS (SELECT 1 FROM rt_checkin_recipients WHERE checkin_id = k.id AND user_id = ?1) AS recipient,
    EXISTS (SELECT 1 FROM rt_checkin_answers WHERE round_id = lr.id AND user_id = ?1) AS mine_answered
  FROM rt_checkins k LEFT JOIN rt_checkin_rounds lr ON lr.id = (SELECT max(id) FROM rt_checkin_rounds WHERE checkin_id = k.id)`

const summaryOf = (row: SummaryRow): CheckinSummary => ({
  id: row.id, roomId: row.room_id, question: row.question, days: JSON.parse(row.days) as Weekday[], time: row.time, paused: row.paused === 1,
  archived: row.archived_at !== null, secret: row.secret === 1, recipients: row.recipients,
  nextRoundAt: row.paused === 1 || row.archived_at !== null ? null : row.next_round_at,
  lastRound: row.round_id === null ? null : { id: row.round_id, opensAt: row.opens_at!, answered: row.answered },
  pending: row.recipient === 1 && row.round_id !== null && row.mine_answered === 0 && row.archived_at === null,
})

/** A room's check-ins (`archived`: the archived ones). */
export function listCheckins(storage: Storage, userId: number, roomId: number, archived: boolean): CheckinSummary[] | Failure {
  return asPerson(storage, userId, person => {
    const room = roomScope(storage.sql, person, roomId)
    if (isFailure(room)) return room
    return checkinsOf(storage.sql, person, roomId, archived)
  })
}

export function checkinsOf(sql: SqlStorage, person: Person, roomId: number, archived: boolean): CheckinSummary[] {
  return sql.exec<SummaryRow>(`${SUMMARY_SELECT} WHERE k.room_id = ?2 AND k.archived_at IS ${archived ? 'NOT ' : ''}NULL AND ${visibleCheckinSql(person)}
    ORDER BY k.paused, k.id DESC LIMIT 200`, person.id, roomId).toArray().map(summaryOf)
}

/** Latest rounds I have not answered, across the rooms I am in (Beranda's "Pertanyaan menunggu"). */
export function pendingRounds(sql: SqlStorage, person: Person): { checkinId: number; roomId: number; roomName: string; question: string; roundId: number; opensAt: number }[] {
  return sql.exec<{ checkin_id: number; room_id: number; room_name: string; question: string; round_id: number; opens_at: number }>(`SELECT k.id AS checkin_id, k.room_id,
      r.name AS room_name, k.question, lr.id AS round_id, lr.opens_at
    FROM rt_checkin_recipients me JOIN rt_checkins k ON k.id = me.checkin_id JOIN rt_rooms r ON r.id = k.room_id
    JOIN rt_checkin_rounds lr ON lr.id = (SELECT max(id) FROM rt_checkin_rounds WHERE checkin_id = k.id)
    WHERE me.user_id = ?1 AND k.archived_at IS NULL AND r.archived_at IS NULL
      AND EXISTS (SELECT 1 FROM rt_room_members rm WHERE rm.room_id = k.room_id AND rm.user_id = ?1)
      AND NOT EXISTS (SELECT 1 FROM rt_checkin_answers a WHERE a.round_id = lr.id AND a.user_id = ?1)
    ORDER BY lr.opens_at DESC LIMIT 20`, person.id).toArray()
    .map(row => ({ checkinId: row.checkin_id, roomId: row.room_id, roomName: row.room_name, question: row.question, roundId: row.round_id, opensAt: row.opens_at }))
}

type AnswerRow = { id: number; round_id: number; user_id: number | null; full_name: string | null; body: string; created_at: number; edited_at: number | null; comments: number }

/** A check-in with its latest rounds (`before`: rounds older than that round id). */
export function checkinDetail(storage: Storage, userId: number, checkinId: number, before: number | null): CheckinDetail | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = checkinScope(sql, person, checkinId)
    if (isFailure(scope)) return scope
    const summary = summaryOf(sql.exec<SummaryRow>(`${SUMMARY_SELECT} WHERE k.id = ?2`, person.id, checkinId).one())
    const recipients = sql.exec<{ id: number; full_name: string }>(`SELECT r.user_id AS id, m.full_name FROM rt_checkin_recipients r JOIN rt_members m ON m.user_id = r.user_id
      WHERE r.checkin_id = ? ORDER BY m.full_name COLLATE NOCASE`, checkinId).toArray()
    const author = scope.checkin.created_by === null ? undefined : sql.exec<{ full_name: string }>('SELECT full_name FROM rt_members WHERE user_id = ?', scope.checkin.created_by).toArray()[0]
    const rounds = sql.exec<{ id: number; opens_at: number }>(`SELECT id, opens_at FROM rt_checkin_rounds WHERE checkin_id = ? ${before ? 'AND id < ?' : ''}
      ORDER BY id DESC LIMIT ?`, ...[checkinId, ...(before ? [before] : []), SCHEDULE_LIMITS.roundsPage + 1]).toArray()
    const shown = rounds.slice(0, SCHEDULE_LIMITS.roundsPage)
    const answers = shown.length ? sql.exec<AnswerRow>(`SELECT a.id, a.round_id, a.user_id, m.full_name, a.body, a.created_at, a.edited_at,
        (SELECT count(*) FROM rt_comments c WHERE c.target_type = 'checkin_answer' AND c.target_id = a.id AND c.deleted_at IS NULL) AS comments
      FROM rt_checkin_answers a LEFT JOIN rt_members m ON m.user_id = a.user_id WHERE a.round_id IN (${shown.map(() => '?').join(', ')}) ORDER BY a.id`,
    ...shown.map(round => round.id)).toArray() : []
    const ids = answers.map(answer => answer.id)
    const cheers = cheersFor(sql, 'checkin_answer', ids, person.id)
    const files = filesFor(sql, 'checkin_answer', ids, person.id)
    const toAnswer = (row: AnswerRow): CheckinAnswer => ({
      id: row.id, roundId: row.round_id, body: JSON.parse(row.body) as RichDoc, createdAt: row.created_at, editedAt: row.edited_at, comments: row.comments,
      author: row.user_id === null ? null : { id: row.user_id, fullName: row.full_name ?? 'Mantan anggota' },
      cheers: cheers.get(row.id) ?? [], files: files.get(row.id) ?? [], mine: row.user_id === person.id,
    })
    const roundList: CheckinRound[] = shown.map(round => {
      const list = answers.filter(answer => answer.round_id === round.id)
      const answered = new Set(list.map(answer => answer.user_id))
      return {
        id: round.id, opensAt: round.opens_at, answers: list.map(toAnswer),
        missing: recipients.filter(recipient => !answered.has(recipient.id)).map(recipient => ({ id: recipient.id, fullName: recipient.full_name })),
      }
    })
    return {
      ...summary,
      author: scope.checkin.created_by === null ? null : { id: scope.checkin.created_by, fullName: author?.full_name ?? 'Mantan anggota' },
      recipientList: recipients.map(recipient => ({ id: recipient.id, fullName: recipient.full_name })),
      rounds: roundList,
      hasMore: rounds.length > SCHEDULE_LIMITS.roundsPage,
      allowed: { edit: scope.canEdit, answer: scope.canReact && scope.recipient && scope.checkin.archived_at === null, comment: scope.canReact },
    }
  })
}

/** Recipients among `ids` who belong to the room (or the room's members). The author is asked too when they are a member. */
function recipientsOf(sql: SqlStorage, roomId: number, ids: number[] | null): number[] {
  return ids === null ? roomMembers(sql, roomId) : roomPeople(sql, roomId, ids)
}

/** Points the round job at the next time (or removes it when paused or archived). */
function scheduleRounds(sql: SqlStorage, checkinId: number, after: number) {
  const row = sql.exec<{ days: string; time: string; paused: number; archived_at: number | null }>('SELECT days, time, paused, archived_at FROM rt_checkins WHERE id = ?', checkinId).one()
  const next = row.paused === 1 || row.archived_at !== null ? null : nextCheckinAt(JSON.parse(row.days) as number[], row.time, after, timeZoneOf(sql))
  sql.exec('UPDATE rt_checkins SET next_round_at = ? WHERE id = ?', next, checkinId)
  setJob(sql, 'checkin_round', checkinId, next)
}

export function createCheckin(storage: Storage, userId: number, input: CheckinInput): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const room = writableRoom(sql, person, input.roomId)
    if (isFailure(room)) return room
    if (!can(room.role, 'item.create')) return forbidden
    const replay = replayCreate(sql, person.id, 'checkin.create', String(room.id), input.clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const scope = checkinScope(sql, person, replay.id)
      return isFailure(scope) ? scope : { id: replay.id }
    }
    const recipients = recipientsOf(sql, room.id, input.recipientIds)
    if (!recipients.length) return { error: 'Pilih paling sedikit satu penerima di ruang ini.', status: 400 }
    const at = Date.now()
    const id = sql.exec<{ id: number }>(`INSERT INTO rt_checkins (room_id, question, days, time, secret, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, room.id, input.question, JSON.stringify(input.days), input.time, input.secret ? 1 : 0, person.id, at, at).one().id
    recordCreate(sql, person.id, 'checkin.create', String(room.id), input.clientId, 'checkin', { id })
    for (const user of recipients) sql.exec('INSERT INTO rt_checkin_recipients (checkin_id, user_id) VALUES (?, ?)', id, user)
    scheduleRounds(sql, id, clockNow())
    logActivity(sql, { roomId: room.id, actorId: person.id, action: 'checkin.create', targetType: 'checkin', targetId: id, summary: { name: input.question } }, at)
    return { id }
  })
}

/** Edits, pauses or resumes, makes secret or public, changes recipients, archives or restores a check-in. */
export function changeCheckin(storage: Storage, userId: number, checkinId: number, change: CheckinChange): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = checkinScope(sql, person, checkinId)
    if (isFailure(scope)) return scope
    const room = scope.room!
    if (room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (!scope.canEdit) return forbidden
    const { checkin } = scope
    const recipients = change.recipientIds ? recipientsOf(sql, room.id, change.recipientIds) : null
    if (recipients && !recipients.length) return { error: 'Pilih paling sedikit satu penerima di ruang ini.', status: 400 }
    const secret = change.secret ?? checkin.secret === 1
    const stillSees = can(person.role, 'secret.seeAll') || checkin.created_by === person.id || (recipients ? recipients.includes(person.id) : scope.recipient)
    if (secret && !stillSees) return { error: 'Pertanyaan rahasia: kamu akan kehilangan akses jika keluar dari penerimanya.', status: 409 }

    const at = Date.now()
    const name = change.question ?? checkin.question
    const log = (action: string) => logActivity(sql, { roomId: room.id, actorId: person.id, action, targetType: 'checkin', targetId: checkinId, summary: { name } }, at)
    if (change.question !== undefined) sql.exec('UPDATE rt_checkins SET question = ? WHERE id = ?', change.question, checkinId)
    if (change.days !== undefined) sql.exec('UPDATE rt_checkins SET days = ? WHERE id = ?', JSON.stringify(change.days), checkinId)
    if (change.time !== undefined) sql.exec('UPDATE rt_checkins SET time = ? WHERE id = ?', change.time, checkinId)
    if (change.question !== undefined || change.days !== undefined || change.time !== undefined) log('checkin.update')
    if (recipients) {
      sql.exec(`DELETE FROM rt_checkin_recipients WHERE checkin_id = ? AND user_id NOT IN (${recipients.map(() => '?').join(', ')})`, checkinId, ...recipients)
      for (const user of recipients) sql.exec('INSERT OR IGNORE INTO rt_checkin_recipients (checkin_id, user_id) VALUES (?, ?)', checkinId, user)
      log('checkin.recipients')
    }
    if (change.secret !== undefined && change.secret !== (checkin.secret === 1)) {
      sql.exec('UPDATE rt_checkins SET secret = ? WHERE id = ?', change.secret ? 1 : 0, checkinId)
      log(change.secret ? 'checkin.secret' : 'checkin.public')
    }
    if (change.paused !== undefined && change.paused !== (checkin.paused === 1)) {
      sql.exec('UPDATE rt_checkins SET paused = ? WHERE id = ?', change.paused ? 1 : 0, checkinId)
      log(change.paused ? 'checkin.pause' : 'checkin.resume')
    }
    if (change.archived !== undefined && change.archived !== (checkin.archived_at !== null)) {
      sql.exec('UPDATE rt_checkins SET archived_at = ? WHERE id = ?', change.archived ? at : null, checkinId)
      log(change.archived ? 'checkin.archive' : 'checkin.restore')
    }
    sql.exec('UPDATE rt_checkins SET updated_at = ? WHERE id = ?', at, checkinId)
    // Resuming starts from now: rounds missed while paused are not opened.
    scheduleRounds(sql, checkinId, clockNow())
    changed(sql, { t: 'room', roomId: room.id, what: 'checkins', item: { type: 'checkin', id: checkinId } })
    return { success: true }
  })
}

/** Answers a round (a recipient, once per round; later calls edit the answer). */
export function answerRound(storage: Storage, userId: number, roundId: number, body: RichText): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const round = sql.exec<{ checkin_id: number }>('SELECT checkin_id FROM rt_checkin_rounds WHERE id = ?', roundId).toArray()[0]
    if (!round) return { error: 'Putaran tidak ditemukan.', status: 404 }
    const scope = checkinScope(sql, person, round.checkin_id)
    if (isFailure(scope)) return { error: 'Putaran tidak ditemukan.', status: 404 }
    if (scope.room!.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (scope.checkin.archived_at !== null) return { error: 'Pertanyaan ini diarsipkan.', status: 409 }
    if (!scope.recipient || !scope.canReact) return { error: 'Pertanyaan ini tidak ditujukan untukmu.', status: 403 }
    const at = Date.now()
    const existing = sql.exec<{ id: number }>('SELECT id FROM rt_checkin_answers WHERE round_id = ? AND user_id = ?', roundId, person.id).toArray()[0]
    let id: number
    if (existing) {
      id = existing.id
      sql.exec('UPDATE rt_checkin_answers SET body = ?, body_text = ?, edited_at = ? WHERE id = ?', JSON.stringify(body.doc), body.text, at, id)
    } else {
      id = sql.exec<{ id: number }>(`INSERT INTO rt_checkin_answers (round_id, checkin_id, user_id, body, body_text, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
        roundId, round.checkin_id, person.id, JSON.stringify(body.doc), body.text, at).one().id
      logActivity(sql, { roomId: scope.room!.id, actorId: person.id, action: 'checkin.answer', targetType: 'checkin', targetId: round.checkin_id, summary: { name: scope.checkin.question, text: body.text.slice(0, 140) } }, at)
    }
    saveMentions(sql, scope.room!.id, id, body.mentions, person.id, scope.checkin.question, checkinLink(scope.room!.id, round.checkin_id))
    // Answering is reading: the round's notification is done.
    readNotificationsOf(sql, person.id, [{ type: 'checkin', id: round.checkin_id }])
    changed(sql, { t: 'room', roomId: scope.room!.id, what: 'checkins', item: { type: 'checkin', id: round.checkin_id } })
    return { id }
  })
}

function saveMentions(sql: SqlStorage, roomId: number, answerId: number, ids: number[], actorId: number, question: string, link: string) {
  const before = new Set(sql.exec<{ user_id: number }>("SELECT user_id FROM rt_mentions WHERE source_type = 'checkin_answer' AND source_id = ?", answerId).toArray().map(row => row.user_id))
  sql.exec("DELETE FROM rt_mentions WHERE source_type = 'checkin_answer' AND source_id = ?", answerId)
  const people = roomPeople(sql, roomId, ids)
  for (const user of people) sql.exec("INSERT OR IGNORE INTO rt_mentions (source_type, source_id, user_id) VALUES ('checkin_answer', ?, ?)", answerId, user)
  notify(sql, { kind: 'mention', userIds: people.filter(user => !before.has(user)), actorId, targetType: 'checkin_answer', targetId: answerId, roomId, link: `${link}#jawaban-${answerId}`, summary: { name: question } })
}

/** Deletes my answer (or, for room leaders, anyone's): its comments, cheers, and attachments go too. */
export function deleteAnswer(storage: Storage, userId: number, answerId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = answerScope(sql, person, answerId)
    if (isFailure(scope)) return scope
    if (scope.room!.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (scope.answer.user_id !== person.id && !can(scope.room!.role, 'item.edit')) return forbidden
    const at = Date.now()
    const comments = sql.exec<{ id: number }>("SELECT id FROM rt_comments WHERE target_type = 'checkin_answer' AND target_id = ?", answerId).toArray().map(row => row.id)
    if (comments.length) sql.exec(`DELETE FROM rt_cheers WHERE primary_type = 'comment' AND primary_id IN (${comments.map(() => '?').join(', ')})`, ...comments)
    sql.exec("DELETE FROM rt_comments WHERE target_type = 'checkin_answer' AND target_id = ?", answerId)
    sql.exec("DELETE FROM rt_cheers WHERE primary_type = 'checkin_answer' AND primary_id = ?", answerId)
    sql.exec("DELETE FROM rt_mentions WHERE source_type = 'checkin_answer' AND source_id = ?", answerId)
    sql.exec("DELETE FROM rt_notifications WHERE target_type = 'checkin_answer' AND target_id = ?", answerId)
    sql.exec("UPDATE rt_files SET deleted_at = ? WHERE target_type = 'checkin_answer' AND target_id = ? AND deleted_at IS NULL", at, answerId)
    sql.exec('DELETE FROM rt_checkin_answers WHERE id = ?', answerId)
    changed(sql, { t: 'room', roomId: scope.room!.id, what: 'checkins', item: { type: 'checkin', id: scope.answer.checkin_id } })
    return { success: true }
  })
}

/** Opening a check-in answers my notifications about its rounds. */
export function readCheckin(storage: Storage, userId: number, checkinId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const scope = checkinScope(storage.sql, person, checkinId)
    if (isFailure(scope)) return scope
    readNotificationsOf(storage.sql, person.id, [{ type: 'checkin', id: checkinId }])
    return { success: true }
  })
}

// ---- The scheduler's part ----

/**
 * The `checkin_round` job: opens the latest due round (one, however many were missed while the object slept), tells
 * the recipients, and answers the next round's time.
 */
export function runCheckinRound(sql: SqlStorage, checkinId: number, dueAt: number, now: number): number | null {
  const row = sql.exec<CheckinRow & { room_archived: number | null }>(`SELECT k.${CHECKIN_COLUMNS.split(', ').join(', k.')}, r.archived_at AS room_archived
    FROM rt_checkins k JOIN rt_rooms r ON r.id = k.room_id WHERE k.id = ?`, checkinId).toArray()[0]
  if (!row || row.paused === 1 || row.archived_at !== null) return null
  const days = JSON.parse(row.days) as number[]
  const timeZone = timeZoneOf(sql)
  const next = nextCheckinAt(days, row.time, now, timeZone)
  sql.exec('UPDATE rt_checkins SET next_round_at = ? WHERE id = ?', next, checkinId)
  if (row.room_archived !== null) return next
  const opensAt = lastCheckinAt(days, row.time, now, Math.min(dueAt, row.next_round_at ?? dueAt), timeZone)
  if (opensAt === null) return next
  const created = sql.exec('INSERT OR IGNORE INTO rt_checkin_rounds (checkin_id, opens_at) VALUES (?, ?) RETURNING id', checkinId, opensAt).toArray().length
  if (!created) return next
  const recipients = sql.exec<{ user_id: number }>('SELECT user_id FROM rt_checkin_recipients WHERE checkin_id = ?', checkinId).toArray().map(recipient => recipient.user_id)
  // A new round replaces the reminder of the previous one.
  sql.exec("UPDATE rt_notifications SET read_at = ? WHERE kind = 'checkin' AND target_type = 'checkin' AND target_id = ? AND read_at IS NULL", now, checkinId)
  notify(sql, { kind: 'checkin', userIds: recipients, actorId: null, targetType: 'checkin', targetId: checkinId, roomId: row.room_id, link: checkinLink(row.room_id, checkinId), summary: { name: row.question } }, now)
  changed(sql, { t: 'room', roomId: row.room_id, what: 'checkins', item: { type: 'checkin', id: checkinId } })
  return next
}
