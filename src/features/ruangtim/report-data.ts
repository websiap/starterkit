// Laporan Kinerja's data: who may see whose report, and the cards a report counts (SPEC "Laporan Kinerja"). The rules
// themselves are in reports.ts. Runs inside the Durable Object.
import { can } from './access'
import type { CompanyRole } from './access'
import type { Failure } from './contract'
import type { PersonReport, ReportOptions, ReportPerson, ReportQuery, TeamReport } from './contract-reports'
import { REPORT_LIMITS } from './contract-reports'
import { timeZoneOf } from './members'
import type { Person } from './person'
import { adviceOf, blockersOf, chartOf, countsOf, periodOf, rate, ratingOf, scoreOf, type Period, type ReportCard } from './reports'
import { visibleRooms } from './rooms'
import { asPerson, roomScope, isFailure, visibleCardSql, type Storage } from './scope'
import { cardLink } from './targets'

const notFound: Failure = { error: 'Orang tidak ditemukan.', status: 404 }

/**
 * The active people `viewer` may see a report of, by name: everyone for Super User and Administrator; for a Manager,
 * themselves and the people in their rooms other than HQ; for everyone else, themselves.
 */
function reportablePeople(sql: SqlStorage, viewer: Person): ReportPerson[] {
  const columns = `SELECT m.user_id AS id, m.full_name, m.role FROM rt_members m JOIN users u ON u.id = m.user_id AND u.active = 1`
  const rows = can(viewer.role, 'room.seeAll')
    ? sql.exec<{ id: number; full_name: string; role: CompanyRole }>(`${columns} ORDER BY m.full_name COLLATE NOCASE`).toArray()
    : can(viewer.role, 'report.others')
      ? sql.exec<{ id: number; full_name: string; role: CompanyRole }>(`${columns} WHERE m.user_id = ?1 OR m.user_id IN (SELECT o.user_id FROM rt_room_members mine
          JOIN rt_rooms r ON r.id = mine.room_id AND r.kind != 'hq' JOIN rt_room_members o ON o.room_id = mine.room_id WHERE mine.user_id = ?1)
          ORDER BY m.full_name COLLATE NOCASE`, viewer.id).toArray()
      : sql.exec<{ id: number; full_name: string; role: CompanyRole }>(`${columns} WHERE m.user_id = ?`, viewer.id).toArray()
  return rows.map(row => ({ id: row.id, fullName: row.full_name, role: row.role }))
}

export function reportOptions(storage: Storage, userId: number): ReportOptions | Failure {
  return asPerson(storage, userId, person => ({
    people: reportablePeople(storage.sql, person),
    rooms: visibleRooms(storage.sql, person).map(room => ({ id: room.id, name: room.name, archived: room.archived })),
    team: can(person.role, 'report.others'),
  }))
}

type CardRow = {
  owner: number; id: number; name: string; room_id: number; room_name: string; list_name: string; complete_type: ReportCard['completeType']
  complete_set_at: number | null; due_at: number | null; created_at: number; first_move_at: number | null
}

/**
 * The cards `viewer` may open that count for someone in `ownerIds`, per owner: a card counts for its members, or for
 * its creator when it has none. Archived cards are left out; archived rooms and lists are not (history).
 */
function cardsByOwner(sql: SqlStorage, viewer: Person, ownerIds: number[], period: Period, roomId: number | null): Map<number, ReportCard[]> {
  const byOwner = new Map<number, ReportCard[]>(ownerIds.map(id => [id, []]))
  if (!ownerIds.length) return byOwner
  const roomVisible = can(viewer.role, 'room.seeAll') ? '?1 > 0' : 'EXISTS (SELECT 1 FROM rt_room_members vr WHERE vr.room_id = c.room_id AND vr.user_id = ?1)'
  const rows = sql.exec<CardRow>(`WITH owners(card_id, user_id) AS (
      SELECT card_id, user_id FROM rt_card_members
      UNION ALL SELECT id, created_by FROM rt_cards x WHERE created_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM rt_card_members y WHERE y.card_id = x.id))
    SELECT o.user_id AS owner, c.id, c.name, c.room_id, r.name AS room_name, l.name AS list_name, c.complete_type, c.complete_set_at, c.due_at, c.created_at,
      (SELECT min(m.at) FROM rt_card_moves m WHERE m.card_id = c.id AND m.from_list_id IS NOT NULL) AS first_move_at
    FROM owners o JOIN rt_cards c ON c.id = o.card_id JOIN rt_rooms r ON r.id = c.room_id JOIN rt_lists l ON l.id = c.list_id
    WHERE o.user_id IN (SELECT value FROM json_each(?2)) AND c.archived_at IS NULL AND c.created_at < ?3
      AND NOT (c.complete_type = 'done' AND c.complete_set_at < ?4) AND (?5 IS NULL OR c.room_id = ?5)
      AND ${roomVisible} AND ${visibleCardSql(viewer).replace('?', '?1')}
    ORDER BY c.due_at IS NULL, c.due_at, c.id`, viewer.id, JSON.stringify(ownerIds), period.cutoff, period.start, roomId).toArray()
  for (const row of rows) {
    byOwner.get(row.owner)?.push({
      id: row.id, name: row.name, roomId: row.room_id, roomName: row.room_name, listName: row.list_name, completeType: row.complete_type,
      completeSetAt: row.complete_set_at, dueAt: row.due_at, createdAt: row.created_at, firstMoveAt: row.first_move_at,
    })
  }
  return byOwner
}

/** The room filter must be a room the viewer sees. */
function roomFilter(sql: SqlStorage, viewer: Person, roomId: number | null): Failure | null {
  if (roomId === null) return null
  const room = roomScope(sql, viewer, roomId)
  return isFailure(room) ? room : null
}

/** One person's report (`targetId`, default myself) in the period. */
export function personReport(storage: Storage, userId: number, targetId: number | null, query: ReportQuery, now = Date.now()): PersonReport | Failure {
  return asPerson(storage, userId, viewer => {
    const sql = storage.sql
    const target = reportablePeople(sql, viewer).find(person => person.id === (targetId ?? viewer.id))
    if (!target) return notFound
    const failure = roomFilter(sql, viewer, query.roomId)
    if (failure) return failure
    const timeZone = timeZoneOf(sql)
    const period = periodOf(query.from, query.to, timeZone, now)
    const rated = rate(cardsByOwner(sql, viewer, [target.id], period, query.roomId).get(target.id)!, period)
    const counts = countsOf(rated, period)
    return {
      person: target, period, counts, score: scoreOf(counts), rating: ratingOf(counts), advice: adviceOf(counts),
      blockers: blockersOf(rated, period).map(blocker => ({ ...blocker, link: cardLink(blocker.roomId, blocker.cardId) })),
      chart: chartOf(rated, period, query.unit, timeZone),
      cards: rated.slice(0, REPORT_LIMITS.cards).map(({ status, card }) => ({
        id: card.id, name: card.name, roomId: card.roomId, roomName: card.roomName, listName: card.listName, status, dueAt: card.dueAt,
        doneAt: status === 'done' ? card.completeSetAt : null, link: cardLink(card.roomId, card.id),
      })),
      more: rated.length > REPORT_LIMITS.cards,
    }
  })
}

/** One row per person I may see a report of (leaders only). */
export function teamReport(storage: Storage, userId: number, query: ReportQuery, now = Date.now()): TeamReport | Failure {
  return asPerson(storage, userId, viewer => {
    const sql = storage.sql
    if (!can(viewer.role, 'report.others')) return { error: 'Kamu tidak punya akses untuk ini.', status: 403 }
    const failure = roomFilter(sql, viewer, query.roomId)
    if (failure) return failure
    const period = periodOf(query.from, query.to, timeZoneOf(sql), now)
    const people = reportablePeople(sql, viewer)
    const cards = cardsByOwner(sql, viewer, people.map(person => person.id), period, query.roomId)
    return {
      period,
      rows: people.map(person => {
        const counts = countsOf(rate(cards.get(person.id)!, period), period)
        return { person, counts, score: scoreOf(counts), rating: ratingOf(counts) }
      }),
    }
  })
}
