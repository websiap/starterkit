// Recurring cards (SPEC "Ulangi"): a card is the template; on each run the scheduler copies it into the target list
// with a dated, numbered, or plain name, a due date one period later, and the parts the rule copies. A missed run is
// caught up once: three missed days make one card, for today. Runs inside the Durable Object.
import { can } from './access'
import { logActivity } from './activity'
import { listRow } from './boards'
import { copyCardInto, type FileCopy } from './cards'
import { clockNow } from './clock'
import type { Failure, Ok } from './contract'
import type { RecurrenceInfo, RecurrenceInput } from './contract-schedule'
import { setJob } from './jobs'
import { timeZoneOf } from './members'
import { notify } from './notifications'
import { cardDueAt, cardRunName, lastCardRun, nextCardRun, type CardRule } from './recurrence'
import { asPerson, cardChanged, forbidden, isFailure, writableCard, type Storage } from './scope'
import { cardLink } from './targets'

type RecurrenceRow = { id: number; card_id: number; list_id: number; rule: string; next_run_at: number | null; last_run_at: number | null; sequence: number; active: number; created_by: number | null }

const RECURRENCE_COLUMNS = 'id, card_id, list_id, rule, next_run_at, last_run_at, sequence, active, created_by'

/** A card's repeat rule, for its sheet. */
export function recurrenceOf(sql: SqlStorage, cardId: number): RecurrenceInfo | null {
  const row = sql.exec<RecurrenceRow & { list_name: string | null }>(`SELECT r.${RECURRENCE_COLUMNS.split(', ').join(', r.')}, l.name AS list_name
    FROM rt_recurrences r LEFT JOIN rt_lists l ON l.id = r.list_id WHERE r.card_id = ? AND r.active = 1`, cardId).toArray()[0]
  if (!row) return null
  return { listId: row.list_id, listName: row.list_name ?? 'List terhapus', rule: JSON.parse(row.rule) as CardRule, nextRunAt: row.next_run_at, lastRunAt: row.last_run_at, sequence: row.sequence }
}

/** Sets (or replaces) a card's repeat rule: whoever may edit the card and add cards to the target list's room. */
export function setRecurrence(storage: Storage, userId: number, cardId: number, input: RecurrenceInput): RecurrenceInfo | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = writableCard(sql, person, cardId)
    if (isFailure(scope)) return scope
    if (!scope.canEdit || !can(scope.room.role, 'item.create')) return forbidden
    const list = listRow(sql, input.listId)
    if (!list || list.archived_at !== null || list.board_id !== scope.card.board_id) return { error: 'Pilih list di papan ruang ini.', status: 400 }
    const now = clockNow()
    const next = nextCardRun(input.rule, now, timeZoneOf(sql))
    if (next === null) return { error: 'Tidak ada jadwal yang tersisa sebelum tanggal akhir.', status: 400 }
    const at = Date.now()
    const existing = sql.exec<{ id: number }>('SELECT id FROM rt_recurrences WHERE card_id = ?', cardId).toArray()[0]
    const id = existing
      ? (sql.exec(`UPDATE rt_recurrences SET list_id = ?, rule = ?, next_run_at = ?, active = 1, created_by = ?, updated_at = ? WHERE id = ?`,
        list.id, JSON.stringify(input.rule), next, person.id, at, existing.id), existing.id)
      : sql.exec<{ id: number }>(`INSERT INTO rt_recurrences (card_id, list_id, rule, next_run_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        cardId, list.id, JSON.stringify(input.rule), next, person.id, at, at).one().id
    setJob(sql, 'card_recurrence', id, next)
    logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: 'card.repeat', targetType: 'card', targetId: cardId, summary: { name: scope.card.name } }, at)
    cardChanged(sql, scope)
    return recurrenceOf(sql, cardId)!
  })
}

/** Stops a card's repetition (the cards made so far stay). */
export function stopRecurrence(storage: Storage, userId: number, cardId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = writableCard(sql, person, cardId)
    if (isFailure(scope)) return scope
    if (!scope.canEdit) return forbidden
    const row = sql.exec<{ id: number }>('SELECT id FROM rt_recurrences WHERE card_id = ? AND active = 1', cardId).toArray()[0]
    if (!row) return { success: true }
    sql.exec('UPDATE rt_recurrences SET active = 0, next_run_at = NULL, updated_at = ? WHERE id = ?', Date.now(), row.id)
    setJob(sql, 'card_recurrence', row.id, null)
    logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: 'card.repeat.stop', targetType: 'card', targetId: cardId, summary: { name: scope.card.name } })
    cardChanged(sql, scope)
    return { success: true }
  })
}

/** The template's room is archived, its list gone: why a run made no card. Thrown so the job records it and retries. */
export class RunError extends Error {}

/**
 * The `card_recurrence` job: makes the card of the latest due run (one, however many were missed) and answers the
 * next run's time, with the R2 objects to copy for its attachments.
 */
export function runCardRecurrence(sql: SqlStorage, recurrenceId: number, dueAt: number, now: number): { next: number | null; files: FileCopy[] } {
  const rec = sql.exec<RecurrenceRow>(`SELECT ${RECURRENCE_COLUMNS} FROM rt_recurrences WHERE id = ?`, recurrenceId).toArray()[0]
  if (!rec || rec.active !== 1) return { next: null, files: [] }
  const rule = JSON.parse(rec.rule) as CardRule
  const timeZone = timeZoneOf(sql)
  const next = nextCardRun(rule, now, timeZone)
  const runAt = lastCardRun(rule, now, Math.min(dueAt, rec.next_run_at ?? dueAt), timeZone)
  const card = sql.exec<{ name: string; room_id: number; board_id: number; room_archived: number | null }>(`SELECT c.name, c.room_id, c.board_id, r.archived_at AS room_archived
    FROM rt_cards c JOIN rt_rooms r ON r.id = c.room_id WHERE c.id = ?`, rec.card_id).toArray()[0]
  if (!card) return { next: null, files: [] }
  let files: FileCopy[] = []
  if (runAt !== null && card.room_archived === null) {
    // The target list, or (when it was archived or moved away) the template's board's first open "Biasa" list.
    const target = listRow(sql, rec.list_id)
    const list = target && target.archived_at === null && target.board_id === card.board_id ? target
      : sql.exec<{ id: number }>(`SELECT id FROM rt_lists WHERE board_id = ? AND archived_at IS NULL ORDER BY complete_type != 'todo', position LIMIT 1`, card.board_id).toArray()
        .map(row => listRow(sql, row.id)!)[0]
    if (!list) throw new RunError('Papan tugas ini tidak punya list yang terbuka.')
    const by = rec.created_by ?? sql.exec<{ created_by: number | null }>('SELECT created_by FROM rt_cards WHERE id = ?', rec.card_id).one().created_by
    if (by === null) throw new RunError('Pembuat tugas berulang ini sudah tidak ada.')
    const sequence = rec.sequence + 1
    const name = cardRunName(card.name, rule.suffix, runAt, sequence, timeZone)
    const created = copyCardInto(sql, rec.card_id, { roomId: card.room_id, list }, {
      name, index: null, by, dates: { startAt: null, dueAt: cardDueAt(rule, runAt, timeZone) }, recurrenceId: rec.id,
      labels: rule.copy.labels, members: rule.copy.members, checklists: rule.copy.checklists, items: rule.copy.items,
      itemMembers: rule.copy.itemMembers, itemDates: false, attachments: rule.copy.attachments,
    }, now)
    files = created.files
    sql.exec('UPDATE rt_recurrences SET sequence = ?, last_run_at = ? WHERE id = ?', sequence, runAt, rec.id)
    logActivity(sql, { roomId: card.room_id, actorId: by, action: 'card.repeat.run', targetType: 'card', targetId: created.id, summary: { name, from: card.name } }, now)
    const members = sql.exec<{ user_id: number }>('SELECT user_id FROM rt_card_members WHERE card_id = ?', created.id).toArray().map(row => row.user_id)
    notify(sql, { kind: 'assigned', userIds: members, actorId: null, targetType: 'card', targetId: created.id, roomId: card.room_id, link: cardLink(card.room_id, created.id), summary: { name } }, now)
  }
  sql.exec('UPDATE rt_recurrences SET next_run_at = ? WHERE id = ?', next, rec.id)
  return { next, files }
}

/** After a failed run: go on with the next run after `now`. */
export function skipCardRecurrence(sql: SqlStorage, recurrenceId: number, now: number): number | null {
  const rec = sql.exec<{ rule: string; active: number }>('SELECT rule, active FROM rt_recurrences WHERE id = ?', recurrenceId).toArray()[0]
  if (!rec || rec.active !== 1) return null
  const next = nextCardRun(JSON.parse(rec.rule) as CardRule, now, timeZoneOf(sql))
  sql.exec('UPDATE rt_recurrences SET next_run_at = ? WHERE id = ?', next, recurrenceId)
  return next
}
