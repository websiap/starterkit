// Who sees what, read in the same synchronous block as the write that depends on it: a room and my role in it, a card
// and what I may do with it. Anything I cannot see answers like a missing one (404). Runs inside the Durable Object.
import { can, canSeeItem, canSeeRoom, effectiveRole, isCompanyAdmin, isOverrideRole, type CompanyRole, type OverrideRole } from './access'
import type { Failure, RoomKind } from './contract'
import type { AccessItem } from './contract-access'
import { personOf, type Person } from './person'
import { changed, forget, pendingMark } from './realtime'

export type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

export const forbidden: Failure = { error: 'Kamu tidak punya akses untuk ini.', status: 403 }
export const roomNotFound: Failure = { error: 'Ruang tidak ditemukan.', status: 404 }
export const cardNotFound: Failure = { error: 'Tugas tidak ditemukan.', status: 404 }
export const archivedRoom: Failure = { error: 'Ruang ini diarsipkan. Pulihkan dulu untuk mengubah isinya.', status: 409 }

export const isFailure = (value: unknown): value is Failure => typeof value === 'object' && value !== null && 'error' in value && 'status' in value

/** Runs `work` for the signed-in person in one transaction, or answers why they cannot. */
export function asPerson<T>(storage: Storage, userId: number, work: (person: Person) => T | Failure): T | Failure {
  const mark = pendingMark(storage.sql)
  try {
    return storage.transactionSync(() => {
      const person = personOf(storage.sql, userId)
      return isFailure(person) ? person : work(person)
    })
  } catch (error) {
    // Rolled back: the sockets hear nothing about it.
    forget(storage.sql, mark)
    throw error
  }
}

export type RoomScope = {
  id: number
  kind: RoomKind
  name: string
  archived: boolean
  /** My effective role in the room. */
  role: CompanyRole
  member: boolean
  boardId: number
}

/** The room as `person` sees it, or 404. */
export function roomScope(sql: SqlStorage, person: Person, roomId: number): RoomScope | Failure {
  const row = sql.exec<{ id: number; kind: RoomKind; name: string; archived_at: number | null; member: number; room_role: string | null; board_id: number }>(`SELECT r.id, r.kind, r.name, r.archived_at,
      (rm.user_id IS NOT NULL) AS member, rm.role AS room_role, (SELECT min(id) FROM rt_boards b WHERE b.room_id = r.id) AS board_id
    FROM rt_rooms r LEFT JOIN rt_room_members rm ON rm.room_id = r.id AND rm.user_id = ? WHERE r.id = ?`, person.id, roomId).toArray()[0]
  if (!row || !canSeeRoom(person.role, row.member === 1)) return roomNotFound
  return {
    id: row.id, kind: row.kind, name: row.name, archived: row.archived_at !== null, member: row.member === 1, boardId: row.board_id,
    role: effectiveRole(person.role, isOverrideRole(row.room_role) ? row.room_role : null),
  }
}

/** A room whose content `person` may change: visible and not archived. */
export function writableRoom(sql: SqlStorage, person: Person, roomId: number): RoomScope | Failure {
  const room = roomScope(sql, person, roomId)
  if (isFailure(room)) return room
  return room.archived ? archivedRoom : room
}


/** The override of `userId` on an item, if any. */
export const itemOverride = (sql: SqlStorage, type: AccessItem, id: number, userId: number): OverrideRole | null => {
  const role = sql.exec<{ role: string }>('SELECT role FROM rt_item_access WHERE item_type = ? AND item_id = ? AND user_id = ?', type, id, userId).toArray()[0]?.role
  return isOverrideRole(role) ? role : null
}

/**
 * The room as seen from one item: `role` becomes my role on the item when it has an override for me (never for Super
 * User and Administrator). Item scopes use it, so every check on the item (edit, move, others' comments) follows it.
 */
export function itemRoom(sql: SqlStorage, person: Person, room: RoomScope, type: AccessItem, id: number): RoomScope {
  if (isCompanyAdmin(person.role)) return room
  const role = itemOverride(sql, type, id, person.id)
  return role ? { ...room, role } : room
}

export type CardRow = {
  id: number; room_id: number; board_id: number; list_id: number; name: string; secret: number; created_by: number | null
  archived_at: number | null; complete_type: string; start_at: number | null; due_at: number | null; cover_file_id: number | null; updated_at: number
}

export type CardScope = {
  card: CardRow
  room: RoomScope
  /** I am a member (assignee) of the card. */
  onCard: boolean
  /** I created the card. */
  own: boolean
  /** Edit fields, checklists, attachments; archive. Members of a card count as owners of it. */
  canEdit: boolean
  /** Move between lists of the board. */
  canMove: boolean
}

/** Whether `userId` is a member of card `cardId`. */
export const isCardMember = (sql: SqlStorage, cardId: number, userId: number) =>
  sql.exec('SELECT 1 FROM rt_card_members WHERE card_id = ? AND user_id = ?', cardId, userId).toArray().length > 0

/** The card as `person` sees it (secret cards only for their members and Pengelolaan), or 404. */
export function cardScope(sql: SqlStorage, person: Person, cardId: number): CardScope | Failure {
  const card = sql.exec<CardRow>(`SELECT id, room_id, board_id, list_id, name, secret, created_by, archived_at, complete_type, start_at, due_at, cover_file_id, updated_at
    FROM rt_cards WHERE id = ?`, cardId).toArray()[0]
  if (!card) return cardNotFound
  const visible = roomScope(sql, person, card.room_id)
  if (isFailure(visible)) return cardNotFound
  const room = itemRoom(sql, person, visible, 'card', card.id)
  const onCard = isCardMember(sql, card.id, person.id)
  if (!canSeeItem(person.role, true, { secret: card.secret === 1, member: onCard })) return cardNotFound
  const own = card.created_by === person.id
  return {
    card, room, onCard, own,
    canEdit: can(room.role, 'item.edit', { own: own || onCard }),
    canMove: can(room.role, 'card.move', { onCard: onCard || own }),
  }
}

/** Tells the sockets of the card's room (only those who see the card) that it changed. */
export const cardChanged = (sql: SqlStorage, scope: CardScope) =>
  changed(sql, { t: 'room', roomId: scope.room.id, what: 'cards', item: { type: 'card', id: scope.card.id } })

/** `cardScope` for a change: the room must not be archived. */
export function writableCard(sql: SqlStorage, person: Person, cardId: number): CardScope | Failure {
  const scope = cardScope(sql, person, cardId)
  if (isFailure(scope)) return scope
  return scope.room.archived ? archivedRoom : scope
}

/** SQL condition: card `alias` is visible to `person` given they see its room (bind `person.id` once). */
export const visibleCardSql = (person: Person, alias = 'c') => can(person.role, 'secret.seeAll')
  ? '1 = 1 AND ? > 0'
  : `(${alias}.secret = 0 OR EXISTS (SELECT 1 FROM rt_card_members vm WHERE vm.card_id = ${alias}.id AND vm.user_id = ?))`

/** The active company members among `ids` who belong to the room (or see every room). */
export function roomPeople(sql: SqlStorage, roomId: number, ids: number[]): number[] {
  if (!ids.length) return []
  const rows = sql.exec<{ id: number }>(`SELECT m.user_id AS id FROM rt_members m JOIN users ON users.id = m.user_id
    WHERE users.active = 1 AND m.user_id IN (${ids.map(() => '?').join(', ')})
      AND (m.role IN ('owner', 'admin') OR EXISTS (SELECT 1 FROM rt_room_members rm WHERE rm.room_id = ? AND rm.user_id = m.user_id))`, ...ids, roomId).toArray()
  return rows.map(row => row.id)
}
