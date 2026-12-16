// Rooms: HQ, teams, and projects; their members and room roles, settings, archive, and the owner's starter rooms.
// Runs inside the Durable Object.
import { can, canRemoveFromRoom, canSeeRoom, canSetRoomRole, effectiveRole, isCompanyAdmin, isOverrideRole, type CompanyRole, type OverrideRole } from './access'
import { logActivity } from './activity'
import { recordCreate, replayCreate } from './task-creates'
import { dropRoomItemAccess } from './item-access'
import { createRoomConversation, roomConversationId } from './chat'
import { notify } from './notifications'
import { createBoard, insertCard, setCardLabels, setCardMembers } from './boards'
import { FEATURES, type Failure, type Feature, type Ok, type Room, type RoomKind, type RoomSummary } from './contract'
import { WORK_STYLES, type RoomCard, type RoomChange, type RoomInput, type WorkStyle } from './contract-tasks'
import { personOf, type Person } from './person'
import { richFromText, plainText } from './richtext'
import { addDays, dayKey } from './app/format'
import { timeZoneOf } from './members'
import { atLocal } from './recurrence'
import { asPerson, forbidden, isFailure, roomScope, visibleCardSql, type Storage } from './scope'

type RoomRow = {
  id: number; kind: RoomKind; name: string; description: string; color: string; features: string; default_tab: Room['defaultTab']
  archived_at: number | null; member: number; room_role: string | null; created_at: number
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
  rt_rooms.default_tab, rt_rooms.archived_at, rt_rooms.created_at, (rm.user_id IS NOT NULL) AS member, rm.role AS room_role`

/** The rooms `person` can see, HQ first, then by kind and name. Archived rooms included (the list marks them). */
export function visibleRooms(sql: SqlStorage, person: Person): RoomSummary[] {
  return sql.exec<RoomRow>(`SELECT ${ROOM_COLUMNS} FROM rt_rooms
    LEFT JOIN rt_room_members rm ON rm.room_id = rt_rooms.id AND rm.user_id = ?
    ORDER BY rt_rooms.kind = 'hq' DESC, rt_rooms.kind, rt_rooms.sort, rt_rooms.name COLLATE NOCASE`, person.id).toArray()
    .filter(row => canSeeRoom(person.role, row.member === 1))
    .map(summaryOf)
}

const summaryOf = (row: RoomRow): RoomSummary =>
  ({ id: row.id, kind: row.kind, name: row.name, color: row.color, member: row.member === 1, archived: row.archived_at !== null, defaultTab: row.default_tab })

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
    myRole: effectiveRole(person.role, isOverrideRole(row.room_role) ? row.room_role : null),
    members: members.map(m => {
      const roomRole = isOverrideRole(m.room_role) ? m.room_role : null
      return { id: m.id, fullName: m.full_name, role: effectiveRole(m.role, roomRole), companyRole: m.role, roomRole }
    }),
    createdAt: row.created_at,
    conversationId: roomConversationId(sql, roomId),
  }
}

/** `getRoom` for the person signed in as `userId`. */
export function roomFor(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, userId: number, roomId: number): Room | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    return 'error' in person ? person : getRoom(storage.sql, person, roomId)
  })
}

// ---- Semua ruang ----

/** Every room I can see, with a few member names and open tasks, for /app/ruang. */
export function listRooms(storage: Storage, userId: number): RoomCard[] | Failure {
  return asPerson(storage, userId, person => {
    const rows = storage.sql.exec<RoomRow & { updated_at: number; member_count: number; open_cards: number }>(`SELECT ${ROOM_COLUMNS}, rt_rooms.updated_at,
        (SELECT count(*) FROM rt_room_members x JOIN users u ON u.id = x.user_id WHERE x.room_id = rt_rooms.id AND u.active = 1) AS member_count,
        (SELECT count(*) FROM rt_cards c JOIN rt_lists l ON l.id = c.list_id WHERE c.room_id = rt_rooms.id AND c.archived_at IS NULL
          AND l.archived_at IS NULL AND c.complete_type = 'todo' AND ${visibleCardSql(person)}) AS open_cards
      FROM rt_rooms LEFT JOIN rt_room_members rm ON rm.room_id = rt_rooms.id AND rm.user_id = ?
      ORDER BY rt_rooms.kind = 'hq' DESC, rt_rooms.name COLLATE NOCASE`, person.id, person.id).toArray()
      .filter(row => canSeeRoom(person.role, row.member === 1))
    return rows.map(row => ({
      id: row.id, kind: row.kind, name: row.name, description: row.description, color: row.color, member: row.member === 1, defaultTab: row.default_tab,
      archived: row.archived_at !== null, memberCount: row.member_count, openCards: row.open_cards, createdAt: row.created_at, updatedAt: row.updated_at,
      members: storage.sql.exec<{ id: number; full_name: string }>(`SELECT m.user_id AS id, m.full_name FROM rt_room_members x
        JOIN rt_members m ON m.user_id = x.user_id JOIN users u ON u.id = x.user_id WHERE x.room_id = ? AND u.active = 1
        ORDER BY x.added_at LIMIT 5`, row.id).toArray().map(m => ({ id: m.id, fullName: m.full_name })),
    }))
  })
}

// ---- Create and configure ----

const ALL_FEATURES: Feature[] = [...FEATURES]

/** Active company members among `ids`. */
function activePeople(sql: SqlStorage, ids: number[]): number[] {
  if (!ids.length) return []
  return sql.exec<{ id: number }>(`SELECT m.user_id AS id FROM rt_members m JOIN users ON users.id = m.user_id
    WHERE users.active = 1 AND m.user_id IN (${ids.map(() => '?').join(', ')})`, ...ids).toArray().map(row => row.id)
}

function insertRoom(sql: SqlStorage, person: Person, input: Omit<RoomInput, 'memberIds'>, at: number): number {
  const id = sql.exec<{ id: number }>(`INSERT INTO rt_rooms (kind, name, description, color, features, default_tab, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'tasks', ?, ?, ?) RETURNING id`, input.kind, input.name, input.description, input.color, JSON.stringify(ALL_FEATURES), person.id, at, at).one().id
  createBoard(sql, id, input.template, person.id, at)
  createRoomConversation(sql, id, at)
  joinRoom(sql, id, person.id, at)
  logActivity(sql, { roomId: id, actorId: person.id, action: 'room.create', targetType: 'room', targetId: id, summary: { name: input.name } }, at)
  return id
}

export function createRoom(storage: Storage, userId: number, input: RoomInput): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    if (!can(person.role, 'room.create')) return forbidden
    const replay = replayCreate(storage.sql, person.id, 'room.create', 'company', input.clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const room = roomScope(storage.sql, person, replay.id)
      return isFailure(room) ? room : { id: replay.id }
    }
    const at = Date.now()
    const id = insertRoom(storage.sql, person, input, at)
    recordCreate(storage.sql, person.id, 'room.create', 'company', input.clientId, 'room', { id })
    for (const memberId of activePeople(storage.sql, input.memberIds)) {
      if (memberId === person.id) continue
      joinRoom(storage.sql, id, memberId, at)
      logActivity(storage.sql, { roomId: id, actorId: person.id, action: 'room.member.add', targetType: 'room', targetId: id, summary: { userId: memberId } }, at)
    }
    notify(storage.sql, { kind: 'room', userIds: input.memberIds, actorId: person.id, targetType: 'room', targetId: id, roomId: id, link: `/app/ruang/${id}`, summary: { name: input.name } }, at)
    return { id }
  })
}

export function changeRoom(storage: Storage, userId: number, roomId: number, change: RoomChange): Ok | Failure {
  return asPerson(storage, userId, person => {
    const room = roomScope(storage.sql, person, roomId)
    if (isFailure(room)) return room
    if (!can(room.role, 'room.manage')) return forbidden
    if (room.archived && change.archived !== false) return { error: 'Ruang ini diarsipkan. Pulihkan dulu untuk mengubahnya.', status: 409 }
    if (room.kind === 'hq' && change.archived) return { error: 'HQ tidak bisa diarsipkan.', status: 409 }
    const sql = storage.sql
    const at = Date.now()
    const sets: string[] = []
    const values: (string | number | null)[] = []
    if (change.name !== undefined) { sets.push('name = ?'); values.push(change.name) }
    if (change.description !== undefined) { sets.push('description = ?'); values.push(change.description) }
    if (change.color !== undefined) { sets.push('color = ?'); values.push(change.color) }
    if (change.features !== undefined) { sets.push('features = ?'); values.push(JSON.stringify(change.features)) }
    if (change.defaultTab !== undefined) { sets.push('default_tab = ?'); values.push(change.defaultTab) }
    if (change.archived !== undefined) { sets.push('archived_at = ?'); values.push(change.archived ? at : null) }
    sql.exec(`UPDATE rt_rooms SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...values, at, roomId)
    // The default tab must stay a tab the room has.
    const saved = sql.exec<{ features: string; default_tab: string }>('SELECT features, default_tab FROM rt_rooms WHERE id = ?', roomId).one()
    const features = JSON.parse(saved.features) as Feature[]
    if (!features.includes(saved.default_tab as Feature)) {
      const fallback = (['summary', 'tasks', 'chat', 'posts'] as const).find(tab => features.includes(tab)) ?? 'summary'
      if (fallback === 'summary' && !features.includes('summary')) sql.exec('UPDATE rt_rooms SET features = ? WHERE id = ?', JSON.stringify(['summary', ...features]), roomId)
      sql.exec('UPDATE rt_rooms SET default_tab = ? WHERE id = ?', fallback, roomId)
    }
    const action = change.archived === true ? 'room.archive' : change.archived === false ? 'room.restore' : 'room.update'
    logActivity(sql, { roomId, actorId: person.id, action, targetType: 'room', targetId: roomId, summary: { name: change.name ?? room.name } }, at)
    return { success: true }
  })
}

// ---- Room members ----

type MemberRow = { user_id: number; company: CompanyRole; room_role: string | null }
const roomMemberRow = (sql: SqlStorage, roomId: number, userId: number) => sql.exec<MemberRow>(`SELECT rm.user_id, m.role AS company, rm.role AS room_role
  FROM rt_room_members rm JOIN rt_members m ON m.user_id = rm.user_id WHERE rm.room_id = ? AND rm.user_id = ?`, roomId, userId).toArray()[0]

const notInRoom: Failure = { error: 'Orang ini bukan anggota ruang.', status: 404 }

/** Adds people to a room, with an optional room role for all of them. */
export function addRoomMembers(storage: Storage, userId: number, roomId: number, userIds: number[], role: OverrideRole | null): { added: number } | Failure {
  return asPerson(storage, userId, person => {
    const room = roomScope(storage.sql, person, roomId)
    if (isFailure(room)) return room
    if (room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (!can(room.role, 'room.members')) return forbidden
    const actor = { id: person.id, role: room.role }
    const at = Date.now()
    let added = 0
    for (const id of activePeople(storage.sql, userIds)) {
      if (roomMemberRow(storage.sql, roomId, id)) continue
      const company = storage.sql.exec<{ role: CompanyRole }>('SELECT role FROM rt_members WHERE user_id = ?', id).one().role
      // A role is given only where the actor may give it; otherwise the person joins with their company role.
      const given = role && canSetRoomRole(actor, { id, company, current: company }, role) ? role : null
      storage.sql.exec('INSERT INTO rt_room_members (room_id, user_id, role, added_at) VALUES (?, ?, ?, ?)', roomId, id, given, at)
      logActivity(storage.sql, { roomId, actorId: person.id, action: 'room.member.add', targetType: 'room', targetId: roomId, summary: { userId: id } }, at)
      notify(storage.sql, { kind: 'room', userIds: [id], actorId: person.id, targetType: 'room', targetId: roomId, roomId, link: `/app/ruang/${roomId}`, summary: { name: room.name } }, at)
      added++
    }
    return { added }
  })
}

export function changeRoomMember(storage: Storage, userId: number, roomId: number, targetId: number, role: OverrideRole | null): Ok | Failure {
  return asPerson(storage, userId, person => {
    const room = roomScope(storage.sql, person, roomId)
    if (isFailure(room)) return room
    if (room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    const target = roomMemberRow(storage.sql, roomId, targetId)
    if (!target) return notInRoom
    const current = effectiveRole(target.company, isOverrideRole(target.room_role) ? target.room_role : null)
    if (!canSetRoomRole({ id: person.id, role: room.role }, { id: targetId, company: target.company, current }, role)) {
      return isCompanyAdmin(target.company)
        ? { error: 'Peran Super User dan Administrator berlaku di semua ruang.', status: 409 }
        : forbidden
    }
    const at = Date.now()
    storage.sql.exec('UPDATE rt_room_members SET role = ? WHERE room_id = ? AND user_id = ?', role, roomId, targetId)
    logActivity(storage.sql, { roomId, actorId: person.id, action: 'room.member.role', targetType: 'room', targetId: roomId, summary: { userId: targetId, role } }, at)
    return { success: true }
  })
}

export function removeRoomMember(storage: Storage, userId: number, roomId: number, targetId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const room = roomScope(storage.sql, person, roomId)
    if (isFailure(room)) return room
    if (room.kind === 'hq') return { error: 'Semua orang selalu ada di HQ.', status: 409 }
    const target = roomMemberRow(storage.sql, roomId, targetId)
    if (!target) return notInRoom
    const current = effectiveRole(target.company, isOverrideRole(target.room_role) ? target.room_role : null)
    if (!canRemoveFromRoom({ id: person.id, role: room.role }, { id: targetId, current })) return forbidden
    const at = Date.now()
    storage.sql.exec('DELETE FROM rt_room_members WHERE room_id = ? AND user_id = ?', roomId, targetId)
    dropRoomItemAccess(storage.sql, roomId, targetId)
    logActivity(storage.sql, { roomId, actorId: person.id, action: targetId === person.id ? 'room.member.leave' : 'room.member.remove', targetType: 'room', targetId: roomId, summary: { userId: targetId } }, at)
    return { success: true }
  })
}

// ---- Owner setup: "Tim kamu kerja seperti apa?" ----


/**
 * Makes one room per chosen work style (skipping a name that exists) with the owner in it, and two example cards
 * marked "Contoh" in the first new room, due in the coming days.
 */
export function applyWorkStyles(storage: Storage, userId: number, styles: WorkStyle[]): { roomIds: number[] } | Failure {
  return asPerson(storage, userId, person => {
    if (!can(person.role, 'company.settings')) return forbidden
    const sql = storage.sql
    const at = Date.now()
    const roomIds: number[] = []
    for (const style of styles) {
      const choice = WORK_STYLES[style]
      if (sql.exec('SELECT 1 FROM rt_rooms WHERE name = ? COLLATE NOCASE', choice.room).toArray().length) continue
      roomIds.push(insertRoom(sql, person, { name: choice.room, kind: choice.kind, description: choice.label, color: 'green', template: choice.template }, at))
    }
    const first = roomIds[0]
    if (first !== undefined) {
      const board = sql.exec<{ id: number }>('SELECT id FROM rt_boards WHERE room_id = ?', first).one().id
      const list = sql.exec<{ id: number }>("SELECT id FROM rt_lists WHERE board_id = ? AND complete_type = 'todo' ORDER BY position LIMIT 1", board).toArray()[0]
      if (list) {
        // Due at the end of a working day (17.00 company time), not at the minute the room was made.
        const timeZone = timeZoneOf(sql)
        const label = sql.exec<{ id: number }>("INSERT INTO rt_labels (board_id, name, color, created_by, created_at) VALUES (?, 'Contoh', 'yellow', ?, ?) RETURNING id", board, person.id, at).one().id
        const examples = [
          ['Kenalkan Ruang Tim ke tim', 'Bagikan tautan undangan di grup WhatsApp, lalu minta semua orang menekan 👍 di pengumuman pertama.', 2],
          ['Pindahkan tugas ini ke Selesai', 'Buka tugas ini dan ganti statusnya dari menu di kanan atas. Tidak perlu seret-lepas di ponsel.', 4],
        ] as const
        for (const [name, text, days] of examples) {
          const description = richFromText(text)
          const id = insertCard(sql, {
            roomId: first, boardId: board, listId: list.id, listType: 'todo', name, index: null, createdBy: person.id,
            dueAt: atLocal(addDays(dayKey(at, timeZone), days), '17:00', timeZone), description: JSON.stringify(description), descriptionText: plainText(description),
          }, at)
          setCardMembers(sql, id, [person.id], person.id, at)
          setCardLabels(sql, id, board, [label])
        }
      }
    }
    return { roomIds }
  })
}
