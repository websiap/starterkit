// Boards (one per room), their lists and labels, and the board as the Tugas page reads it. Runs inside the Durable
// Object; every exported operation checks access in the same transaction as its write.
import { can } from './access'
import { createIdSql, recordCreate, removedCreate, replayCreate } from './task-creates'
import { logActivity } from './activity'
import type { Failure, Ok } from './contract'
import { LIST_TYPE_LABELS, TASK_LIMITS, TEMPLATES, type ArchivedCard, type ArchivedList, type Board, type CardSummary, type Label, type LabelInput, type ListChange, type ListInput, type ListType, type TemplateId } from './contract-tasks'
import { placeAt, spaced } from './positions'
import { asPerson, forbidden, isFailure, roomScope, visibleCardSql, writableRoom, type Storage } from './scope'

const listNotFound: Failure = { error: 'List tidak ditemukan.', status: 404 }
const labelNotFound: Failure = { error: 'Label tidak ditemukan.', status: 404 }

// ---- Positions ----

type Ordered = 'rt_lists' | 'rt_cards' | 'rt_checklists' | 'rt_checklist_items'
const SCOPE: Record<Ordered, { column: string; active: string }> = {
  rt_lists: { column: 'board_id', active: 'archived_at IS NULL' },
  rt_cards: { column: 'list_id', active: 'archived_at IS NULL' },
  rt_checklists: { column: 'card_id', active: '1 = 1' },
  rt_checklist_items: { column: 'checklist_id', active: '1 = 1' },
}

/**
 * The position for a row at `index` (null: last) among the active rows of `table` in `scopeId`, leaving out
 * `excludeId` (the row being moved). Renumbers the siblings in place when they are too close.
 */
export function positionIn(sql: SqlStorage, table: Ordered, scopeId: number, excludeId: number | null, index: number | null): number {
  const { column, active } = SCOPE[table]
  const siblings = sql.exec<{ id: number; position: number }>(`SELECT id, position FROM ${table} WHERE ${column} = ? AND id != ? AND ${active} ORDER BY position, id`,
    scopeId, excludeId ?? 0).toArray()
  const { position, renumber } = placeAt(siblings.map(row => row.position), index ?? siblings.length)
  if (renumber) spaced(siblings.length).forEach((value, at) => sql.exec(`UPDATE ${table} SET position = ? WHERE id = ?`, value, siblings[at]!.id))
  return position
}

// ---- Boards, lists, cards (primitives for rooms.ts and cards.ts; no checks) ----

/** A room's board with the template's lists. Returns the board id. */
export function createBoard(sql: SqlStorage, roomId: number, template: TemplateId, userId: number, at: number): number {
  const boardId = sql.exec<{ id: number }>("INSERT INTO rt_boards (room_id, name, created_by, created_at, updated_at) VALUES (?, 'Tugas', ?, ?, ?) RETURNING id",
    roomId, userId, at, at).one().id
  insertTemplateLists(sql, boardId, template, userId, at)
  return boardId
}

function insertTemplateLists(sql: SqlStorage, boardId: number, template: TemplateId, userId: number, at: number) {
  const lists = TEMPLATES[template].lists as readonly (readonly [string, ListType])[]
  lists.forEach(([name, type], index) => {
    sql.exec(`INSERT INTO rt_lists (board_id, name, complete_type, complete_set_at, position, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, boardId, name, type, type === 'todo' ? null : at, spaced(lists.length)[index]!, userId, at, at)
  })
}

export type NewCard = {
  roomId: number; boardId: number; listId: number; listType: ListType; name: string; index: number | null; createdBy: number
  dueAt?: number | null; startAt?: number | null; description?: string | null; descriptionText?: string; secret?: boolean
  workloadValue?: number | null; workloadUnit?: string | null
}

/** Inserts a card in a list (its `complete_type` copied from the list) and records the entry move. Returns its id. */
export function insertCard(sql: SqlStorage, card: NewCard, at: number): number {
  const position = positionIn(sql, 'rt_cards', card.listId, null, card.index)
  const id = sql.exec<{ id: number }>(`INSERT INTO rt_cards (room_id, board_id, list_id, name, description, description_text, start_at, due_at, position,
      complete_type, complete_set_at, secret, workload_value, workload_unit, created_by, created_at, updated_at, moved_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  card.roomId, card.boardId, card.listId, card.name, card.description ?? null, card.descriptionText ?? '', card.startAt ?? null, card.dueAt ?? null,
  position, card.listType, card.listType === 'todo' ? null : at, card.secret ? 1 : 0, card.workloadValue ?? null, card.workloadUnit ?? null,
  card.createdBy, at, at, at).one().id
  sql.exec('INSERT INTO rt_card_moves (card_id, from_list_id, to_list_id, by, at) VALUES (?, NULL, ?, ?, ?)', id, card.listId, card.createdBy, at)
  return id
}

/** Sets a card's members to `ids` (already checked to belong to the room). */
export function setCardMembers(sql: SqlStorage, cardId: number, ids: number[], by: number, at: number) {
  const keep = new Set(ids)
  for (const row of sql.exec<{ user_id: number }>('SELECT user_id FROM rt_card_members WHERE card_id = ?', cardId).toArray()) {
    if (!keep.has(row.user_id)) sql.exec('DELETE FROM rt_card_members WHERE card_id = ? AND user_id = ?', cardId, row.user_id)
  }
  for (const id of ids) sql.exec('INSERT OR IGNORE INTO rt_card_members (card_id, user_id, added_by, added_at) VALUES (?, ?, ?, ?)', cardId, id, by, at)
}

/** Sets a card's labels to `ids`, keeping only labels of `boardId`. */
export function setCardLabels(sql: SqlStorage, cardId: number, boardId: number, ids: number[]) {
  sql.exec('DELETE FROM rt_card_labels WHERE card_id = ?', cardId)
  for (const id of ids) sql.exec('INSERT OR IGNORE INTO rt_card_labels (card_id, label_id) SELECT ?, id FROM rt_labels WHERE id = ? AND board_id = ?', cardId, id, boardId)
}

export type ListRow = { id: number; board_id: number; name: string; complete_type: ListType; archived_at: number | null; room_id: number }

/** A list with its room, or null. */
export const listRow = (sql: SqlStorage, listId: number) => sql.exec<ListRow>(`SELECT l.id, l.board_id, l.name, l.complete_type, l.archived_at, b.room_id
  FROM rt_lists l JOIN rt_boards b ON b.id = l.board_id WHERE l.id = ?`, listId).toArray()[0] ?? null

// ---- The board ----

type CardSummaryRow = {
  id: number; room_id: number; list_id: number; name: string; position: number; start_at: number | null; due_at: number | null; complete_type: ListType
  secret: number; checklist_items_total: number; checklist_items_completed: number; cover_file_id: number | null; created_by: number | null
  labels: string | null; members: string | null; comments: number; attachments: number; client_id?: string | null
}

/** SELECT list for card summaries of `c` (labels and members as comma lists, comment and attachment counts). */
export const CARD_SUMMARY_COLUMNS = `c.id, c.room_id, c.list_id, c.name, c.position, c.start_at, c.due_at, c.complete_type, c.secret,
  c.checklist_items_total, c.checklist_items_completed, c.cover_file_id, c.created_by,
  (SELECT group_concat(label_id) FROM rt_card_labels WHERE card_id = c.id) AS labels,
  (SELECT group_concat(user_id) FROM rt_card_members WHERE card_id = c.id) AS members,
  (SELECT count(*) FROM rt_comments WHERE target_type = 'card' AND target_id = c.id AND deleted_at IS NULL) AS comments,
  (SELECT count(*) FROM rt_files WHERE target_type = 'card' AND target_id = c.id AND deleted_at IS NULL) AS attachments`

const ids = (value: string | null) => value ? value.split(',').map(Number) : []

export const cardSummaryOf = (row: CardSummaryRow): CardSummary => ({
  id: row.id, roomId: row.room_id, listId: row.list_id, name: row.name, position: row.position, startAt: row.start_at, dueAt: row.due_at,
  completeType: row.complete_type, secret: row.secret === 1, labels: ids(row.labels), members: ids(row.members),
  checklist: { total: row.checklist_items_total, completed: row.checklist_items_completed }, comments: row.comments, attachments: row.attachments,
  cover: row.cover_file_id, createdBy: row.created_by,
  ...(row.client_id ? { clientId: row.client_id } : {}),
})

export function getBoard(storage: Storage, userId: number, roomId: number): Board | Failure {
  return asPerson(storage, userId, person => {
    const room = roomScope(storage.sql, person, roomId)
    if (isFailure(room)) return room
    const lists = storage.sql.exec<{ id: number; name: string; complete_type: ListType; position: number; client_id: string | null }>(
      `SELECT l.id, l.name, l.complete_type, l.position, ${createIdSql('list', 'l', person.id)} FROM rt_lists l WHERE l.board_id = ? AND l.archived_at IS NULL ORDER BY l.position, l.id`, room.boardId).toArray()
    const labels = storage.sql.exec<Label>('SELECT id, name, color FROM rt_labels WHERE board_id = ? ORDER BY name COLLATE NOCASE', room.boardId).toArray()
    const cards = storage.sql.exec<CardSummaryRow>(`SELECT ${CARD_SUMMARY_COLUMNS}, ${createIdSql('card', 'c', person.id)} FROM rt_cards c JOIN rt_lists l ON l.id = c.list_id
      WHERE c.board_id = ? AND c.archived_at IS NULL AND l.archived_at IS NULL AND ${visibleCardSql(person)} ORDER BY c.position, c.id`, room.boardId, person.id).toArray()
    return {
      boardId: room.boardId,
      lists: lists.map(list => ({ id: list.id, name: list.name, completeType: list.complete_type, position: list.position, ...(list.client_id ? { clientId: list.client_id } : {}) })),
      labels: labels.map(label => ({ ...label })),
      cards: cards.map(cardSummaryOf),
      myRole: room.role,
    }
  })
}

/** Gives an empty board the lists of a template (the Tugas page's empty state). */
export function applyTemplate(storage: Storage, userId: number, roomId: number, template: TemplateId): Ok | Failure {
  return asPerson(storage, userId, person => {
    const room = writableRoom(storage.sql, person, roomId)
    if (isFailure(room)) return room
    if (!can(room.role, 'list.manage')) return forbidden
    if (storage.sql.exec('SELECT 1 FROM rt_lists WHERE board_id = ?', room.boardId).toArray().length) return { error: 'Papan ini sudah punya list.', status: 409 }
    const at = Date.now()
    insertTemplateLists(storage.sql, room.boardId, template, person.id, at)
    logActivity(storage.sql, { roomId, actorId: person.id, action: 'board.template', targetType: 'room', targetId: roomId, summary: { template: TEMPLATES[template].label } }, at)
    return { success: true }
  })
}

// ---- Lists ----

export function createList(storage: Storage, userId: number, roomId: number, input: ListInput): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const room = writableRoom(storage.sql, person, roomId)
    if (isFailure(room)) return room
    if (!can(room.role, 'list.manage')) return forbidden
    const replay = replayCreate(storage.sql, person.id, 'list.create', String(roomId), input.clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      return storage.sql.exec('SELECT 1 FROM rt_lists WHERE id = ? AND board_id = ?', replay.id, room.boardId).toArray().length ? { id: replay.id } : removedCreate
    }
    const at = Date.now()
    const position = positionIn(storage.sql, 'rt_lists', room.boardId, null, null)
    const id = storage.sql.exec<{ id: number }>(`INSERT INTO rt_lists (board_id, name, complete_type, complete_set_at, position, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, room.boardId, input.name, input.completeType, input.completeType === 'todo' ? null : at, position, person.id, at, at).one().id
    logActivity(storage.sql, { roomId, actorId: person.id, action: 'list.create', targetType: 'list', targetId: id, summary: { name: input.name } }, at)
    recordCreate(storage.sql, person.id, 'list.create', String(roomId), input.clientId, 'list', { id })
    return { id }
  })
}

/** Rename, change type (its cards follow), reorder, archive or restore a list. */
export function changeList(storage: Storage, userId: number, listId: number, change: ListChange): Ok | Failure {
  return asPerson(storage, userId, person => {
    const list = listRow(storage.sql, listId)
    if (!list) return listNotFound
    const room = writableRoom(storage.sql, person, list.room_id)
    if (isFailure(room)) return room.status === 404 ? listNotFound : room
    if (!can(room.role, 'list.manage')) return forbidden
    const at = Date.now()
    const sql = storage.sql
    if (change.name !== undefined && change.name !== list.name) {
      sql.exec('UPDATE rt_lists SET name = ?, updated_at = ? WHERE id = ?', change.name, at, listId)
      logActivity(sql, { roomId: room.id, actorId: person.id, action: 'list.rename', targetType: 'list', targetId: listId, summary: { from: list.name, to: change.name } }, at)
    }
    if (change.completeType !== undefined && change.completeType !== list.complete_type) {
      const setAt = change.completeType === 'todo' ? null : at
      sql.exec('UPDATE rt_lists SET complete_type = ?, complete_set_at = ?, updated_at = ? WHERE id = ?', change.completeType, setAt, at, listId)
      // Reports read the card: its type follows the list it is in.
      sql.exec('UPDATE rt_cards SET complete_type = ?, complete_set_at = ?, updated_at = ? WHERE list_id = ?', change.completeType, setAt, at, listId)
      logActivity(sql, { roomId: room.id, actorId: person.id, action: 'list.type', targetType: 'list', targetId: listId,
        summary: { name: change.name ?? list.name, from: LIST_TYPE_LABELS[list.complete_type], to: LIST_TYPE_LABELS[change.completeType] } }, at)
    }
    if (change.archived !== undefined && change.archived !== (list.archived_at !== null)) {
      if (change.archived) sql.exec('UPDATE rt_lists SET archived_at = ?, updated_at = ? WHERE id = ?', at, at, listId)
      else sql.exec('UPDATE rt_lists SET archived_at = NULL, position = ?, updated_at = ? WHERE id = ?', positionIn(sql, 'rt_lists', list.board_id, listId, null), at, listId)
      logActivity(sql, { roomId: room.id, actorId: person.id, action: change.archived ? 'list.archive' : 'list.restore', targetType: 'list', targetId: listId, summary: { name: list.name } }, at)
    }
    if (change.index !== undefined && !change.archived && list.archived_at === null) {
      sql.exec('UPDATE rt_lists SET position = ?, updated_at = ? WHERE id = ?', positionIn(sql, 'rt_lists', list.board_id, listId, change.index), at, listId)
    }
    return { success: true }
  })
}

/** Archives every active card of a list ("Arsipkan semua tugas di list ini"); the list stays. Returns their ids (for undo). */
export function archiveListCards(storage: Storage, userId: number, listId: number): { cardIds: number[] } | Failure {
  return asPerson(storage, userId, person => {
    const list = listRow(storage.sql, listId)
    if (!list) return listNotFound
    const room = writableRoom(storage.sql, person, list.room_id)
    if (isFailure(room)) return room.status === 404 ? listNotFound : room
    if (!can(room.role, 'list.manage')) return forbidden
    const at = Date.now()
    const cardIds = storage.sql.exec<{ id: number }>('UPDATE rt_cards SET archived_at = ?, updated_at = ? WHERE list_id = ? AND archived_at IS NULL RETURNING id', at, at, listId)
      .toArray().map(row => row.id)
    if (cardIds.length) logActivity(storage.sql, { roomId: room.id, actorId: person.id, action: 'list.archiveCards', targetType: 'list', targetId: listId, summary: { name: list.name, count: cardIds.length } }, at)
    return { cardIds }
  })
}

// ---- Labels ----

/** Creates a label on the room's board (from the card's label picker: everyone who may create cards). */
export function createLabel(storage: Storage, userId: number, roomId: number, input: LabelInput): Label | Failure {
  return asPerson(storage, userId, person => {
    const room = writableRoom(storage.sql, person, roomId)
    if (isFailure(room)) return room
    if (!can(room.role, 'item.create')) return forbidden
    const existing = storage.sql.exec<Label>('SELECT id, name, color FROM rt_labels WHERE board_id = ? AND name = ?', room.boardId, input.name).toArray()[0]
    if (existing) return { ...existing }
    const count = storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM rt_labels WHERE board_id = ?', room.boardId).one().n
    if (count >= TASK_LIMITS.labelsPerBoard) return { error: `Paling banyak ${TASK_LIMITS.labelsPerBoard} label per ruang.`, status: 409 }
    const at = Date.now()
    const label = storage.sql.exec<Label>('INSERT INTO rt_labels (board_id, name, color, created_by, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id, name, color',
      room.boardId, input.name, input.color, person.id, at).one()
    logActivity(storage.sql, { roomId, actorId: person.id, action: 'label.create', targetType: 'label', targetId: label.id, summary: { name: input.name } }, at)
    return { ...label }
  })
}

type LabelRow = { id: number; name: string; room_id: number }
const labelRow = (sql: SqlStorage, labelId: number) => sql.exec<LabelRow>(`SELECT l.id, l.name, b.room_id FROM rt_labels l JOIN rt_boards b ON b.id = l.board_id WHERE l.id = ?`, labelId).toArray()[0]

/** Renames, recolors, or deletes a label (leaders of the room). */
export function changeLabel(storage: Storage, userId: number, labelId: number, input: LabelInput | null): Ok | Failure {
  return asPerson(storage, userId, person => {
    const label = labelRow(storage.sql, labelId)
    if (!label) return labelNotFound
    const room = writableRoom(storage.sql, person, label.room_id)
    if (isFailure(room)) return room.status === 404 ? labelNotFound : room
    if (!can(room.role, 'list.manage')) return forbidden
    const at = Date.now()
    if (input === null) {
      storage.sql.exec('DELETE FROM rt_labels WHERE id = ?', labelId)
      logActivity(storage.sql, { roomId: room.id, actorId: person.id, action: 'label.delete', targetType: 'label', targetId: labelId, summary: { name: label.name } }, at)
      return { success: true }
    }
    const clash = storage.sql.exec('SELECT 1 FROM rt_labels WHERE board_id = ? AND name = ? AND id != ?', room.boardId, input.name, labelId).toArray().length
    if (clash) return { error: 'Sudah ada label dengan nama itu.', status: 409 }
    storage.sql.exec('UPDATE rt_labels SET name = ?, color = ? WHERE id = ?', input.name, input.color, labelId)
    return { success: true }
  })
}

// ---- Archives ----

const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&')

/** Archived cards of the room (newest first, at most 100), filtered by name. */
export function archivedCards(storage: Storage, userId: number, roomId: number, q: string): ArchivedCard[] | Failure {
  return asPerson(storage, userId, person => {
    const room = roomScope(storage.sql, person, roomId)
    if (isFailure(room)) return room
    return storage.sql.exec<{ id: number; name: string; list_name: string; archived_at: number }>(`SELECT c.id, c.name, l.name AS list_name, c.archived_at
      FROM rt_cards c JOIN rt_lists l ON l.id = c.list_id
      WHERE c.board_id = ? AND c.archived_at IS NOT NULL AND c.name LIKE ? ESCAPE '\\' AND ${visibleCardSql(person)}
      ORDER BY c.archived_at DESC LIMIT 100`, room.boardId, `%${escapeLike(q)}%`, person.id).toArray()
      .map(row => ({ id: row.id, name: row.name, listName: row.list_name, archivedAt: row.archived_at }))
  })
}

export function archivedLists(storage: Storage, userId: number, roomId: number, q: string): ArchivedList[] | Failure {
  return asPerson(storage, userId, person => {
    const room = roomScope(storage.sql, person, roomId)
    if (isFailure(room)) return room
    return storage.sql.exec<{ id: number; name: string; cards: number; archived_at: number }>(`SELECT l.id, l.name, l.archived_at,
        (SELECT count(*) FROM rt_cards WHERE list_id = l.id AND archived_at IS NULL) AS cards
      FROM rt_lists l WHERE l.board_id = ? AND l.archived_at IS NOT NULL AND l.name LIKE ? ESCAPE '\\' ORDER BY l.archived_at DESC LIMIT 100`,
    room.boardId, `%${escapeLike(q)}%`).toArray()
      .map(row => ({ id: row.id, name: row.name, cards: row.cards, archivedAt: row.archived_at }))
  })
}
