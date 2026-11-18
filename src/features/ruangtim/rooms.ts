// Rooms: HQ, teams, and projects. Phase 0 reads them (the sidebar, a room's header) and adds people to them; creating
// and configuring rooms comes in phase 1. Runs inside the Durable Object.
import { canSeeRoom, effectiveRole, isOverrideRole, type CompanyRole } from './access'
import type { Failure, Feature, Room, RoomKind, RoomSummary } from './contract'
import { personOf, type Person } from './person'

type RoomRow = {
  id: number; kind: RoomKind; name: string; description: string; color: string; features: string; default_tab: Room['defaultTab']
  archived_at: number | null; member: number; room_role: string | null
}

const notFound: Failure = { error: 'Ruang tidak ditemukan.', status: 404 }

export function hqId(sql: SqlStorage): number {
  return sql.exec<{ id: number }>("SELECT id FROM rt_rooms WHERE kind = 'hq'").one().id
}

/** Adds a person to a room (no change when they are already in it). Call inside `transactionSync`. */
export function joinRoom(sql: SqlStorage, roomId: number, userId: number, at = Date.now()) {
  sql.exec('INSERT OR IGNORE INTO rt_room_members (room_id, user_id, role, added_at) VALUES (?, ?, NULL, ?)', roomId, userId, at)
}

const ROOM_COLUMNS = `rt_rooms.id, rt_rooms.kind, rt_rooms.name, rt_rooms.description, rt_rooms.color, rt_rooms.features,
  rt_rooms.default_tab, rt_rooms.archived_at, (rm.user_id IS NOT NULL) AS member, rm.role AS room_role`

/** The rooms `person` can see, HQ first, then by kind and name. Archived rooms included (the list marks them). */
export function visibleRooms(sql: SqlStorage, person: Person): RoomSummary[] {
  return sql.exec<RoomRow>(`SELECT ${ROOM_COLUMNS} FROM rt_rooms
    LEFT JOIN rt_room_members rm ON rm.room_id = rt_rooms.id AND rm.user_id = ?
    ORDER BY rt_rooms.kind = 'hq' DESC, rt_rooms.kind, rt_rooms.sort, rt_rooms.name COLLATE NOCASE`, person.id).toArray()
    .filter(row => canSeeRoom(person.role, row.member === 1))
    .map(summaryOf)
}

const summaryOf = (row: RoomRow): RoomSummary =>
  ({ id: row.id, kind: row.kind, name: row.name, color: row.color, member: row.member === 1, archived: row.archived_at !== null })

/** One room with my role in it and its members; a room I cannot see answers like a missing one. */
export function getRoom(sql: SqlStorage, person: Person, roomId: number): Room | Failure {
  const row = sql.exec<RoomRow>(`SELECT ${ROOM_COLUMNS} FROM rt_rooms
    LEFT JOIN rt_room_members rm ON rm.room_id = rt_rooms.id AND rm.user_id = ? WHERE rt_rooms.id = ?`, person.id, roomId).toArray()[0]
  if (!row || !canSeeRoom(person.role, row.member === 1)) return notFound
  const members = sql.exec<{ id: number; full_name: string; role: CompanyRole; room_role: string | null }>(`SELECT m.user_id AS id, m.full_name, m.role, rm.role AS room_role
    FROM rt_room_members rm JOIN rt_members m ON m.user_id = rm.user_id JOIN users ON users.id = m.user_id
    WHERE rm.room_id = ? AND users.active = 1 ORDER BY m.full_name COLLATE NOCASE`, roomId).toArray()
  return {
    ...summaryOf(row),
    description: row.description,
    features: JSON.parse(row.features) as Feature[],
    defaultTab: row.default_tab,
    myRole: effectiveRole(person.role, isOverrideRole(row.room_role) ? row.room_role : null),
    members: members.map(m => ({ id: m.id, fullName: m.full_name, role: effectiveRole(m.role, isOverrideRole(m.room_role) ? m.room_role : null) })),
  }
}

/** `getRoom` for the person signed in as `userId`. */
export function roomFor(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, userId: number, roomId: number): Room | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    return 'error' in person ? person : getRoom(storage.sql, person, roomId)
  })
}
