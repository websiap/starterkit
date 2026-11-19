// Item overrides (SPEC "Item overrides"): one person's role on one card, post, event, check-in, or doc. They change
// what the person may do with the item, never what they see; item scopes apply them (scope.ts `itemRoom`). Runs inside
// the Durable Object.
import { OVERRIDE_ROLES, canSetItemRole, effectiveRole, isCompanyAdmin, isOverrideRole, type CompanyRole, type OverrideRole } from './access'
import { logActivity } from './activity'
import type { Failure, Ok } from './contract'
import type { ItemAccess } from './contract-access'
import type { Person } from './person'
import type { AccessItem } from './contract-access'
import { asPerson, forbidden, isFailure, type Storage } from './scope'
import { personSees, targetScope } from './targets'

const notInRoom: Failure = { error: 'Orang ini bukan anggota ruang.', status: 404 }

type MemberRow = { id: number; full_name: string; company: CompanyRole; room_role: string | null; item_role: string | null }

/** The members of the item's room who see it, with their roles on it. */
function membersOf(sql: SqlStorage, roomId: number, type: AccessItem, id: number): MemberRow[] {
  return sql.exec<MemberRow>(`SELECT m.user_id AS id, m.full_name, m.role AS company, rm.role AS room_role, ia.role AS item_role
    FROM rt_room_members rm JOIN rt_members m ON m.user_id = rm.user_id JOIN users u ON u.id = m.user_id AND u.active = 1
    LEFT JOIN rt_item_access ia ON ia.item_type = ? AND ia.item_id = ? AND ia.user_id = rm.user_id
    WHERE rm.room_id = ? ORDER BY m.full_name COLLATE NOCASE`, type, id, roomId).toArray()
    .filter(row => personSees(sql, { id: row.id, role: row.company, fullName: row.full_name }, type, id))
}

const roomRoleOf = (row: MemberRow) => effectiveRole(row.company, isOverrideRole(row.room_role) ? row.room_role : null)
const itemRoleOf = (row: MemberRow) => effectiveRole(row.company, isOverrideRole(row.room_role) ? row.room_role : null, isOverrideRole(row.item_role) ? row.item_role : null)

/** The overrides `actor` may set on `row` (null: follow the room role). */
function choicesFor(actor: { id: number; role: CompanyRole }, row: MemberRow): (OverrideRole | null)[] {
  const target = { id: row.id, company: row.company, roomRole: roomRoleOf(row), current: itemRoleOf(row) }
  return [null, ...OVERRIDE_ROLES].filter(next => canSetItemRole(actor, target, next))
}

/** The item as `person` sees it, with their role on it; anything else answers 404. */
function accessScope(sql: SqlStorage, person: Person, type: AccessItem, id: number) {
  const scope = targetScope(sql, person, type, id)
  if (isFailure(scope)) return scope
  return scope.room ? { ...scope, room: scope.room } : { error: 'Tidak ditemukan.', status: 404 } as Failure
}

export function itemAccess(storage: Storage, userId: number, type: AccessItem, id: number): ItemAccess | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = accessScope(sql, person, type, id)
    if (isFailure(scope)) return scope
    const actor = { id: person.id, role: scope.room.role }
    const writable = !scope.room.archived
    return {
      name: scope.name, roomName: scope.room.name, myRole: scope.room.role,
      people: membersOf(sql, scope.room.id, type, id).map(row => ({
        id: row.id, fullName: row.full_name, companyRole: row.company, roomRole: roomRoleOf(row),
        override: isCompanyAdmin(row.company) || !isOverrideRole(row.item_role) ? null : row.item_role, role: itemRoleOf(row),
        choices: writable ? choicesFor(actor, row) : [],
      })),
    }
  })
}

/** Sets (or with null removes) `targetId`'s role on the item. */
export function setItemAccess(storage: Storage, userId: number, type: AccessItem, id: number, targetId: number, role: OverrideRole | null): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = accessScope(sql, person, type, id)
    if (isFailure(scope)) return scope
    if (scope.room.archived) return { error: 'Ruang ini diarsipkan. Pulihkan dulu untuk mengubah isinya.', status: 409 }
    const row = membersOf(sql, scope.room.id, type, id).find(member => member.id === targetId)
    if (!row) return notInRoom
    if (!choicesFor({ id: person.id, role: scope.room.role }, row).includes(role)) return forbidden
    const current = isOverrideRole(row.item_role) ? row.item_role : null
    if (current === role) return { success: true }
    if (role === null) sql.exec('DELETE FROM rt_item_access WHERE item_type = ? AND item_id = ? AND user_id = ?', type, id, targetId)
    else {
      sql.exec(`INSERT INTO rt_item_access (item_type, item_id, user_id, role, set_by, set_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (item_type, item_id, user_id) DO UPDATE SET role = excluded.role, set_by = excluded.set_by, set_at = excluded.set_at`, type, id, targetId, role, person.id, Date.now())
    }
    logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: `${type}.access`, targetType: type, targetId: id, summary: { name: scope.name, userId: targetId, role } })
    return { success: true }
  })
}

/** Someone left room `roomId`: their overrides on its items go. */
export function dropRoomItemAccess(sql: SqlStorage, roomId: number, userId: number) {
  sql.exec(`DELETE FROM rt_item_access WHERE user_id = ?1 AND (
      (item_type = 'card' AND item_id IN (SELECT id FROM rt_cards WHERE room_id = ?2))
      OR (item_type = 'post' AND item_id IN (SELECT id FROM rt_posts WHERE room_id = ?2))
      OR (item_type = 'event' AND item_id IN (SELECT id FROM rt_events WHERE room_id = ?2))
      OR (item_type = 'checkin' AND item_id IN (SELECT id FROM rt_checkins WHERE room_id = ?2))
      OR (item_type = 'doc' AND item_id IN (SELECT id FROM rt_docs WHERE room_id = ?2)))`, userId, roomId)
}

/** A card moved to room `roomId`: overrides of people not in it go. */
export function keepCardAccessIn(sql: SqlStorage, cardId: number, roomId: number) {
  sql.exec(`DELETE FROM rt_item_access WHERE item_type = 'card' AND item_id = ?
    AND user_id NOT IN (SELECT user_id FROM rt_room_members WHERE room_id = ?)`, cardId, roomId)
}
