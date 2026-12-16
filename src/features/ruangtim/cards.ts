// Cards: create, read, change, move (within the board and to another room), copy, and "Dilihat oleh". Runs inside the
// Durable Object; checks and writes share one transaction.
import { can } from './access'
import { createIdSql, recordCreate, replayCreate } from './task-creates'
import { logActivity } from './activity'
import { keepCardAccessIn } from './item-access'
import { CARD_SUMMARY_COLUMNS, cardSummaryOf, insertCard, listRow, positionIn, setCardLabels, setCardMembers } from './boards'
import { cheersFor } from './cheers'
import type { Failure, Ok } from './contract'
import { TASK_LIMITS, fileKey, type CardChange, type CardCopy, type CardDetail, type CardInput, type CardMove, type Checklist, type ChecklistItem, type ListType, type MovePreview, type WorkloadUnit } from './contract-tasks'
import { filesFor } from './files'
import { recurrenceOf } from './recurring'
import { notify } from './notifications'
import { cardLink } from './targets'
import type { Person } from './person'
import type { RichDoc } from './richtext'
import { asPerson, cardChanged, cardScope, forbidden, isCardMember, isFailure, roomPeople, writableCard, writableRoom, type CardScope, type Storage } from './scope'

const listNotFound: Failure = { error: 'List tidak ditemukan.', status: 404 }

/** Bit flags of `reminders_sent` (reminders.ts sends them; a date change clears its group). 16: overdue. */
const START_REMINDERS = 1 | 2
const DUE_REMINDERS = 4 | 8 | 16

/** The active list `listId` in a room `person` may add cards to, or why not. */
function targetList(sql: SqlStorage, person: Person, listId: number) {
  const list = listRow(sql, listId)
  if (!list || list.archived_at !== null) return listNotFound
  const room = writableRoom(sql, person, list.room_id)
  if (isFailure(room)) return room.status === 404 ? listNotFound : room
  if (!can(room.role, 'item.create')) return forbidden
  return { list, room }
}

export function createCard(storage: Storage, userId: number, input: CardInput): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const target = targetList(storage.sql, person, input.listId)
    if (isFailure(target)) return target
    const { list, room } = target
    const sql = storage.sql
    const replay = replayCreate(sql, person.id, 'card.create', String(list.id), input.clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const result = cardScope(sql, person, replay.id)
      return isFailure(result) ? result : { id: replay.id }
    }
    const names = input.labelNames ?? []
    const labelIds = names.length ? [...input.labelIds] : input.labelIds
    const missing = names.filter(name => {
      const existing = sql.exec<{ id: number }>('SELECT id FROM rt_labels WHERE board_id = ? AND name = ?', list.board_id, name).toArray()[0]
      if (existing) labelIds.push(existing.id)
      return !existing
    })
    if (missing.length) {
      const count = sql.exec<{ n: number }>('SELECT count(*) AS n FROM rt_labels WHERE board_id = ?', list.board_id).one().n
      if (count + missing.length > TASK_LIMITS.labelsPerBoard) return { error: `Paling banyak ${TASK_LIMITS.labelsPerBoard} label per ruang.`, status: 409 }
    }
    const at = Date.now()
    for (const name of missing) {
      const label = sql.exec<{ id: number }>("INSERT INTO rt_labels (board_id, name, color, created_by, created_at) VALUES (?, ?, 'gray', ?, ?) RETURNING id", list.board_id, name, person.id, at).one()
      labelIds.push(label.id)
      logActivity(sql, { roomId: room.id, actorId: person.id, action: 'label.create', targetType: 'label', targetId: label.id, summary: { name } }, at)
    }
    const id = insertCard(storage.sql, {
      roomId: room.id, boardId: list.board_id, listId: list.id, listType: list.complete_type, name: input.name, index: input.index, createdBy: person.id, dueAt: input.dueAt,
    }, at)
    const members = roomPeople(storage.sql, room.id, input.memberIds)
    setCardMembers(storage.sql, id, members, person.id, at)
    setCardLabels(storage.sql, id, list.board_id, labelIds)
    recordCreate(sql, person.id, 'card.create', String(list.id), input.clientId, 'card', { id })
    logActivity(storage.sql, { roomId: room.id, actorId: person.id, action: 'card.create', targetType: 'card', targetId: id, summary: { name: input.name, list: list.name } }, at)
    notify(storage.sql, { kind: 'assigned', userIds: members, actorId: person.id, targetType: 'card', targetId: id, roomId: room.id, link: cardLink(room.id, id), summary: { name: input.name } }, at)
    return { id }
  })
}

// ---- Read ----

/** The repeating card a generated card came from, when I can see it. */
function repeatSource(sql: SqlStorage, person: Person, cardId: number): { id: number; name: string } | null {
  const row = sql.exec<{ card_id: number }>('SELECT r.card_id FROM rt_cards c JOIN rt_recurrences r ON r.id = c.recurrence_id WHERE c.id = ?', cardId).toArray()[0]
  if (!row) return null
  const scope = cardScope(sql, person, row.card_id)
  return isFailure(scope) ? null : { id: row.card_id, name: scope.card.name }
}

type DetailRow = {
  description: string | null; workload_value: number | null; workload_unit: WorkloadUnit | null; created_at: number; updated_at: number
  list_name: string; room_name: string; creator: string | null
}

export function cardDetail(storage: Storage, userId: number, cardId: number): CardDetail | Failure {
  return asPerson(storage, userId, person => {
    const scope = cardScope(storage.sql, person, cardId)
    if (isFailure(scope)) return scope
    const sql = storage.sql
    const summary = cardSummaryOf(sql.exec<Parameters<typeof cardSummaryOf>[0]>(`SELECT ${CARD_SUMMARY_COLUMNS}, ${createIdSql('card', 'c', person.id)} FROM rt_cards c WHERE c.id = ?`, cardId).one())
    const row = sql.exec<DetailRow>(`SELECT c.description, c.workload_value, c.workload_unit, c.created_at, c.updated_at, l.name AS list_name, r.name AS room_name,
        m.full_name AS creator FROM rt_cards c JOIN rt_lists l ON l.id = c.list_id JOIN rt_rooms r ON r.id = c.room_id
        LEFT JOIN rt_members m ON m.user_id = c.created_by WHERE c.id = ?`, cardId).one()
    return {
      ...summary,
      roomName: row.room_name,
      boardId: scope.card.board_id,
      listName: row.list_name,
      description: row.description ? JSON.parse(row.description) as RichDoc : null,
      workload: row.workload_value !== null && row.workload_unit ? { value: row.workload_value, unit: row.workload_unit } : null,
      createdByName: scope.card.created_by === null ? null : row.creator ?? 'Mantan anggota',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      archived: scope.card.archived_at !== null,
      checklists: checklistsOf(sql, cardId, person.id),
      files: filesFor(sql, 'card', [cardId], person.id).get(cardId) ?? [],
      cheers: cheersFor(sql, 'card', [cardId], person.id).get(cardId) ?? [],
      seenBy: sql.exec<{ id: number; full_name: string; seen_at: number }>(`SELECT s.user_id AS id, m.full_name, s.seen_at FROM rt_seen s
        JOIN rt_members m ON m.user_id = s.user_id WHERE s.target_type = 'card' AND s.target_id = ? ORDER BY s.seen_at`, cardId).toArray()
        .map(seen => ({ id: seen.id, fullName: seen.full_name, at: seen.seen_at })),
      recurrence: recurrenceOf(sql, cardId),
      repeatOf: repeatSource(sql, person, cardId),
      allowed: { edit: scope.canEdit && !scope.room.archived, move: scope.canMove && !scope.room.archived, comment: !scope.room.archived },
    }
  })
}

function checklistsOf(sql: SqlStorage, cardId: number, viewerId: number): Checklist[] {
  const lists = sql.exec<{ id: number; name: string; position: number; items_total: number; items_completed: number; client_id: string | null }>(
    `SELECT l.id, l.name, l.position, l.items_total, l.items_completed, ${createIdSql('checklist', 'l', viewerId)} FROM rt_checklists l WHERE l.card_id = ? ORDER BY l.position, l.id`, cardId).toArray()
  const items = sql.exec<{ id: number; checklist_id: number; name: string; completed: number; start_at: number | null; due_at: number | null; position: number; members: string | null; client_id: string | null }>(
    `SELECT i.id, i.checklist_id, i.name, i.completed, i.start_at, i.due_at, i.position, ${createIdSql('item', 'i', viewerId)},
      (SELECT group_concat(user_id) FROM rt_checklist_item_members WHERE item_id = i.id) AS members
    FROM rt_checklist_items i WHERE i.card_id = ? ORDER BY i.position, i.id`, cardId).toArray()
  const files = filesFor(sql, 'checklist_item', items.map(item => item.id), viewerId)
  return lists.map(list => ({
    id: list.id, name: list.name, position: list.position, total: list.items_total, completed: list.items_completed,
    ...(list.client_id ? { clientId: list.client_id } : {}),
    items: items.filter(item => item.checklist_id === list.id).map((item): ChecklistItem => ({
      id: item.id, checklistId: item.checklist_id, name: item.name, completed: item.completed === 1, startAt: item.start_at, dueAt: item.due_at,
      position: item.position, members: item.members ? item.members.split(',').map(Number) : [], files: files.get(item.id) ?? [],
      ...(item.client_id ? { clientId: item.client_id } : {}),
    })),
  }))
}

/** Records that I opened the card ("Dilihat oleh"); once per person. */
export function markCardSeen(storage: Storage, userId: number, cardId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const scope = cardScope(storage.sql, person, cardId)
    if (isFailure(scope)) return scope
    storage.sql.exec("INSERT OR IGNORE INTO rt_seen (target_type, target_id, user_id, seen_at) VALUES ('card', ?, ?, ?)", cardId, person.id, Date.now())
    return { success: true }
  })
}

// ---- Change ----

const changedSince: Failure = { error: 'Tugas sudah berubah. Perubahan terbaru tetap disimpan.', status: 409 }

export function changeCard(storage: Storage, userId: number, cardId: number, change: CardChange): (Ok & { updatedAt: number }) | Failure {
  return asPerson(storage, userId, person => {
    const scope = writableCard(storage.sql, person, cardId)
    if (isFailure(scope)) return scope
    if (!scope.canEdit) return forbidden
    const { card, room } = scope
    const sql = storage.sql

    // Every check before the first write: a returned error does not roll the transaction back.
    if (change.ifUpdatedAt !== undefined && change.ifUpdatedAt !== card.updated_at) return changedSince
    const startAt = change.startAt === undefined ? card.start_at : change.startAt
    const dueAt = change.dueAt === undefined ? card.due_at : change.dueAt
    if (startAt && dueAt && startAt > dueAt) return { error: 'Tanggal mulai harus sebelum tenggat.', status: 400 }
    const members = change.memberIds === undefined ? null : roomPeople(sql, room.id, change.memberIds)
    const secret = change.secret ?? card.secret === 1
    const staysOnCard = members ? members.includes(person.id) : isCardMember(sql, cardId, person.id)
    if (secret && !staysOnCard && !can(person.role, 'secret.seeAll')) {
      return { error: change.secret ? 'Tambahkan dirimu sebagai anggota tugas sebelum merahasiakannya.' : 'Tugas rahasia: kamu akan kehilangan akses jika keluar dari anggotanya.', status: 409 }
    }
    if (change.cover) {
      const ok = sql.exec("SELECT 1 FROM rt_files WHERE id = ? AND target_type = 'card' AND target_id = ? AND kind = 'image' AND deleted_at IS NULL", change.cover, cardId).toArray().length
      if (!ok) return { error: 'Sampul harus gambar yang dilampirkan di tugas ini.', status: 400 }
    }
    const restoring = change.archived === false && card.archived_at !== null
    if (restoring && listRow(sql, card.list_id)?.archived_at !== null) return { error: 'List tugas ini diarsipkan. Pulihkan list-nya dulu.', status: 409 }

    const at = Math.max(Date.now(), card.updated_at + 1)
    const log = (action: string, summary: Record<string, string | number | null> = {}) =>
      logActivity(sql, { roomId: room.id, actorId: person.id, action, targetType: 'card', targetId: cardId, summary: { name: change.name ?? card.name, ...summary } }, at)
    const tell = (kind: 'assigned' | 'mention', userIds: number[]) =>
      notify(sql, { kind, userIds, actorId: person.id, targetType: 'card', targetId: cardId, roomId: room.id, link: cardLink(room.id, cardId), summary: { name: change.name ?? card.name } }, at)
    if (members) {
      const before = new Set(sql.exec<{ user_id: number }>('SELECT user_id FROM rt_card_members WHERE card_id = ?', cardId).toArray().map(row => row.user_id))
      setCardMembers(sql, cardId, members, person.id, at)
      log('card.members', { count: members.length })
      tell('assigned', members.filter(id => !before.has(id)))
    }
    if (change.secret !== undefined && change.secret !== (card.secret === 1)) {
      sql.exec('UPDATE rt_cards SET secret = ? WHERE id = ?', change.secret ? 1 : 0, cardId)
      log(change.secret ? 'card.secret' : 'card.public')
    }
    if (change.name !== undefined && change.name !== card.name) {
      sql.exec('UPDATE rt_cards SET name = ? WHERE id = ?', change.name, cardId)
      log('card.rename', { from: card.name })
    }
    if (change.description !== undefined) {
      const { doc, text, mentions } = change.description
      sql.exec('UPDATE rt_cards SET description = ?, description_text = ? WHERE id = ?', doc ? JSON.stringify(doc) : null, text, cardId)
      const before = new Set(sql.exec<{ user_id: number }>("SELECT user_id FROM rt_mentions WHERE source_type = 'card' AND source_id = ?", cardId).toArray().map(row => row.user_id))
      sql.exec("DELETE FROM rt_mentions WHERE source_type = 'card' AND source_id = ?", cardId)
      const mentioned = roomPeople(sql, room.id, mentions)
      for (const id of mentioned) sql.exec("INSERT OR IGNORE INTO rt_mentions (source_type, source_id, user_id) VALUES ('card', ?, ?)", cardId, id)
      log('card.description')
      tell('mention', mentioned.filter(id => !before.has(id)))
    }
    if (change.startAt !== undefined && change.startAt !== card.start_at) {
      sql.exec(`UPDATE rt_cards SET start_at = ?, reminders_sent = reminders_sent & ${~START_REMINDERS} WHERE id = ?`, change.startAt, cardId)
      log('card.start', { at: change.startAt })
    }
    if (change.dueAt !== undefined && change.dueAt !== card.due_at) {
      sql.exec(`UPDATE rt_cards SET due_at = ?, reminders_sent = reminders_sent & ${~DUE_REMINDERS} WHERE id = ?`, change.dueAt, cardId)
      log('card.due', { at: change.dueAt })
    }
    if (change.workload !== undefined) {
      sql.exec('UPDATE rt_cards SET workload_value = ?, workload_unit = ? WHERE id = ?', change.workload?.value ?? null, change.workload?.unit ?? null, cardId)
    }
    if (change.cover !== undefined) sql.exec('UPDATE rt_cards SET cover_file_id = ? WHERE id = ?', change.cover, cardId)
    if (change.labelIds !== undefined) {
      setCardLabels(sql, cardId, card.board_id, change.labelIds)
      log('card.labels')
    }
    if (change.archived === true && card.archived_at === null) {
      sql.exec('UPDATE rt_cards SET archived_at = ? WHERE id = ?', at, cardId)
      log('card.archive')
    } else if (restoring) {
      sql.exec('UPDATE rt_cards SET archived_at = NULL, position = ? WHERE id = ?', positionIn(sql, 'rt_cards', card.list_id, cardId, null), cardId)
      log('card.restore')
    }
    sql.exec('UPDATE rt_cards SET updated_at = ? WHERE id = ?', at, cardId)
    cardChanged(sql, scope)
    return { success: true, updatedAt: at }
  })
}

// ---- Move ----

/** Puts a card in `listId` at `index`, copying the list's type; records the move when the list changes. */
function placeCard(sql: SqlStorage, scope: CardScope, list: { id: number; complete_type: string }, index: number | null, by: number, at: number) {
  const position = positionIn(sql, 'rt_cards', list.id, scope.card.id, index)
  if (list.id === scope.card.list_id) {
    sql.exec('UPDATE rt_cards SET position = ?, updated_at = ? WHERE id = ?', position, at, scope.card.id)
    return
  }
  const sameType = list.complete_type === scope.card.complete_type
  sql.exec(`UPDATE rt_cards SET list_id = ?, position = ?, complete_type = ?, complete_set_at = ${sameType ? 'complete_set_at' : '?'}, moved_at = ?, updated_at = ? WHERE id = ?`,
    ...[list.id, position, list.complete_type, ...(sameType ? [] : [list.complete_type === 'todo' ? null : at]), at, at, scope.card.id])
  sql.exec('INSERT INTO rt_card_moves (card_id, from_list_id, to_list_id, by, at) VALUES (?, ?, ?, ?, ?)', scope.card.id, scope.card.list_id, list.id, by, at)
}

/** What a move to another room keeps and drops. */
function crossRoomPlan(sql: SqlStorage, cardId: number, targetRoomId: number, targetBoardId: number) {
  const labels = sql.exec<{ name: string; target: number | null }>(`SELECT l.name, (SELECT t.id FROM rt_labels t WHERE t.board_id = ? AND t.name = l.name) AS target
    FROM rt_card_labels cl JOIN rt_labels l ON l.id = cl.label_id WHERE cl.card_id = ?`, targetBoardId, cardId).toArray()
  const members = sql.exec<{ id: number; full_name: string }>(`SELECT cm.user_id AS id, m.full_name FROM rt_card_members cm JOIN rt_members m ON m.user_id = cm.user_id
    WHERE cm.card_id = ?`, cardId).toArray()
  const kept = new Set(roomPeople(sql, targetRoomId, members.map(member => member.id)))
  return {
    keepLabels: labels.filter(label => label.target !== null).map(label => label.target as number),
    droppedLabels: labels.filter(label => label.target === null).map(label => label.name),
    keepMembers: [...kept],
    droppedMembers: members.filter(member => !kept.has(member.id)).map(member => member.full_name),
  }
}

/** Checks a move of `cardId` to `listId`; for another room, the card's edit right and the target room's create right. */
function moveCheck(sql: SqlStorage, person: Person, cardId: number, listId: number) {
  const scope = writableCard(sql, person, cardId)
  if (isFailure(scope)) return scope
  const list = listRow(sql, listId)
  if (!list || list.archived_at !== null) return listNotFound
  const crossRoom = list.room_id !== scope.room.id
  if (!crossRoom) return scope.canMove ? { scope, list, crossRoom } : forbidden
  if (!scope.canEdit) return forbidden
  const target = targetList(sql, person, listId)
  if (isFailure(target)) return target
  return { scope, list, crossRoom }
}

export function previewMove(storage: Storage, userId: number, cardId: number, listId: number): MovePreview | Failure {
  return asPerson(storage, userId, person => {
    const check = moveCheck(storage.sql, person, cardId, listId)
    if (isFailure(check)) return check
    if (!check.crossRoom) return { droppedLabels: [], droppedMembers: [] }
    const plan = crossRoomPlan(storage.sql, cardId, check.list.room_id, check.list.board_id)
    return { droppedLabels: plan.droppedLabels, droppedMembers: plan.droppedMembers }
  })
}

/** Moves a card; returns where it was (for "Urungkan"). */
export function moveCard(storage: Storage, userId: number, cardId: number, move: CardMove): { fromListId: number; fromIndex: number; updatedAt: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const check = moveCheck(sql, person, cardId, move.listId)
    if (isFailure(check)) return check
    const { scope, list, crossRoom } = check
    if (move.roomId !== undefined && (crossRoom || move.roomId !== scope.room.id)) return changedSince
    if (move.ifUpdatedAt !== undefined && move.ifUpdatedAt !== scope.card.updated_at) return changedSince
    if (scope.card.archived_at !== null) return { error: 'Pulihkan tugas ini dulu sebelum memindahkannya.', status: 409 }
    const position = sql.exec<{ position: number }>('SELECT position FROM rt_cards WHERE id = ?', cardId).one().position
    const fromIndex = sql.exec<{ n: number }>('SELECT count(*) AS n FROM rt_cards WHERE list_id = ? AND archived_at IS NULL AND (position < ? OR (position = ? AND id < ?))',
      scope.card.list_id, position, position, cardId).one().n
    const at = Math.max(Date.now(), scope.card.updated_at + 1)
    const from = listRow(sql, scope.card.list_id)
    if (crossRoom) {
      const plan = crossRoomPlan(sql, cardId, list.room_id, list.board_id)
      sql.exec('UPDATE rt_cards SET room_id = ?, board_id = ? WHERE id = ?', list.room_id, list.board_id, cardId)
      setCardLabels(sql, cardId, list.board_id, plan.keepLabels)
      setCardMembers(sql, cardId, plan.keepMembers, person.id, at)
      keepCardAccessIn(sql, cardId, list.room_id)
      sql.exec(`DELETE FROM rt_checklist_item_members WHERE item_id IN (SELECT id FROM rt_checklist_items WHERE card_id = ?)
        AND user_id NOT IN (${plan.keepMembers.length ? plan.keepMembers.map(() => '?').join(', ') : 'NULL'})`, cardId, ...plan.keepMembers)
      sql.exec("UPDATE rt_comments SET room_id = ? WHERE target_type = 'card' AND target_id = ?", list.room_id, cardId)
      sql.exec(`UPDATE rt_files SET room_id = ? WHERE (target_type = 'card' AND target_id = ?)
        OR (target_type = 'checklist_item' AND target_id IN (SELECT id FROM rt_checklist_items WHERE card_id = ?))`, list.room_id, cardId, cardId)
      sql.exec("UPDATE rt_cheers SET room_id = ? WHERE (primary_type = 'card' AND primary_id = ?) OR (secondary_type = 'card' AND secondary_id = ?)", list.room_id, cardId, cardId)
      logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: 'card.moveOut', targetType: 'card', targetId: cardId, summary: { name: scope.card.name, to: list.name } }, at)
      logActivity(sql, { roomId: list.room_id, actorId: person.id, action: 'card.moveIn', targetType: 'card', targetId: cardId, summary: { name: scope.card.name, from: scope.room.name } }, at)
    } else if (list.id !== scope.card.list_id) {
      logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: 'card.move', targetType: 'card', targetId: cardId, summary: { name: scope.card.name, from: from?.name ?? null, to: list.name } }, at)
    }
    placeCard(sql, scope, list, move.index, person.id, at)
    cardChanged(sql, scope)
    return { fromListId: scope.card.list_id, fromIndex, updatedAt: at }
  })
}

// ---- Copy ----

/** A copy job for the route: the new row's key must receive the source object's bytes. */
export type FileCopy = { from: string; to: string }

/** Copies a card to `listId` (any room I may add cards to). Returns the new id and the R2 objects to copy. */
export function copyCard(storage: Storage, userId: number, cardId: number, copy: CardCopy): { id: number; files: FileCopy[] } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = cardScope(sql, person, cardId)
    if (isFailure(scope)) return scope
    const target = targetList(sql, person, copy.listId)
    if (isFailure(target)) return target
    const { list, room } = target
    const destination = `${cardId}:${list.id}`
    const replay = replayCreate(sql, person.id, 'card.copy', destination, copy.clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const result = cardScope(sql, person, replay.id)
      return isFailure(result) ? result : { id: replay.id, files: replay.files ?? [] }
    }
    const at = Date.now()
    const keep = new Set(copy.keep)
    const result = copyCardInto(sql, cardId, { roomId: room.id, list }, {
      name: copy.name, index: copy.position === 'top' ? 0 : null, by: person.id, dates: 'source',
      labels: keep.has('labels'), members: keep.has('members'), checklists: keep.has('checklists'), items: keep.has('checklists'),
      itemMembers: keep.has('itemMembers'), itemDates: keep.has('itemDates'), attachments: keep.has('attachments'),
    }, at)
    logActivity(sql, { roomId: room.id, actorId: person.id, action: 'card.copy', targetType: 'card', targetId: result.id, summary: { name: copy.name, from: scope.card.name } }, at)
    recordCreate(sql, person.id, 'card.copy', destination, copy.clientId, 'card', result)
    return result
  })
}

export type CopyOptions = {
  name: string
  /** Position in the list: 0 for the top, null for the bottom. */
  index: number | null
  by: number
  /** The copy's start and due dates: the source's, or given ones. */
  dates: 'source' | { startAt: number | null; dueAt: number | null }
  labels: boolean
  members: boolean
  checklists: boolean
  /** The checklists' items (with `checklists`). */
  items: boolean
  itemMembers: boolean
  itemDates: boolean
  attachments: boolean
  recurrenceId?: number
}

/**
 * Inserts a copy of card `cardId` in `list` (checked by the caller) with what `options` keep. Labels are matched by
 * name on the target board; members and item members only when they belong to the target room. Never secret: whoever
 * copies chooses who sees the copy by where they put it. Answers the new id and the R2 objects to copy (outside the
 * transaction).
 */
export function copyCardInto(sql: SqlStorage, cardId: number, target: { roomId: number; list: { id: number; board_id: number; complete_type: ListType } },
  options: CopyOptions, at: number): { id: number; files: FileCopy[] } {
  const { roomId, list } = target
  const source = sql.exec<{ description: string | null; description_text: string; start_at: number | null; due_at: number | null; workload_value: number | null; workload_unit: string | null }>(
    'SELECT description, description_text, start_at, due_at, workload_value, workload_unit FROM rt_cards WHERE id = ?', cardId).one()
  const dates = options.dates === 'source' ? { startAt: source.start_at, dueAt: source.due_at } : options.dates
  const id = insertCard(sql, {
    roomId, boardId: list.board_id, listId: list.id, listType: list.complete_type, name: options.name, index: options.index,
    createdBy: options.by, startAt: dates.startAt, dueAt: dates.dueAt, description: source.description, descriptionText: source.description_text,
    workloadValue: source.workload_value, workloadUnit: source.workload_unit,
  }, at)
  if (options.recurrenceId) sql.exec('UPDATE rt_cards SET recurrence_id = ? WHERE id = ?', options.recurrenceId, id)
  const plan = crossRoomPlan(sql, cardId, roomId, list.board_id)
  if (options.labels) setCardLabels(sql, id, list.board_id, plan.keepLabels)
  if (options.members) setCardMembers(sql, id, plan.keepMembers, options.by, at)
  const files: FileCopy[] = []
  const copyFiles = (type: 'card' | 'checklist_item', fromId: number, toId: number) => {
    if (!options.attachments) return
    for (const file of sql.exec<{ key: string; name: string; kind: string; mime_type: string; size: number }>(
      'SELECT key, name, kind, mime_type, size FROM rt_files WHERE target_type = ? AND target_id = ? AND deleted_at IS NULL ORDER BY id', type, fromId).toArray()) {
      const key = fileKey(roomId, file.name)
      sql.exec(`INSERT INTO rt_files (room_id, key, name, kind, mime_type, size, target_type, target_id, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, roomId, key, file.name, file.kind, file.mime_type, file.size, type, toId, options.by, at, at)
      files.push({ from: file.key, to: key })
    }
  }
  copyFiles('card', cardId, id)
  if (options.checklists) {
    const allowed = new Set(roomPeople(sql, roomId, sql.exec<{ user_id: number }>(`SELECT DISTINCT user_id FROM rt_checklist_item_members
      WHERE item_id IN (SELECT id FROM rt_checklist_items WHERE card_id = ?)`, cardId).toArray().map(row => row.user_id)))
    for (const checklist of sql.exec<{ id: number; name: string; position: number }>('SELECT id, name, position FROM rt_checklists WHERE card_id = ? ORDER BY position', cardId).toArray()) {
      const newChecklist = sql.exec<{ id: number }>('INSERT INTO rt_checklists (card_id, name, position, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
        id, checklist.name, checklist.position, options.by, at, at).one().id
      if (!options.items) continue
      for (const item of sql.exec<{ id: number; name: string; start_at: number | null; due_at: number | null; position: number }>(
        'SELECT id, name, start_at, due_at, position FROM rt_checklist_items WHERE checklist_id = ? ORDER BY position', checklist.id).toArray()) {
        const newItem = sql.exec<{ id: number }>(`INSERT INTO rt_checklist_items (checklist_id, card_id, name, completed, completed_at, completed_by, start_at, due_at, position, created_by, created_at, updated_at)
          VALUES (?, ?, ?, 0, NULL, NULL, ?, ?, ?, ?, ?, ?) RETURNING id`, newChecklist, id, item.name, options.itemDates ? item.start_at : null, options.itemDates ? item.due_at : null,
        item.position, options.by, at, at).one().id
        if (options.itemMembers) {
          for (const member of sql.exec<{ user_id: number }>('SELECT user_id FROM rt_checklist_item_members WHERE item_id = ?', item.id).toArray()) {
            if (allowed.has(member.user_id)) sql.exec('INSERT INTO rt_checklist_item_members (item_id, user_id) VALUES (?, ?)', newItem, member.user_id)
          }
        }
        copyFiles('checklist_item', item.id, newItem)
      }
    }
    recountChecklists(sql, id)
  }
  return { id, files }
}

/** Keeps the cached checklist counts of a card and its checklists in step (every checklist write calls it). */
export function recountChecklists(sql: SqlStorage, cardId: number) {
  sql.exec(`UPDATE rt_checklists SET
      items_total = (SELECT count(*) FROM rt_checklist_items WHERE checklist_id = rt_checklists.id),
      items_completed = (SELECT count(*) FROM rt_checklist_items WHERE checklist_id = rt_checklists.id AND completed = 1)
    WHERE card_id = ?`, cardId)
  sql.exec(`UPDATE rt_cards SET
      checklist_items_total = (SELECT count(*) FROM rt_checklist_items WHERE card_id = rt_cards.id),
      checklist_items_completed = (SELECT count(*) FROM rt_checklist_items WHERE card_id = rt_cards.id AND completed = 1)
    WHERE id = ?`, cardId)
}
